import * as Matter from 'matter-js'
import type { MazeModel, RingId } from '../content/maze'
import { polarPoint, wrapToPi } from './geometry'

/**
 * The Matter.js world behind the Game Session. It owns the Ball body, the
 * Ring walls (rebuilt each substep from the Maze model at the Rings' current
 * angles), the fixed Pockets, the hub, the Spout cup and the sensors.
 * Nothing here knows about Phaser, the DOM, or game rules: it steps physics
 * and reports raw sensor hits; the Session turns those into rules.
 */

/** The Ball's radius, in stage units. The moat is 18 wide at its narrowest. */
export const BALL_RADIUS = 8
/** Home: the Ball reaching this distance from the centre solves the Maze. */
export const HOME_SENSOR_RADIUS = 34

const WALL_THICKNESS = 4
/** Longest chord used to approximate a wall arc; pieces overlap slightly. */
const PIECE_LENGTH = 12
const LIP_THICKNESS = 5
const PADDLE_THICKNESS = 6
/** Largest rotation the Ring bodies take per substep (anti-tunnelling). */
const MAX_RING_STEP_RAD = 0.09
/** Substeps of wobble: the Ball sways in its cup and settles. */
const WOBBLE_SUBSTEPS = 24
const WOBBLE_KICK_VELOCITY = 2.2

interface PieceSpec {
  readonly ring: RingId
  readonly radius: number
  /** Ring-relative angle of the piece's centre, radians. */
  readonly baseAngle: number
  readonly length: number
}

export interface StepOutcome {
  readonly trapHit: boolean
  readonly homeReached: boolean
}

export interface BallReading {
  readonly x: number
  readonly y: number
  /** Velocity in stage units per second. */
  readonly vx: number
  readonly vy: number
}

const TAU = Math.PI * 2

export class PhysicsWorld {
  readonly #maze: MazeModel
  readonly #engine: Matter.Engine
  readonly #ball: Matter.Body
  readonly #cup: Matter.Body[]
  readonly #pieces: { body: Matter.Body; spec: PieceSpec }[] = []
  readonly #paddles: { body: Matter.Body; ring: RingId; innerRadius: number; outerRadius: number; angle: number }[] = []
  readonly #traps: readonly { ring: RingId; angle: number; halfAngle: number; innerRadius: number; outerRadius: number }[]
  readonly #ringBodyAngles: Record<RingId, number> = { inner: 0, outer: 0 }
  #targets: Record<RingId, number> = { inner: 0, outer: 0 }
  #ballRemoved = false
  #lastBall: BallReading
  #wobbleSubsteps = 0
  #wobbleSign = 1

  constructor(maze: MazeModel) {
    this.#maze = maze
    const engine = Matter.Engine.create({ enableSleeping: false })
    // Fixed iteration counts keep the simulation deterministic.
    engine.positionIterations = 6
    engine.velocityIterations = 4
    engine.constraintIterations = 2
    engine.gravity.y = 1
    engine.gravity.scale = 0.001
    this.#engine = engine
    this.#traps = [
      ...maze.inner.traps.map((trap) => ({ ...trap, ring: 'inner' as const })),
      ...maze.outer.traps.map((trap) => ({ ...trap, ring: 'outer' as const })),
    ]

