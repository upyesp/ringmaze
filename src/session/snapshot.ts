import type { MazeModel, RingId } from '../content/maze'

/**
 * Attempt phases (spec: "Attempt rules"). The Session starts a Maze in
 * Ready; Running begins at release, and Results end the Attempt.
 */
export type Phase = 'gallery' | 'ready' | 'running' | 'results'

/** One Ring's part of the snapshot. Angles are unbounded radians. */
export interface RingSnapshot {
  readonly angle: number
}

/** Where the Ball is in the Maze's physical structure. */
export type BallRegion = 'spout' | 'outer' | 'moat' | 'inner' | 'home'

/** The Ball's state within the Attempt. */
export type BallState = 'held' | 'free' | 'home' | 'trapped'

export interface BallSnapshot {
  readonly x: number
  readonly y: number
  /** Velocity in stage units per second. */
  readonly vx: number
  readonly vy: number
  readonly radius: number
  readonly state: BallState
  readonly region: BallRegion
}

/** How the Attempt ended, once it has. */
export type AttemptResult = 'solved' | 'failed'

/**
 * The Session's full observable state at an instant. Immutable: consumers
 * render it freely but never mutate it.
 */
export interface SessionSnapshot {
  readonly phase: Phase
  /** The Maze model being played (frozen content data). */
  readonly maze: MazeModel
  readonly rings: { readonly inner: RingSnapshot; readonly outer: RingSnapshot }
  /** The Ring chosen by the current drag, or null when no drag is active. */
  readonly activeRing: RingId | null
  /**
   * True while an Entry Gate of the rim sits beneath the Spout: the Ball's
   * release window (spec: "Spout ready signal"). Purely geometric — the
   * presentation pulses the Spout while the Ball waits (phase Ready) and
   * this is true.
   */
  readonly spoutReady: boolean
  /** Set when the Attempt ends: solved (Home) or failed (a Trap). */
  readonly result: AttemptResult | null
  /** Solve Time: simulated milliseconds since release; zero before it,
   * frozen once the Attempt ends (spec: "Solve Time — from release to Home"). */
  readonly solveTimeMs: number
  /** Rotation: the sum of absolute angular change of both Rings after the
   * release, radians; turning before the release is uncounted (spec:
   * "Attempt rules — Rotation accumulates... after release"). */
  readonly rotation: number
  /** Hints remaining in this Attempt (three at the start; spending them
   * arrives with the Hints ticket). Every restart restores the count. */
  readonly hintsRemaining: number
  readonly ball: BallSnapshot
}
