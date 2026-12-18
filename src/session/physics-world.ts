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
/**
 * The squeeze's pop threshold (GLOSSARY: Squeeze; ADR 0024): the arc
 * distance a Paddle face travels past the pin before the squeezed Ball
 * pops — one third of the Ball's diameter (14u / 3 ≈ 4.67u). The face
 * first touches the Ball's trailing surface when its centre-line is a
 * Ball radius plus half the Paddle's thickness behind the Ball's
 * centre, so a third of the way across the Ball the face is still
 * short of the centre. Ring turn accumulates as radians and is
 * converted at the Ball's pinned radius, so the band is the same
 * physical distance at either Blocker lip. Backing off stops the
 * accumulation — a reversal neither adds to nor subtracts from the
 * depth; only the furthest net forward progress past the pin counts —
 * and the depth heals away (SQUEEZE_HEAL_PER_SUBSTEP); it is not
 * forgiven instantly, but it never carries into a fresh squeeze
 * moments later.
 */
const POP_SQUEEZE_DISTANCE = (2 * BALL_RADIUS) / 3
/** Substeps a squeeze survives without Ring movement — a pause, not a
 * grind. A pinned Ball can rattle or take a solver kick; the grace rides
 * those out, and also covers the short tail while the face is leaving
 * the hold's window band. A real hesitation runs it down and releases the hold
 * to the heal. */
const SQUEEZE_GRACE_SUBSTEPS = 40
/** Ring radians per substep the Ring must reverse before the squeeze
 * treats it as the Paddle backing off — a rescue. The Ring chase
 * delivers at most 0.03 rad/substep toward its target, so a real pull
 * shows up as ≥ 0.01; a human's micro-correction mid-grind (a few
 * thousandths, jitter) does not. Below the threshold the squeeze
 * holds: the grip keeps the Ball out of the Blocker mouth it teeters
 * beside, and a wave of corrections — symmetric or asymmetric — leaves
 * the accumulated depth intact, because reversals neither add to nor
 * subtract from it; only net progress past the furthest point counts.
 * A slow deliberate retreat still rescues — the face leaves the hold
 * window and the grace expires. */
const SQUEEZE_RESCUE_TURN_RAD = 0.01
/** Stage units of Paddle-face travel the squeeze's depth heals per
 * contact-less substep after the grace expires: a forgotten half-squeeze
 * fades in about a second instead of haunting the next touch of the
 * same lip. 0.047u per substep runs the 4.67u band out in ~100 substeps
 * (~0.8 s at two substeps per tick). */
const SQUEEZE_HEAL_PER_SUBSTEP = 0.047

/** Collision categories. The Ball owns its own bit so a squeezing
 * Paddle can stop colliding with it for the length of the squeeze (the
 * grip holds the Ball; the face passes over it; Matter's overlap
 * resolution never gets to kick the Ball out from under the grinding
 * face). */
const CATEGORY_BALL = 0x0002
const CATEGORY_PADDLE = 0x0004
/** Matter's default collision mask. */
const MASK_ALL = 0xffffffff

/** The arc distance from a lip's centre-line a Ball can be and still
 * count as hugging it: half the lip's 5u thickness (2.5) + the Ball's
 * 7u radius + 3u hug slack to cover the climb along the face once the
 * grind presses = 12.5u. Worked literal, not a formula of the lip and
 * Ball constants, so a change to either cannot silently move the band. */
const SQUEEZE_HUG_LIMIT = 12.5
/** How far beside the Ball's centre the Paddle face's centre-line may
 * sit (units along the arc) and still count as squeezing it: the window
 * starts when the face's leading edge first touches the Ball's near
 * surface — half the Paddle's thickness plus the Ball's radius behind
 * the centre-line — and ends ten units past it. A Ball cannot ride
 * past a lip (the lips are walls across each Ring's channel), so any
 * Ball hugging a lip with the face's edge touching it is already
 * wedged: engaging at the touch, not at some later crossing, is what
 * keeps the squeeze from kicking the Ball free before the grind has
 * counted. */