    const { x: cx, y: cy } = maze.centre
    this.#ball = Matter.Bodies.circle(maze.spout.x, maze.spout.y, BALL_RADIUS, {
      restitution: 0.05,
      friction: 0.05,
      frictionAir: 0.01,
    })
    this.#lastBall = { x: this.#ball.position.x, y: this.#ball.position.y, vx: 0, vy: 0 }

    const statics: Matter.Body[] = []

    // Fixed Pockets: two radial lips each, at absolute angles.
    for (const pocket of maze.pockets) {
      for (const side of [-1, 1]) {
        const angle = pocket.angle + side * pocket.halfAngle
        statics.push(this.#radialWall(polarPoint(maze.centre, (pocket.innerRadius + pocket.outerRadius) / 2, angle), pocket.outerRadius - pocket.innerRadius, LIP_THICKNESS, angle))
      }
    }

    // The hub post at Home, which the Ball rests on.
    statics.push(Matter.Bodies.circle(cx, cy, maze.homeRadius, { isStatic: true }))

    // The Spout cup holds the Ball until release.
    const wallOffset = BALL_RADIUS + 2
    const floorWidth = 2 * wallOffset + 2 * WALL_THICKNESS
    this.#cup = [
      Matter.Bodies.rectangle(maze.spout.x, maze.spout.y + BALL_RADIUS + WALL_THICKNESS / 2, floorWidth, WALL_THICKNESS, { isStatic: true }),
      Matter.Bodies.rectangle(maze.spout.x - wallOffset - WALL_THICKNESS / 2, maze.spout.y + 8, WALL_THICKNESS, 44, { isStatic: true }),
      Matter.Bodies.rectangle(maze.spout.x + wallOffset + WALL_THICKNESS / 2, maze.spout.y + 8, WALL_THICKNESS, 44, { isStatic: true }),
    ]
    statics.push(...this.#cup)

    // Ring walls: arc pieces between Gates, plus Paddles.
    for (const ring of ['inner', 'outer'] as const) {
      for (const wall of [maze[ring].innerWall, maze[ring].outerWall]) {
        this.#addWallPieces(ring, wall.radius, wall.gates)
      }
      for (const paddle of maze[ring].paddles) {
        const midRadius = (paddle.innerRadius + paddle.outerRadius) / 2
        this.#paddles.push({
          body: this.#radialWall(polarPoint(maze.centre, midRadius, paddle.angle), paddle.outerRadius - paddle.innerRadius, PADDLE_THICKNESS, paddle.angle),
          ring,
          innerRadius: paddle.innerRadius,
          outerRadius: paddle.outerRadius,
          angle: paddle.angle,
        })
        this.#placePaddle(this.#paddles[this.#paddles.length - 1]!, 0)
      }
    }

    Matter.Composite.add(engine.world, [...statics, this.#ball, ...this.#pieces.map((p) => p.body)])
  }

  /** A static rectangular body whose long axis points along `angle`. */
  #radialWall(position: { x: number; y: number }, length: number, thickness: number, angle: number): Matter.Body {
    return Matter.Bodies.rectangle(position.x, position.y, length, thickness, { isStatic: true, angle })
  }

  /** Approximate a wall (a circle pierced by Gates) with chord pieces. */
  #addWallPieces(
    ring: RingId,
    radius: number,
    gates: readonly { angle: number; halfAngle: number }[],
  ): void {
    const sorted = [...gates].sort((a, b) => a.angle - b.angle)
    const spans: { start: number; end: number }[] = []
    if (sorted.length === 0) {
      spans.push({ start: -Math.PI, end: Math.PI })
    } else {
      for (let i = 0; i < sorted.length; i++) {
        const current = sorted[i]!
        const next = sorted[(i + 1) % sorted.length]!
        let start = current.angle + current.halfAngle
        let end = next.angle - next.halfAngle
        while (end <= start) {
          end += TAU
        }
        spans.push({ start, end })
      }
    }
    for (const { start, end } of spans) {
      const span = end - start
      const arcLength = radius * span
      const count = Math.max(1, Math.ceil(arcLength / PIECE_LENGTH))
      const pieceLength = (arcLength / count) * 1.25
      for (let k = 0; k < count; k++) {
        const baseAngle = start + (span * (k + 0.5)) / count
        const body = Matter.Bodies.rectangle(0, 0, pieceLength, WALL_THICKNESS, { isStatic: true })
        this.#pieces.push({ body, spec: { ring, radius, baseAngle, length: pieceLength } })
        this.#placePiece(this.#pieces[this.#pieces.length - 1]!, 0)
      }
    }
  }

  #placePiece(piece: { body: Matter.Body; spec: PieceSpec }, ringAngle: number): void {
    const angle = piece.spec.baseAngle + ringAngle
    Matter.Body.setAngle(piece.body, angle + Math.PI / 2)
    Matter.Body.setPosition(piece.body, polarPoint(this.#maze.centre, piece.spec.radius, angle))
  }

  #placePaddle(paddle: { body: Matter.Body; ring: RingId; innerRadius: number; outerRadius: number; angle: number }, ringAngle: number): void {
    const angle = paddle.angle + ringAngle
    Matter.Body.setAngle(paddle.body, angle)
    Matter.Body.setPosition(paddle.body, polarPoint(this.#maze.centre, (paddle.innerRadius + paddle.outerRadius) / 2, angle))
  }

  /** Point the Ring bodies at the Session's logical Ring angles. */
  setRingTargets(inner: number, outer: number): void {
    this.#targets.inner = inner
    this.#targets.outer = outer
  }

  /** One fixed physics substep: chase Ring targets, update, sense. */
  step(dtMs: number): StepOutcome {
    for (const ring of ['inner', 'outer'] as const) {
      const delta = wrapToPi(this.#targets[ring] - this.#ringBodyAngles[ring])
      const move = Math.max(-MAX_RING_STEP_RAD, Math.min(MAX_RING_STEP_RAD, delta))
      this.#ringBodyAngles[ring] += move
    }
    for (const piece of this.#pieces) {
      this.#placePiece(piece, this.#ringBodyAngles[piece.spec.ring])
    }
    for (const paddle of this.#paddles) {
      this.#placePaddle(paddle, this.#ringBodyAngles[paddle.ring])
    }

    if (this.#wobbleSubsteps > 0) {
      this.#wobbleSubsteps--
      if (this.#wobbleSubsteps % 6 === 0) {
        this.#wobbleSign = -this.#wobbleSign
      }
      Matter.Body.setVelocity(this.#ball, { x: this.#wobbleSign * WOBBLE_KICK_VELOCITY, y: 0 })
    }

    if (!this.#ballRemoved) {
      Matter.Engine.update(this.#engine, dtMs)
      this.#rememberBall()
    }
    return { trapHit: this.#trapHit(), homeReached: this.#homeReached() }
  }

  /** The Ball's radius, for snapshots and rendering. */
  get ballRadius(): number {
    return BALL_RADIUS
  }

  /** The Ball's position and velocity (stage units, units per second). */
  get ball(): BallReading {
    if (this.#ballRemoved) {
      return this.#lastBall
    }
    const velocity = Matter.Body.getVelocity(this.#ball)
    return {
      x: this.#ball.position.x,
      y: this.#ball.position.y,
      vx: velocity.x * 60,
      vy: velocity.y * 60,
    }
  }

  /** Open the Spout: the Ball falls into the Maze. */
  releaseBall(): void {
    for (const body of this.#cup) {
      Matter.Composite.remove(this.#engine.world, body)
    }
    this.#cup.length = 0
  }

  /** A wobble: the Ball sways in its cup and settles, never leaving it. */
  wobbleBall(): void {
    this.#wobbleSubsteps = WOBBLE_SUBSTEPS
    this.#wobbleSign = 1
  }

  /** Remove the Ball (a Trap swallowed it). Its reading freezes. */
  swallowBall(): void {
    if (this.#ballRemoved) {
      return
    }
    this.#rememberBall()
    this.#ballRemoved = true
    Matter.Composite.remove(this.#engine.world, this.#ball)
  }

  #rememberBall(): void {
    const velocity = Matter.Body.getVelocity(this.#ball)
    this.#lastBall = {
      x: this.#ball.position.x,
      y: this.#ball.position.y,
      vx: velocity.x * 60,
      vy: velocity.y * 60,
    }
  }

  #polarOfBall(): number {
    return Math.atan2(this.#ball.position.y - this.#maze.centre.y, this.#ball.position.x - this.#maze.centre.x)
  }

  #radiusOfBall(): number {
    return Math.hypot(this.#ball.position.x - this.#maze.centre.x, this.#ball.position.y - this.#maze.centre.y)
  }

  /** True when the Ball's centre sits over a Trap of its Ring. */
  #trapHit(): boolean {
    if (this.#ballRemoved) {
      return false
    }
    const radius = this.#radiusOfBall()
    const polar = this.#polarOfBall()
    for (const trap of this.#traps) {
      if (radius < trap.innerRadius || radius > trap.outerRadius) {
        continue
      }
      const screenAngle = trap.angle + this.#ringBodyAngles[trap.ring]
      if (Math.abs(wrapToPi(polar - screenAngle)) <= trap.halfAngle) {
        return true
      }
    }
    return false
  }

  /** True when the Ball's centre is within Home's sensor radius. */
  #homeReached(): boolean {
    return !this.#ballRemoved && this.#radiusOfBall() <= HOME_SENSOR_RADIUS
  }
}
