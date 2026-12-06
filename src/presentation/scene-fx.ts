import type { MazeModel, RingId } from '../content/maze'
import type { RouteGateWall } from '../content/solver'
import { wrapToPi } from '../session/geometry'
import type { BallSnapshot, RingSnapshot } from '../session/snapshot'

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