const SQUEEZE_FACE_WINDOW = 10
/** How far past (or before) a squeezed lip the engaging face may travel
 * while the squeeze keeps counting (radians). A squeeze is violent: the
 * solver kicks the Ball, it climbs the lip, it settles — but as long as
 * the face is still grinding at that lip the player is still squeezing.
 * Beyond the window the face has clearly moved on. */
const SQUEEZE_HOLD_WINDOW_RAD = 0.35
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

/** One Blocker (GLOSSARY: Blocker): a fixed Pocket spanning the Outer Ring's
 * channel out to the Rim, with its two lips and the seal body that
 * closes the rim Gate's mouth while a squeeze holds (ADR 0024). */
interface Blocker {
  /** Absolute angle of the Blocker's centre, radians. */
  readonly angle: number
  readonly halfAngle: number
  readonly lips: readonly [Matter.Body, Matter.Body]
  /** The missing rim wall, raised across the mouth only while the
   * squeeze holds. Never in the world otherwise. */
  readonly seal: Matter.Body
}

/** Which Blocker lip a squeeze belongs to: the Blocker index, the lip's
 * absolute angle and which side of the Blocker mouth it is (-1 entry,
 * +1 clockwise). */
interface SqueezeLip {
  readonly blocker: number
  readonly lipAngle: number
  readonly lipSide: -1 | 1
}

/** A live squeeze: the lip the Ball is held at, the Paddle face and
 * Ring grinding it, the grind direction, and the radius the Ball was
 * held at when the squeeze engaged. */
interface ActiveSqueeze extends SqueezeLip {
  readonly ring: RingId
  readonly paddleAngle: number
  readonly grindSign: number
  readonly radius: number
  readonly body: Matter.Body
}

/** A ghosted Paddle face: the lip whose hug keeps it passable while the
 * Ball is still there, and the grind direction it crossed the Ball in. */
