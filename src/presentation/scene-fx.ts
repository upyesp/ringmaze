import type { GateModel, MazeModel, RingId, WallModel } from '../content/maze'
import type { RouteGateWall } from '../content/solver'
import { wrapToPi } from '../session/geometry'
import type { BallSnapshot, SessionSnapshot } from '../session/snapshot'

/**
 * The play scene's motion flourishes (spec story: "bright, colourful,
 * animation-rich presentation — Ball trail, Gate glow"): the Ball's
 * fading trail and a passed Gate's brief glow. Pure presentation state —
 * no Phaser, no DOM — so the update rules here are unit-testable
 * headless and the scene only draws what these buffers hold (ADR 0011's
 * palette feeds them colours at draw time).
 *
 * Both flourishes are animation, so a reduced-motion Attempt carries
 * neither (ADR 0011): the scene clears these buffers and skips feeding
 * them; instant play has no trail and no glow.
 *
 * Cheap by construction: the buffers hold a fixed pool of reused
 * records, so steady-state frames allocate nothing.
 */

/** The trail's length: the last so many sampled positions. */
export const TRAIL_MAX_POINTS = 10
/** Below this speed (stage units per second) the Ball is seated or
 * resting: no trail samples while it creeps. */
export const TRAIL_MIN_SPEED_UNITS_PER_S = 40
/** A trail point's full life: it fades to nothing over this span. */
export const TRAIL_LIFETIME_MS = 260
/** How long a passed Gate's glow lasts (brief, bounded decay). */
export const GLOW_DECAY_MS = 400
/** How many Gates may glow at once (the Ball passes Gates in sequence,
 * so this is headroom, not a queue). */
export const GLOW_MAX_GLOWS = 4
/** How far beyond the Ball's radius a wall may sit and still be the one
 * it crossed: the sensor fires at the wall's centreline, and a frame
 * later the Ball is a few units past it. */
export const GATE_MATCH_SLACK = 6

/** Which wall of the Maze model a route-style wall name resolves to. */
const WALLS: readonly { ring: RingId; wall: RouteGateWall; of: (maze: MazeModel) => WallModel }[] = [
  { ring: 'outer', wall: 'entry', of: (maze) => maze.outer.outerWall },
  { ring: 'outer', wall: 'moat', of: (maze) => maze.outer.innerWall },
  { ring: 'inner', wall: 'transfer', of: (maze) => maze.inner.outerWall },
  { ring: 'inner', wall: 'home', of: (maze) => maze.inner.innerWall },
]

/**
 * The Gate the Ball has just passed, read from where the Ball is: the
 * wall whose radius it sits on (within the Ball's radius plus slack) and
 * the Gate of that wall at the Ball's polar angle — the Gate events carry
 * no payload, so the presentation locates the pass itself. Null when the
 * Ball is far from every wall (no glow is owed).
 */
export function gateNearBall(
  maze: MazeModel,
  rings: SessionSnapshot['rings'],
  ball: BallSnapshot,
): GateRef | null {
  const dx = ball.x - maze.centre.x
  const dy = ball.y - maze.centre.y
  const radial = Math.hypot(dx, dy)
  const polar = Math.atan2(dy, dx)
  let best: { ring: RingId; wall: RouteGateWall; gates: readonly GateModel[]; ringAngle: number; miss: number } | null = null
  for (const entry of WALLS) {
    const model = entry.of(maze)
    const miss = Math.abs(radial - model.radius)
    if (best === null || miss < best.miss) {
      best = { ring: entry.ring, wall: entry.wall, gates: model.gates, ringAngle: rings[entry.ring].angle, miss }
    }
  }
  if (best === null || best.miss > ball.radius + GATE_MATCH_SLACK || best.gates.length === 0) {
    return null
  }
  let gateIndex = 0
  let nearestSpan = Number.POSITIVE_INFINITY
  for (const [i, gate] of best.gates.entries()) {
    // The Gate's span at the moment of the pass: ring-relative plus the
    // Ring's angle now (the same placement the draw and the Hint use).
    const world = gate.angle + best.ringAngle
    const off = Math.max(0, Math.abs(wrapToPi(polar - world)) - gate.halfAngle)
    if (off < nearestSpan) {
      nearestSpan = off
      gateIndex = i
    }
  }
  return { ring: best.ring, wall: best.wall, gateIndex }
}

