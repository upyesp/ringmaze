import * as Matter from 'matter-js'
import {
  arcMinusBands,
  jumpBand,
  jumpBands,
  jumpSurfaceRadius,
  wallArcs,
  wallArcsMinusBands,
  type AngularSpan,
  type JumpModel,
  type MazeModel,
  type RingId,
} from '../content/maze'
import { BALL_RADIUS, HUB_POCKET_ANGLE } from '../content/generator'
import { TAU, polarPoint, wrapToPi } from './geometry'

/**
 * The Matter.js world behind the Game Session. It owns the Ball body, the
 * Ring walls (rebuilt each substep from the Maze model at the Rings' current
 * angles), the fixed Pockets, the hub, the Spout cup and the sensors.
 * Nothing here knows about Phaser, the DOM, or game rules: it steps physics
 * and reports raw sensor hits; the Session turns those into rules.
 */

/** Home: the Ball reaching this distance from the centre solves the Maze. */
export const HOME_SENSOR_RADIUS = 34

const WALL_THICKNESS = 4
/** Longest chord approximating a wall arc. Short chords keep the facet
 * wells they create far shallower than the tangential pull of gravity, so
 * the Ball slides out of them and never pins near a Ring's top. */
const PIECE_LENGTH = 4
const LIP_THICKNESS = 5
const PADDLE_THICKNESS = 6
/** Largest rotation the Ring bodies take per substep (anti-tunnelling). */
const MAX_RING_STEP_RAD = 0.03
/** Substeps of wobble: the Ball sways in its cup and settles. */
const WOBBLE_SUBSTEPS = 24
const WOBBLE_KICK_VELOCITY = 2.2
/**
 * Effectively frictionless contact. The Ball must slide down a Ring's wall
 * from wherever it lands — in particular out of the moat's mouth down to
 * the moat's bottom — so contact friction must stay far below the
 * tangential pull of gravity near the top. Air friction, not contact
 * friction, settles the Ball.
 */
const CONTACT_FRICTION = 0.001
/** Static contact friction would pin the Ball on near-flat walls; none. */
const CONTACT_FRICTION_STATIC = 0

/**
 * The enclosure's gap under the Spout, in radians either side of 12
 * o'clock: the entry corridor. In a Black Hole Maze the Ball's fall from
 * the Spout starts past the rim (the Spout sits above it), so the Lost
 * test keeps this corridor clear — the entry drop is the one passage
 * through the rim that keeps the Ball in play, here as in every Tier.
 */
const ENCLOSURE_GAP_RAD = 0.32
/**
 * How far past the rim a Black Hole Maze's Ball must reach before it is
 * ruled Lost (GLOSSARY: Lost — in these Mazes the test is distance
 * alone). The margin keeps a Gate-mouth transit from firing the rule:
 * the alcove behind a rim Gate is 18 units deep, and a Ball resting in
 * one sits at rim + 13 — past this margin, so an escaped Ball is Lost
 * wherever it sits, as the Enclosure holds it in view.
 */
const BH_LOST_MARGIN_UNITS = 12
/** The thickness of a Jump pair's fixed bodies (the same as a wall's). */
const JUMP_PIECE_THICKNESS = WALL_THICKNESS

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
  /** The Ball has fallen out of the Maze: its centre is below the Maze's
   * lowest part — the Rim's bottom (GLOSSARY: Lost; ADR 0021). A raw
   * geometric fact; the Session rules it Lost. */
  readonly fellOut: boolean
  /** The Ball's centre crossed a Ramp's cliff in its travel direction
   * this substep: it took the Ramp (GLOSSARY: Jump). A raw geometric
   * fact; the Session turns it into the Jump's moment. */
  readonly jumped: boolean
}

export interface BallReading {
  readonly x: number
  readonly y: number
  /** Velocity in stage units per second. */
  readonly vx: number
  readonly vy: number
}