interface GhostFace {
  readonly lip: SqueezeLip
  readonly grindSign: number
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
  /** A squeeze popped the Ball: it was pinned between a turning Paddle
   * and a Blocker's lip, the Ring kept grinding past the deliberate
   * threshold, and the Ball gave up (GLOSSARY: Popped; ADR 0024). A raw
   * fact; the Session rules the Attempt failed. */
  readonly popped: boolean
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
  /** The Mazes' Blockers, in model order (ADR 0024). */
  readonly #blockers: Blocker[] = []
  /** Every Paddle body, mapped to its Ring (the squeeze counts the
   * squeezing Ring's own turn). */
  readonly #ringOfPaddle = new Map<Matter.Body, RingId>()
  /** The Blocker whose seal is in the world, or null. */
  #sealRaised: number | null = null
  /** The live squeeze, or null: the lip the Ball is held at, the face
   * and Ring grinding it, its grind direction, and the radius the Ball
   * is held at — the face's collision with the Ball is switched off for
   * the length of the squeeze. */
  #activeSqueeze: ActiveSqueeze | null = null
  /** The Paddle faces currently passing through the Ball: every face
   * while its squeeze holds, plus faces just released whose body would
   * otherwise be switched back on while still overlapping the Ball —
   * re-enabling that collision mid-overlap fires the Ball out
   * explosively. A released face is restored once the Ball no longer
   * hugs that squeeze's lip and the face's centre-line has cleared the
   * Ball on either side, or while the Ball still hugs the lip once the
   * face has cleared the Ball on its approach side (behind the Ball
   * relative to the grind) — so a Ring reversing back across the Ball
   * passes the face over it instead of shoving the Ball off the lip,
   * while a free Ball can never roll through a ghosted Paddle. */
  #ghostFaces = new Map<Matter.Body, GhostFace>()
  /** Stage units the Paddle face has moved past the pin so far (ADR
   * 0024): it grows while the squeeze grinds net forward past its
   * furthest point, never shrinks on a sub-threshold reversal, freezes
   * through the grace's coast, heals away while the squeeze is
   * released, and survives a re-engagement of the same Blocker — a grind
   * interrupted by a wiggle resumes where it left off rather than
   * counting from zero again. */
  #squeezeDepth = 0
  /** Net signed face travel since the current squeeze engaged (Ring
   * turn × the Ball's radius × grindSign, in stage units), and its
   * high-water mark. Only the amount by which the net exceeds the
   * high-water mark adds to the depth, so a correction wave neither
   * adds to nor subtracts from the count. Both reset on release and on
   * a new engagement (ADR 0024). */
  #squeezeNet = 0
  #squeezeNetHigh = 0
  /** Substeps of contact-less life the squeeze still tolerates. */
  #squeezeGrace = 0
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
      collisionFilter: { category: CATEGORY_BALL },
      // Lighter than Matter's default so the Ball coasts along a wall a
      // little further before Air friction settles it (half-life ~1.6 s
      // at 120 steps/s, against ~1.1 s at 0.01).
      frictionAir: 0.007,
    })
    this.#lastBall = { x: this.#ball.position.x, y: this.#ball.position.y, vx: 0, vy: 0 }

    const statics: Matter.Body[] = []

    // Fixed Pockets: two radial lips each, at absolute angles. A Pocket
    // spanning out to the Rim is a Blocker (GLOSSARY: Blocker) — the squeeze
    // rule (ADR 0024) owns its rim Gate's mouth. The hub Pocket is no
    // Blocker: the Ball must always be able to enter it, or no Maze could
    // be solved.
    for (const pocket of maze.pockets) {
      const lips: Matter.Body[] = []
      for (const side of [-1, 1]) {
        const angle = pocket.angle + side * pocket.halfAngle
        const lip = this.#radialWall(polarPoint(maze.centre, (pocket.innerRadius + pocket.outerRadius) / 2, angle), pocket.outerRadius - pocket.innerRadius, LIP_THICKNESS, angle)
        lips.push(lip)
        statics.push(lip)
      }
      if (pocket.outerRadius === maze.outer.outerWall.radius) {
        // The seal: the wall the rim Gate's mouth is missing. The Rim's
        // own radius and thickness, wide enough to overlap both lips'
        // backs. It joins the world only while a squeeze holds (ADR
        // 0024), so the entry drop through an open Blocker always works.
        const rim = maze.outer.outerWall.radius
        const sealSpan = 2 * rim * Math.sin(pocket.halfAngle) + LIP_THICKNESS + 6
        const seal = Matter.Bodies.rectangle(
          polarPoint(maze.centre, rim, pocket.angle).x,
          polarPoint(maze.centre, rim, pocket.angle).y,
          sealSpan,
          WALL_THICKNESS,
          { isStatic: true, angle: pocket.angle + Math.PI / 2, friction: CONTACT_FRICTION, frictionStatic: CONTACT_FRICTION_STATIC },
        )
        this.#blockers.push({ angle: pocket.angle, halfAngle: pocket.halfAngle, lips: [lips[0]!, lips[1]!], seal })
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
        // The face's body as radial segments: the span is cut at every
        // wall band it crosses (± the band's half-thickness and one
        // unit of clearance), so a Moat-spanning face passes behind its
        // own Ring's wall through a slot instead of ploughing the
        // band — a face that reaches into a wall band forms a wedge
        // corner with the wall, and the Ball's ride wedges in it (ADR
        // 0023). Bands no Ball can reach anyway, because the wall
        // itself blocks it.
        // The slot is cut only where the face crosses a wall band from
        // the inside out — the Moat-spanning inner face's new crossing.
        // The Outer Paddle's span starts at its own wall's outer face
        // and has always crossed the Rim band as one piece; slotting it
        // would change blocker-area carries that shipped (ADR 0023).
        const bands = ring === 'inner'
          ? [maze[ring].innerWall.radius, maze[ring].outerWall.radius]
          : []
        const segments: Array<[number, number]> = []
        let start = paddle.innerRadius
        for (const wallRadius of bands.sort((a, b) => a - b)) {
          // Two units of clearance on the channel side: the carrying
          // segment keeps the recipe's original tip (126), because the
          // Ball's ride is a wedge of face and wall — extending the
          // face's end-cap into the band holds the ride ~1 rad longer
          // and breaks the carry's timing (ADR 0023).
          const bandStart = wallRadius - WALL_THICKNESS / 2 - 2
          const bandEnd = wallRadius + WALL_THICKNESS / 2 + 1
          if (start < bandStart && paddle.outerRadius > bandEnd) {
            segments.push([start, bandStart])
            start = bandEnd
          }
        }
        segments.push([start, paddle.outerRadius])
        for (const [segmentStart, segmentEnd] of segments) {
          const midRadius = (segmentStart + segmentEnd) / 2
          const body = this.#radialWall(polarPoint(maze.centre, midRadius, paddle.angle), segmentEnd - segmentStart, PADDLE_THICKNESS, paddle.angle)
          body.collisionFilter.category = CATEGORY_PADDLE
          this.#paddles.push({ body, ring, innerRadius: segmentStart, outerRadius: segmentEnd, angle: paddle.angle })
          this.#ringOfPaddle.set(body, ring)
          this.#placePaddle(this.#paddles[this.#paddles.length - 1]!, 0)
        }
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
    const applied: Record<RingId, number> = { inner: 0, outer: 0 }
    for (const ring of ['inner', 'outer'] as const) {
      // No wrapping: the logical Ring angle accumulates continuously, so
      // the raw delta is the true remaining sweep (a long drag must not
      // collapse into the short way round).
      const delta = this.#targets[ring] - this.#ringBodyAngles[ring]
      const move = Math.max(-MAX_RING_STEP_RAD, Math.min(MAX_RING_STEP_RAD, delta))
      applied[ring] = move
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

    this.#settleGhostFaces()
    if (!this.#ballRemoved) {
      // The squeeze belongs to the Ball: if it is no longer hugging the
      // lip the hold has ended, whatever the face is doing. Drop it
      // before the grip gets a chance to pull the Ball back.
      if (
        this.#activeSqueeze !== null &&
        !this.#ballHugsLip(this.#activeSqueeze)
      ) {
        this.#releaseSqueeze()
      }
      // Engage before the update, so the grip (below) is live on the
      // very substep the face's edge first touches the Ball.
      if (this.#activeSqueeze === null) {
        this.#maybeEngage(applied)
      }
      if (this.#activeSqueeze !== null) {
        // The grip (ADR 0024): the squeeze is the Ball held against the
        // lip by the face, not a property of the face's neighbourhood.
        // Stop the Ball dead before the step, then put it back at its
        // pinned position after the step: gravity pulls away from a
        // clockwise lip, and a solid face's overlap resolution would
        // kick a wedged Ball, so the kinematic pin owns both its radius
        // and its angle at the lip.
        const held = this.#activeSqueeze
        Matter.Body.setVelocity(this.#ball, { x: 0, y: 0 })
        const before = { x: this.#ball.position.x, y: this.#ball.position.y }
        Matter.Engine.update(this.#engine, dtMs)
        const contactArc = LIP_THICKNESS / 2 + this.ballRadius
        const pinPolar = held.lipAngle + held.lipSide * (contactArc / held.radius)
        Matter.Body.setPosition(
          this.#ball,
          polarPoint(this.#maze.centre, held.radius, pinPolar),
        )
        Matter.Body.setVelocity(this.#ball, { x: 0, y: 0 })
        this.#jumped = this.#jumpTaken(before)
        this.#rememberBall()
      } else {
        const before = { x: this.#ball.position.x, y: this.#ball.position.y }
        Matter.Engine.update(this.#engine, dtMs)
        this.#jumped = this.#jumpTaken(before)
        this.#rememberBall()
      }
    }
    return {
      trapHit: this.#trapHit(),
      homeReached: this.#homeReached(),
      fellOut: this.#fellOut(),
      jumped: this.#jumped,
      popped: this.#senseSqueeze(applied),
    }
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

  /** Remove the Ball (it popped under a squeeze, ADR 0024). Its reading
   * freezes, exactly as a swallowed Ball's does. */
  popBall(): void {
    this.swallowBall()
  }

  #rememberBall(): void {
    this.#lastBall = this.#readBall()
  }

  /**
   * The squeeze (GLOSSARY: Squeeze; ADR 0024). While the Ball is pinned
   * between a Paddle and a Blocker lip it stands still, and the Blocker's rim
   * Gate mouth stays sealed: the Ball cannot slip into the Blocker. Each
   * substep the squeezing Ring keeps grinding, the depth grows by that
   * substep's turn; past the deliberate threshold the Ball pops and the
   * seal drops.
   *
   * Engaging is strict (see #findEngagement) but holding is kinematic:
   * the squeeze belongs to the Ball at whichever lip it hugs, so the
   * grip pins it to that lip's face (radius and angle) while the same
   * face keeps grinding at the same lip in the same direction. Gravity
   * pulls away from a clockwise lip; the pin is what holds the Ball
   * there, not gravity. If the Ball is no longer hugging the lip the
   * squeeze ends — no grip, no seal, no count, no remote pop.
   * The Ring reversing hard — the Paddle backing off — releases at
   * once, the seal drops, and the depth heals away
   * (SQUEEZE_HEAL_PER_SUBSTEP): backing off always rescues the Ball.
   * A sub-threshold reversal (SQUEEZE_RESCUE_TURN_RAD) is a grind's
   * own jitter: the squeeze holds through it because the pin keeps the
   * Ball at the lip, and the reversal neither adds to nor subtracts
   * from the pop depth — only the furthest net forward grind past the
   * pin since engagement counts — so a slow deliberate retreat leaves
   * the window and releases without popping and a wave of corrections
   * leaves the accumulated depth intact. Re-grinding the same Blocker
   * before the depth has healed resumes the count rather than
   * restarting it, so a wiggle cannot stall a deliberate grind forever.
   */
  #senseSqueeze(applied: Record<RingId, number>): boolean {
    const engaged = this.#maybeEngage(applied)
    const squeeze = this.#activeSqueeze
    if (squeeze !== null && !this.#ballHugsLip(squeeze)) {
      // The Ball has left the lip: the squeeze is over — it can no
      // longer count or pop the Ball from wherever the Ball has gone.
      this.#releaseSqueeze()
      return false
    }
    if (engaged && squeeze !== null) {
      return this.#advanceSqueezeDepth(applied[squeeze.ring], squeeze)
    }
    if (squeeze !== null) {
      const turn = applied[squeeze.ring]
      if (turn * squeeze.grindSign < 0 && Math.abs(turn) >= SQUEEZE_RESCUE_TURN_RAD) {
        // The Ring reversed hard: the Paddle is backing off — rescue.
        this.#releaseSqueeze()
      } else if (
        Math.abs(
          wrapToPi(squeeze.paddleAngle + this.#ringBodyAngles[squeeze.ring] - squeeze.lipAngle),
        ) <= SQUEEZE_HOLD_WINDOW_RAD
      ) {
        // The same face is still grinding at the same lip. The pinned
        // Ball may be rattling, climbing the lip or mid solver kick —
        // the grind counts through all of it. A substep with no Ring
        // movement is a pause, not a grind: the tail starts running so
        // a long hesitation releases the squeeze and the depth heals.
        if (turn !== 0) {
          this.#squeezeGrace = SQUEEZE_GRACE_SUBSTEPS
        } else {
          this.#squeezeGrace--
          if (this.#squeezeGrace <= 0) {
            this.#releaseSqueeze()
            return false
          }
        }
        return this.#advanceSqueezeDepth(turn, squeeze)
      } else if (this.#squeezeGrace > 0) {
        // The face has left the lip: a short tail before releasing.
        this.#squeezeGrace--
      } else {
        this.#releaseSqueeze()
      }
      return false
    }
    if (this.#squeezeDepth > 0) {
      // Released and past the grace: the half-squeeze heals.
      this.#squeezeDepth = Math.max(0, this.#squeezeDepth - SQUEEZE_HEAL_PER_SUBSTEP)
    }
    return false
  }

  /** Account one substep of Ring turn to the live squeeze, returning
   * whether the pop threshold was reached. Turn is converted to the
   * arc distance the Paddle face moved at the Ball's pinned radius. A
   * sub-threshold reversal neither adds to nor subtracts from the
   * depth: the net signed progress past the pin is tracked against its
   * high-water mark, and only the amount by which it exceeds that mark
   * adds to the count (ADR 0024). */
  #advanceSqueezeDepth(turn: number, squeeze: ActiveSqueeze): boolean {
    this.#squeezeNet += turn * squeeze.radius * squeeze.grindSign
    if (this.#squeezeNet > this.#squeezeNetHigh) {
      this.#squeezeDepth += this.#squeezeNet - this.#squeezeNetHigh
      this.#squeezeNetHigh = this.#squeezeNet
    }
    if (this.#squeezeDepth >= POP_SQUEEZE_DISTANCE) {
      this.#releaseSqueeze()
      return true
    }
    return false
  }

  /** The Blocker lip the Ball is squeezed against, and the Ring whose
   * Paddle is grinding it, or null when the Ball is not squeezed. Pure
   * geometry, re-evaluated every substep — no contact events, no speed
   * guards: a real squeeze kicks the Ball hard in its very first
   * substep, so velocity can never be the discriminator. The geometry
   * is:
   *
   *  - the Ball sits just beyond one of a Blocker's lip angles (outside
   *    the Blocker's mouth, hugging that lip's face — within a lip
   *    thickness plus a radius of the face line);
   *  - a Paddle of some Ring spans the Ball's radius, and its face's
   *    leading edge is touching the Ball — the centre-line within half
   *    a thickness plus a radius of the Ball's centre on either side
   *    (SQUEEZE_FACE_WINDOW). A Ball cannot ride past a lip — the lips
   *    are walls across each Ring's channel — so a lip-hugging Ball
   *    the face's edge has reached is already wedged, face behind and
   *    lip ahead. Engaging at the touch is what lets the grip hold the
   *    Ball before the face's sharp inner tip, riding the same wall
   *    rail the resting Ball sits on, can kick it radially free.
   *
   * A Ball resting in the Blocker (centred between the lips) never hugs a
   * lip closely enough to engage, so a face sweeping the Blocker over its
   * resting place raises no seal under its feet. */
  #findEngagement(applied: Record<RingId, number>): ActiveSqueeze | null {
    if (this.#ballRemoved) {
      return null
    }
    const polar = this.#polarOfBall()
    const radius = this.#radiusOfBall()
    if (!this.#inSqueezeChannel(radius)) {
      return null
    }
    for (const [index, blocker] of this.#blockers.entries()) {
      const rel = wrapToPi(polar - blocker.angle)
      for (const side of [-1, 1] as const) {
        if (rel * side <= 0 || Math.abs(rel) <= blocker.halfAngle) {
          continue
        }
        const lipAngle = blocker.angle + side * blocker.halfAngle
        const hug = Math.abs(wrapToPi(polar - lipAngle)) * radius
        if (hug > SQUEEZE_HUG_LIMIT) {
          continue
        }
        for (const paddle of this.#paddles) {
          if (radius < paddle.innerRadius - this.ballRadius || radius > paddle.outerRadius + this.ballRadius) {
            continue
          }
          const ring = paddle.ring
          const face = wrapToPi(paddle.angle + this.#ringBodyAngles[ring] - polar) * radius
          if (face >= -SQUEEZE_FACE_WINDOW && face <= SQUEEZE_FACE_WINDOW) {
            const grindSign = Math.sign(applied[ring])
            if (grindSign === 0) {
              // A stationary face is not a grind. Without Ring movement
              // there is no engagement: a Paddle parked beside the Ball
              // never re-arms the squeeze, so the half-squeeze's depth
              // heals away while the player hesitates (ADR 0024) instead
              // of haunting the next touch of the same lip.
              continue
            }
            // The lip must lie AHEAD of the Ball along the face's push:
            // only that geometry pins (the face and the lip's face
            // close on the Ball). A face sweeping past a resting Ball
            // the other way pushes it along the lip's face — the
            // entry rest, where every Maze begins — and no squeeze
            // exists (ADR 0024).
            if (wrapToPi(lipAngle - polar) * grindSign <= 0) {
              continue
            }
            return {
              blocker: index,
              ring,
              lipAngle,
              lipSide: side,
              paddleAngle: paddle.angle,
              grindSign,
              radius,
              body: paddle.body,
            }
          }
        }
        return null
      }
    }
    return null
  }

  /** Whether a Ball at this radius sits in the Outer Ring's channel
   * where a Blocker lip can hold it: inside the channel's inner wall, and
   * no further than the Rim wall's thickness past the Rim's centre-line
   * (the wall band itself, not out into the Enclosure). */
  #inSqueezeChannel(radius: number): boolean {
    return (
      radius > this.#maze.outer.innerWall.radius &&
      radius < this.#maze.outer.outerWall.radius + WALL_THICKNESS
    )
  }

  /** Whether the Ball is still hugging this lip, on the lip's own side
   * of the Blocker mouth and inside the hug limit. The active squeeze
   * lives only as long as this holds (ADR 0024). */
  #ballHugsLip(lip: SqueezeLip): boolean {
    if (this.#ballRemoved) {
      return false
    }
    const blocker = this.#blockers[lip.blocker]
    if (blocker === undefined) {
      return false
    }
    const radius = this.#radiusOfBall()
    if (!this.#inSqueezeChannel(radius)) {
      return false
    }
    const polar = this.#polarOfBall()
    const rel = wrapToPi(polar - blocker.angle)
    if (rel * lip.lipSide <= 0 || Math.abs(rel) <= blocker.halfAngle) {
      return false
    }
    return Math.abs(wrapToPi(polar - lip.lipAngle)) * radius <= SQUEEZE_HUG_LIMIT
  }

  /** Raise one Blocker's seal (dropping any other's first). */
  #raiseSeal(blocker: number): void {
    if (this.#sealRaised === blocker) {
      return
    }
    this.#dropSeal()
    const target = this.#blockers[blocker]
    if (target !== undefined) {
      Matter.Composite.add(this.#engine.world, target.seal)
      this.#sealRaised = blocker
    }
  }

  #dropSeal(): void {
    if (this.#sealRaised === null) {
      return
    }
    const raised = this.#blockers[this.#sealRaised]
    if (raised !== undefined) {
      Matter.Composite.remove(this.#engine.world, raised.seal)
    }
    this.#sealRaised = null
  }

  /** Fire the engagement: the squeeze record (keeping the depth and the
   * grind direction across re-engagements of the same Blocker), the Blocker's
   * seal, the grace tail. Returns whether an engagement was found this
   * substep. Called before the physics update — so the grip is active
   * on the very first contact substep, before Matter's overlap
   * resolution can kick the Ball free — and again from #senseSqueeze
   * after it, for the depth count. */
  #maybeEngage(applied: Record<RingId, number>): boolean {
    const engagement = this.#findEngagement(applied)
    if (engagement === null) {
      return false
    }
    this.#squeezeGrace = SQUEEZE_GRACE_SUBSTEPS
    const previous = this.#activeSqueeze
    const sameBlocker = previous !== null && previous.blocker === engagement.blocker
    if (previous !== null && !sameBlocker) {
      // A squeeze on a different Blocker: the grind counts from zero. A
      // re-engagement of the same Blocker keeps the depth — the grind
      // a player wiggled through resumes where it left off, and the
      // heal that ran while released has already pared it down.
      this.#squeezeDepth = 0
    }
    const kept = sameBlocker && previous.body === engagement.body
    if (!kept) {
      // A new engagement starts its net forward-progress tracker over.
      // The substep that first reaches the Ball may have jumped past
      // the edge-touch line (the face's centre-line 10u behind the
      // Ball's centre): count only the distance actually travelled past
      // that touch, not the whole Ring step, so a fast face cannot pop
      // the Ball a third of the way across before it has really got
      // there. A re-engagement already inside the window counts this
      // substep's turn as before — its earlier travel was already
      // accounted for in the surviving (healing) depth.
      const face =
        wrapToPi(engagement.paddleAngle + this.#ringBodyAngles[engagement.ring] - this.#polarOfBall()) *
        engagement.radius
      const offset = face * engagement.grindSign
      const deltaUnits = Math.abs(applied[engagement.ring]) * engagement.radius
      const previousOffset = offset - deltaUnits
      const progress =
        previousOffset < -SQUEEZE_FACE_WINDOW
          ? Math.max(0, Math.min(deltaUnits, offset + SQUEEZE_FACE_WINDOW))
          : deltaUnits
      this.#squeezeNet = progress - deltaUnits
      this.#squeezeNetHigh = 0
    }
    this.#activeSqueeze = kept
      ? { ...engagement, body: previous.body, grindSign: previous.grindSign, radius: previous.radius }
      : this.#holdFace(engagement)
    this.#raiseSeal(engagement.blocker)
    return true
  }

  /** Switch a face's body to pass through the Ball (and remember it,
   * with the lip it is squeezing at and its grind direction, until it
   * has cleared the Ball again). */
  #holdFace<T extends ActiveSqueeze>(engagement: T): T {
    this.#ghostFaces.set(engagement.body, {
      lip: {
        blocker: engagement.blocker,
        lipAngle: engagement.lipAngle,
        lipSide: engagement.lipSide,
      },
      grindSign: engagement.grindSign,
    })
    engagement.body.collisionFilter.mask =
      (engagement.body.collisionFilter.mask ?? MASK_ALL) & ~CATEGORY_BALL
    return engagement
  }

  /** Restore ghosted faces once they are safely clear of the Ball. The
   * squeezing face stays passable for the whole active hold. After
   * release, a face stays passable while the Ball still hugs that
   * squeeze's lip until it clears the Ball on its approach side (so a
   * Ring reversing back across the Ball passes the face over it rather
   * than shoving the Ball off the lip); once the Ball no longer hugs
   * that lip (or there is no Ball), the face is restored as soon as its
   * centre-line is clear of the Ball on either side, so a free Ball can
   * never roll through a ghosted Paddle. */
  #settleGhostFaces(): void {
    if (this.#ghostFaces.size === 0) {
      return
    }
    for (const [body, ghost] of [...this.#ghostFaces]) {
      if (this.#activeSqueeze !== null && body === this.#activeSqueeze.body) {
        // The squeezing face stays passable for the whole hold, even
        // when the kinematic pin puts the Ball a little clear of it:
        // the face has not passed the Ball yet, and restoring its
        // collision mid-grind would fire the Ball off the lip.
        continue
      }
      if (this.#ballRemoved) {
        this.#unghost(body)
        continue
      }
      const ring = this.#ringOfPaddle.get(body)
      if (ring === undefined) {
        this.#unghost(body)
        continue
      }
      const face =
        wrapToPi(body.angle - this.#polarOfBall()) * this.#radiusOfBall()
      const clearance = this.ballRadius + PADDLE_THICKNESS / 2
      if (this.#ballHugsLip(ghost.lip)) {
        // Negative in the grind direction means the face is behind the
        // Ball — cleared on the side it approached from, moving away as
        // it backs off.
        if (-(face * ghost.grindSign) >= clearance) {
          this.#unghost(body)
        }
      } else if (Math.abs(face) >= clearance) {
        this.#unghost(body)
      }
    }
  }

  #unghost(body: Matter.Body): void {
    this.#ghostFaces.delete(body)
    body.collisionFilter.mask = (body.collisionFilter.mask ?? MASK_ALL) | CATEGORY_BALL
  }

  #releaseSqueeze(): void {
    // The face's body keeps passing through the Ball until it has
    // cleared the Ball on its approach side (#settleGhostFaces) — so a
    // reversal crossing back over the Ball never shoves it off the lip,
    // and re-enabling the collision while the face is still on the
    // Ball's spot never fires the Ball out explosively.
    this.#activeSqueeze = null
    this.#squeezeGrace = 0
    // The next engagement starts its net progress tracker over; the
    // accumulated depth persists (and heals while released).
    this.#squeezeNet = 0
    this.#squeezeNetHigh = 0
    // The depth is deliberately kept: it heals away through
    // SQUEEZE_HEAL_PER_SUBSTEP, so a resumed grind continues where it
    // left off but a later, separate touch starts (nearly) fresh.
    this.#dropSeal()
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