/** Which Gate glowed: the Ring, the wall it sits in, and its index there. */
export interface GateRef {
  readonly ring: RingId
  readonly wall: RouteGateWall
  readonly gateIndex: number
}

/** One glowing Gate, with its fade strength (1 fresh → 0 spent). */
export interface GateGlowPoint {
  ref: GateRef
  /** The scene time the Gate was passed (the decay's clock). */
  atMs: number
  strength: number
}

/** The recently passed Gates, oldest first, each fading by age. */
export class GateGlow {
  readonly glows: GateGlowPoint[] = []
  readonly #spent: GateGlowPoint[] = []

  /** Glow a passed Gate; a re-passed Gate brightens anew, never stacks. */
  flash(ref: GateRef, atMs: number): void {
    const existing = this.glows.find(
      (glow) =>
        glow.ref.ring === ref.ring && glow.ref.wall === ref.wall && glow.ref.gateIndex === ref.gateIndex,
    )
    if (existing !== undefined) {
      existing.atMs = atMs
      existing.strength = 1
      return
    }
    const glow = this.#spent.pop() ?? { ref, atMs, strength: 1 }
    glow.ref = ref
    glow.atMs = atMs
    glow.strength = 1
    this.glows.push(glow)
    if (this.glows.length > GLOW_MAX_GLOWS) {
      this.#retire(0)
    }
  }

  /* Age the glows: fade every one, drop the spent. */
  update(nowMs: number): void {
    for (const glow of this.glows) {
      glow.strength = Math.max(0, 1 - (nowMs - glow.atMs) / GLOW_DECAY_MS)
    }
    while (this.glows.length > 0 && this.glows[0]!.strength <= 0) {
      // Glows are chronological, so the oldest fade first.
      this.#retire(0)
    }
  }

  /** Empty the glows (a fresh Attempt, or reduced motion taking over). */
  clear(): void {
    while (this.glows.length > 0) {
      this.#retire(this.glows.length - 1)
    }
  }

  /** Return one record to the pool. */
  #retire(index: number): void {
    const [glow] = this.glows.splice(index, 1)
    if (glow !== undefined) {
      this.#spent.push(glow)
    }
  }
}

/** One sampled Ball position, with its fade strength (1 fresh → 0 spent). */
export interface TrailPoint {
  x: number
  y: number
  /** The scene time the Ball was here (the fade's clock). */
  atMs: number
  strength: number
}

/** The Ball's recent positions, oldest first, fading by age. */
export class BallTrail {
  readonly points: TrailPoint[] = []
  /** Records retired from {@link points}, reused for the next samples. */
  readonly #spent: TrailPoint[] = []
  readonly #cap: number
  readonly #lifetimeMs: number

  constructor(cap: number = TRAIL_MAX_POINTS, lifetimeMs: number = TRAIL_LIFETIME_MS) {
    this.#cap = cap
    this.#lifetimeMs = lifetimeMs
  }

  /** Sample the Ball's position while it moves; a slow Ball adds nothing. */
  record(x: number, y: number, speedUnitsPerS: number, atMs: number): void {
    if (speedUnitsPerS < TRAIL_MIN_SPEED_UNITS_PER_S) {
      return
    }
    const point = this.#spent.pop() ?? { x, y, atMs, strength: 1 }
    point.x = x
    point.y = y
    point.atMs = atMs
    point.strength = 1
    this.points.push(point)
    if (this.points.length > this.#cap) {
      this.#retire(0)
    }
  }

  /** Age the trail: fade every point, drop the spent ones. */
  update(nowMs: number): void {
    for (const point of this.points) {
      point.strength = Math.max(0, 1 - (nowMs - point.atMs) / this.#lifetimeMs)
    }
    while (this.points.length > 0 && this.points[0]!.strength <= 0) {
      // Points are chronological, so the oldest fade first.
      this.#retire(0)
    }
  }

  /** Empty the trail (a fresh Attempt, or reduced motion taking over). */
  clear(): void {
    while (this.points.length > 0) {
      this.#retire(this.points.length - 1)
    }
  }

  /** Return one record to the pool. */
  #retire(index: number): void {
    const [point] = this.points.splice(index, 1)
    if (point !== undefined) {
      this.#spent.push(point)
    }
  }
}