export class PhysicsWorld {
  readonly #maze: MazeModel
  readonly #engine: Matter.Engine
  readonly #ball: Matter.Body
  readonly #cup: Matter.Body[]
  readonly #enclosure: Matter.Body[] = []
  readonly #pieces: { body: Matter.Body; spec: PieceSpec }[] = []
  readonly #paddles: { body: Matter.Body; ring: RingId; innerRadius: number; outerRadius: number; angle: number }[] = []
  readonly #traps: readonly { ring: RingId; angle: number; halfAngle: number; innerRadius: number; outerRadius: number }[]
  readonly #jumps: readonly JumpModel[]
  readonly #radialGravity: boolean
  readonly #ringBodyAngles: Record<RingId, number> = { inner: 0, outer: 0 }
  #targets: Record<RingId, number> = { inner: 0, outer: 0 }
  #ballRemoved = false
  #lastBall: BallReading
  #wobbleSubsteps = 0
  #wobbleSign = 1
  /** The last substep's duration, for converting Matter's per-step velocity. */
  #stepMs = 1000 / 120
  /** Whether the Ball took a Ramp in the last substep (the Jump's moment). */
  #jumped = false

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
    // A Black Hole Maze's pull (GLOSSARY: Black Hole; ADR 0018): the same
    // strength as this vertical gravity, aimed at the centre — applied to
    // the Ball per substep in step(), so Matter's own gravity is off.
    this.#radialGravity = maze.gravityMode === 'radial'
    if (this.#radialGravity) {
      engine.gravity.y = 0
    }
    this.#traps = [
      ...maze.inner.traps.map((trap) => ({ ...trap, ring: 'inner' as const })),
      ...maze.outer.traps.map((trap) => ({ ...trap, ring: 'outer' as const })),
    ]
    this.#jumps = maze.jumps ?? []

    const { x: cx, y: cy } = maze.centre
    this.#ball = Matter.Bodies.circle(maze.spout.x, maze.spout.y, BALL_RADIUS, {
      restitution: 0.05,
      friction: CONTACT_FRICTION,
      frictionStatic: CONTACT_FRICTION_STATIC,
      // Lighter than Matter's default so the Ball coasts along a wall a
      // little further before Air friction settles it (half-life ~1.6 s
      // at 120 steps/s, against ~1.1 s at 0.01).
      frictionAir: 0.007,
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
    statics.push(Matter.Bodies.circle(cx, cy, maze.homeRadius, { isStatic: true, friction: CONTACT_FRICTION, frictionStatic: CONTACT_FRICTION_STATIC }))

    // The enclosure: a fixed arc just outside the rim with a gap under the
    // Spout. A real ring maze is enclosed — a Ball pressed outward at a
    // rim Gate slides into the Gate's mouth and the enclosure stops it; it
    // never leaves the screen. Above the Maze's centre the Paddles can
    // still plough it back out; below it the Ball slides down the inside of
    // the arc to the bottom of the board, and the Session rules it Lost
    // once it is below the Maze's lowest part (ADR 0021).
    this.#addEnclosure(maze)

    // The Spout cup: a ramped floor sloping down toward +θ and a wall at
    // the low end. The Ball rests wedged in the corner; releasing removes
    // the wall so it rolls off the ramp and drops into the Maze already
    // moving tangentially, skipping the near-top dead zone entirely.
    const roll = { x: 0.85, y: 0.53 }
    const up = { x: -roll.y, y: roll.x }
    const facePoint = { x: maze.spout.x + up.x * BALL_RADIUS, y: maze.spout.y + up.y * BALL_RADIUS }
    const rampStart = { x: facePoint.x - 14 * roll.x, y: facePoint.y - 14 * roll.y }
    const rampEnd = { x: facePoint.x + 16 * roll.x, y: facePoint.y + 16 * roll.y }
    const rampLength = Math.hypot(rampEnd.x - rampStart.x, rampEnd.y - rampStart.y)
    this.#cup = [
      Matter.Bodies.rectangle(
        (rampStart.x + rampEnd.x) / 2,
        (rampStart.y + rampEnd.y) / 2,
        rampLength,
        WALL_THICKNESS,
        { isStatic: true, angle: Math.atan2(rampEnd.y - rampStart.y, rampEnd.x - rampStart.x), friction: CONTACT_FRICTION, frictionStatic: CONTACT_FRICTION_STATIC },
      ),
      Matter.Bodies.rectangle(maze.spout.x - 12.5, maze.spout.y - 2, WALL_THICKNESS, 14, { isStatic: true, friction: CONTACT_FRICTION, frictionStatic: CONTACT_FRICTION_STATIC }),
      Matter.Bodies.rectangle(maze.spout.x + BALL_RADIUS + WALL_THICKNESS / 2, maze.spout.y + 2, WALL_THICKNESS, 24, { isStatic: true, friction: CONTACT_FRICTION, frictionStatic: CONTACT_FRICTION_STATIC }),
    ]
    statics.push(...this.#cup)

    // Ring walls: arc pieces between Gates, plus Paddles. A wall whose
    // radius a Jump pair owns is cut out over the pair's fixed floor
    // band (the one rule arcMinusBands works out, shared with the play
    // scene and the previews).
    for (const ring of ['inner', 'outer'] as const) {
      for (const wall of [maze[ring].innerWall, maze[ring].outerWall]) {
        this.#addWallPieces(ring, wall.radius, wall.gates, jumpBands(this.#jumps, wall.radius))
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

    // The Jumps' fixed bodies (GLOSSARY: Jump; ADR 0017): static floor
    // pieces across each pair's band minus its Chasm (the hole stays a
    // hole), and the Ramp's rising surface — all at absolute angles,
    // never turning.
    for (const jump of this.#jumps) {
      this.#addJumpStatics(maze, jump, statics)
    }

    Matter.Composite.add(engine.world, [
      ...statics,
      ...this.#enclosure,
      this.#ball,
      ...this.#pieces.map((p) => p.body),
      ...this.#paddles.map((p) => p.body),
    ])
  }

  /** A static rectangular body whose long axis points along `angle`. */
  #radialWall(position: { x: number; y: number }, length: number, thickness: number, angle: number): Matter.Body {
    return Matter.Bodies.rectangle(position.x, position.y, length, thickness, {
      isStatic: true,
      angle,
      friction: CONTACT_FRICTION,
      frictionStatic: CONTACT_FRICTION_STATIC,
    })
  }

  /** Approximate a wall (a circle pierced by Gates) with chord pieces.
   * A wall carrying a Jump pair's band is cut out over the band: the
   * fixed floor pieces replace it there (ADR 0017). */
  #addWallPieces(
    ring: RingId,
    radius: number,
    gates: readonly { angle: number; halfAngle: number }[],
    bands: readonly AngularSpan[] = [],
  ): void {
    // The wall's arc pieces (ADR 0015): the same rule the play scene draws
    // and the previews draw, so a Gate a player can see is a gap the Ball
    // can pass through. Overlapping adjacent Gates are one continuous
    // opening; they contribute no piece between them.
    const spans: readonly AngularSpan[] =
      bands.length === 0
        ? wallArcs(gates).map(({ start, span }) => ({ start, end: start + span }))
        : wallArcsMinusBands(gates, bands)
    for (const { start, end } of spans) {
      const span = end - start
      const arcLength = radius * span
      const count = Math.max(1, Math.ceil(arcLength / PIECE_LENGTH))
      const pieceLength = (arcLength / count) * 1.25
      for (let k = 0; k < count; k++) {
        const baseAngle = start + (span * (k + 0.5)) / count
        const body = Matter.Bodies.rectangle(0, 0, pieceLength, WALL_THICKNESS, {
          isStatic: true,
          angle: baseAngle + Math.PI / 2,
          friction: CONTACT_FRICTION,
          frictionStatic: CONTACT_FRICTION_STATIC,
        })
        this.#pieces.push({ body, spec: { ring, radius, baseAngle, length: pieceLength } })
        this.#placePiece(this.#pieces[this.#pieces.length - 1]!, 0)
      }
    }
  }

  /**
   * A Jump pair's fixed bodies: floor pieces across the band (the band
   * minus the Chasm — the hole stays a hole), then the Ramp's rising
   * surface as a chain of chords between surface points, each piece
   * angled along its own stretch so the Ball rides the spiral smoothly.
   */
  #addJumpStatics(maze: MazeModel, jump: JumpModel, into: Matter.Body[]): void {
    const band = jumpBand(jump)
    const chasm: AngularSpan = {
      start: Math.min(jump.rampEnd, jump.chasmEnd),
      end: Math.max(jump.rampEnd, jump.chasmEnd),
    }
    for (const { start, end } of arcMinusBands(band.start, band.end - band.start, [chasm])) {
      this.#addStaticArc(maze, jump.floorRadius, start, end, into)
    }
    const from = jump.rampStart
    const to = jump.rampEnd
    const span = Math.abs(to - from)
    const arcLength = span * (jump.floorRadius - jump.rise / 2)
    const count = Math.max(1, Math.ceil(arcLength / PIECE_LENGTH))
    const surfaceAt = (t: number): { x: number; y: number } => {
      const angle = from + (to - from) * t
      return polarPoint(maze.centre, jumpSurfaceRadius(jump, angle), angle)
    }
    for (let k = 0; k < count; k++) {
      const a = surfaceAt(k / count)
      const b = surfaceAt((k + 1) / count)
      const body = Matter.Bodies.rectangle(
        (a.x + b.x) / 2,
        (a.y + b.y) / 2,
        Math.hypot(b.x - a.x, b.y - a.y) * 1.25,
        JUMP_PIECE_THICKNESS,
        {
          isStatic: true,
          angle: Math.atan2(b.y - a.y, b.x - a.x),
          friction: CONTACT_FRICTION,
          frictionStatic: CONTACT_FRICTION_STATIC,
        },
      )
      into.push(body)
    }
  }

  /** One static arc of fixed floor at absolute angles (a Jump band's
   * piece): the enclosure-builder's shape, without a Ring. */
  #addStaticArc(maze: MazeModel, radius: number, start: number, end: number, into: Matter.Body[]): void {
    const span = end - start
    const count = Math.max(1, Math.ceil((radius * span) / PIECE_LENGTH))
    const pieceLength = ((radius * span) / count) * 1.25
    for (let k = 0; k < count; k++) {
      const baseAngle = start + (span * (k + 0.5)) / count
      const body = Matter.Bodies.rectangle(0, 0, pieceLength, JUMP_PIECE_THICKNESS, {
        isStatic: true,
        angle: baseAngle + Math.PI / 2,
        friction: CONTACT_FRICTION,
        frictionStatic: CONTACT_FRICTION_STATIC,
      })
      Matter.Body.setPosition(body, polarPoint(maze.centre, radius, baseAngle))
      into.push(body)
    }
  }

  #placePiece(piece: { body: Matter.Body; spec: PieceSpec }, ringAngle: number): void {
    const angle = piece.spec.baseAngle + ringAngle
    Matter.Body.setAngle(piece.body, angle + Math.PI / 2)
    Matter.Body.setPosition(piece.body, polarPoint(this.#maze.centre, piece.spec.radius, angle))
  }

  /**
   * The fixed enclosure arc outside the rim (radius 242, so the alcove
   * behind every rim Gate stays 18 units deep — deep enough for the Ball
   * to rest in, shallow enough for the Paddles to plough it back out),
   * with a gap under the Spout for the entry drop.
   */
  #addEnclosure(maze: MazeModel): void {
    const radius = 242
    const gap = ENCLOSURE_GAP_RAD
    const spans = [{ start: -Math.PI / 2 + gap, end: -Math.PI / 2 + TAU - gap }]
    for (const { start, end } of spans) {
      const span = end - start
      const count = Math.max(1, Math.ceil((radius * span) / PIECE_LENGTH))
      const pieceLength = (radius * span / count) * 1.25
      for (let k = 0; k < count; k++) {
        const baseAngle = start + (span * (k + 0.5)) / count
        const body = Matter.Bodies.rectangle(0, 0, pieceLength, WALL_THICKNESS, {
          isStatic: true,
          angle: baseAngle + Math.PI / 2,
          friction: CONTACT_FRICTION,
          frictionStatic: CONTACT_FRICTION_STATIC,
        })
        Matter.Body.setPosition(body, polarPoint(maze.centre, radius, baseAngle))
        this.#enclosure.push(body)
      }
    }
  }

  #placePaddle(paddle: { body: Matter.Body; ring: RingId; innerRadius: number; outerRadius: number; angle: number }, ringAngle: number): void {
    const angle = paddle.angle + ringAngle
    Matter.Body.setAngle(paddle.body, angle)
    Matter.Body.setPosition(paddle.body, polarPoint(this.#maze.centre, (paddle.innerRadius + paddle.outerRadius) / 2, angle))
  }

  /** The Ring body's current angle (the world chases the Session's target). */
  ringBodyAngle(ring: RingId): number {
    return this.#ringBodyAngles[ring]
  }

  /** Point the Ring bodies at the Session's logical Ring angles. */
  setRingTargets(inner: number, outer: number): void {
    this.#targets.inner = inner
    this.#targets.outer = outer
  }

  /** One fixed physics substep: chase Ring targets, update, sense. */
  step(dtMs: number): StepOutcome {
    this.#stepMs = dtMs
    for (const ring of ['inner', 'outer'] as const) {
      // No wrapping: the logical Ring angle accumulates continuously, so
      // the raw delta is the true remaining sweep (a long drag must not
      // collapse into the short way round).
      const delta = this.#targets[ring] - this.#ringBodyAngles[ring]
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

    if (this.#radialGravity && !this.#ballRemoved) {
      // The Black Hole's pull (GLOSSARY: Black Hole; ADR 0018): the same
      // strength as Matter's vertical gravity (mass × gravity × scale),
      // aimed at the Maze's centre. Applied every substep before the
      // update, so the fall is as deterministic as the vertical one.
      const position = this.#ball.position
      const dx = this.#maze.centre.x - position.x
      const dy = this.#maze.centre.y - position.y
      const distance = Math.hypot(dx, dy) || 1
      const force = this.#ball.mass * this.#engine.gravity.scale
      Matter.Body.applyForce(this.#ball, position, { x: (dx / distance) * force, y: (dy / distance) * force })
    }

    if (!this.#ballRemoved) {
      const before = { x: this.#ball.position.x, y: this.#ball.position.y }
      Matter.Engine.update(this.#engine, dtMs)
      this.#jumped = this.#jumpTaken(before)
      this.#rememberBall()
    }
    return { trapHit: this.#trapHit(), homeReached: this.#homeReached(), fellOut: this.#fellOut(), jumped: this.#jumped }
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
    return this.#readBall()
  }

  /** Matter reports displacement per step; scale it to stage units per second. */
  #readBall(): BallReading {
    const velocity = Matter.Body.getVelocity(this.#ball)
    const perSecond = 1000 / this.#stepMs
    return {
      x: this.#ball.position.x,
      y: this.#ball.position.y,
      vx: velocity.x * perSecond,
      vy: velocity.y * perSecond,
    }
  }

  /** Open the Spout: the Ball rolls off the ramp into the Maze. */
  releaseBall(): void {
    const gate = this.#cup[2]
    if (gate !== undefined) {
      Matter.Composite.remove(this.#engine.world, gate)
      this.#cup.splice(2, 1)
    }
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
    this.#lastBall = this.#readBall()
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
    const polar = this.#polarOfBall()
    const radius = this.#radiusOfBall()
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

  /**
   * True when the Ball's centre crossed a Ramp's cliff in its travel
   * direction this substep: it climbed the Ramp and took off (GLOSSARY:
   * Jump). The radius guard keeps the crossing test honest — the Ball
   * taking a Ramp rides its surface, so its centre is inside the floor
   * radius by roughly the Rise and the Ball's diameter; a Ball elsewhere
   * crossing the cliff's antipode is not a Jump. Rolling back down a
   * Ramp crosses the other way and never fires.
   */
  #jumpTaken(before: { x: number; y: number }): boolean {
    if (this.#jumps.length === 0 || this.#ballRemoved) {
      return false
    }
    const polar = this.#polarOfBall()
    const radius = this.#radiusOfBall()
    const previousPolar = Math.atan2(before.y - this.#maze.centre.y, before.x - this.#maze.centre.x)
    for (const jump of this.#jumps) {
      if (radius >= jump.floorRadius || radius < jump.floorRadius - jump.rise - 2 * BALL_RADIUS) {
        continue
      }
      const decreasing = jump.chasmEnd < jump.rampEnd
      const beforeRel = wrapToPi(previousPolar - jump.rampEnd)
      const afterRel = wrapToPi(polar - jump.rampEnd)
      if (decreasing ? beforeRel > 0 && afterRel <= 0 : beforeRel < 0 && afterRel >= 0) {
        return true
      }
    }
    return false
  }

  /** True when the Ball's centre is within Home's sensor radius. */
  #homeReached(): boolean {
    return !this.#ballRemoved && this.#radiusOfBall() <= HOME_SENSOR_RADIUS
  }

  /**
   * True when the Ball has fallen out of the Maze (GLOSSARY: Lost; ADR
   * 0021). In the launch Tiers the test is the floor alone: the Ball's
   * centre below the Rim's bottom — below the lowest part of the whole
   * Maze, where no Wall, Gate, Paddle or Pocket can reach it. A Ball
   * everywhere else is on the board and in play: resting in a Channel's
   * bottom, resting in the Moat, or pressed into a rim Gate's mouth above
   * the centre, which a Paddle can still plough back in. A Ball that
   * slips out through a rim Gate below the centre slides down the inside
   * of the Enclosure, and crosses this line at the bottom of the board.
   *
   * In a Black Hole Maze the test is distance alone (ADR 0018): the pull
   * is toward the centre, so nothing ever falls "below" — the rule is
   * past the rim plus a margin, wherever the Ball sits (an escaped Ball
   * is an Attempt failed), with the entry corridor kept clear because
   * the Ball's fall from the Spout starts past the rim.
   */
  #fellOut(): boolean {
    if (this.#ballRemoved) {
      return false
    }
    if (this.#radialGravity) {
      const polar = this.#polarOfBall()
      if (Math.abs(wrapToPi(polar - HUB_POCKET_ANGLE)) <= ENCLOSURE_GAP_RAD) {
        return false
      }
      return this.#radiusOfBall() > this.#maze.outer.outerWall.radius + BH_LOST_MARGIN_UNITS
    }
    return this.#ball.position.y > this.#maze.centre.y + this.#maze.outer.outerWall.radius
  }
}
