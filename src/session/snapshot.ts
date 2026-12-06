import type { MazeModel, RingId } from '../content/maze'
import type { Pars } from '../content/pars'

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
  /** The Timer remaining in this Attempt, in milliseconds; null when the
   * Maze has no Timer (its Maze data's hasTimer is false). Full until the
   * release — time before release is uncounted — then decremented on the
   * same fixed ticks as the Solve Time clock; frozen once the Attempt
   * ends and reset to the full duration on every restart (spec:
   * "Attempt rules"; GLOSSARY: Timer). */
  readonly timerRemainingMs: number | null
  /** The Maze's margined pars (content data, identical for the live
   * star-pace, the results screen and the Timer). Null for an unscored
   * Maze — the dev fixture — which never earns Stars. */
  readonly pars: Pars | null
  /** The live star-pace: the Stars the Attempt would earn if it ended
   * (as a solve) at this instant, after Hints. Once solved this IS the
   * final award; after a failed Attempt there is nothing to earn and it
   * is null, as it is for an unscored Maze. */
  readonly starPace: number | null
  /** The Stars awarded for a solved Attempt (1–3); null until then —
   * failures and unfinished Attempts earn none. */
  readonly stars: number | null
  /** The best Stars ever recorded for this Maze (maximum ever); null
   * when nothing is recorded yet or no store was injected. A worse
   * replay never lowers it. */
  readonly bestStars: number | null
  /** The best Solve Time ever recorded for this Maze (minimum ever, ms);
   * null when nothing is recorded yet or no store was injected. A worse
   * replay never lowers it. */
  readonly bestSolveTimeMs: number | null
  readonly ball: BallSnapshot
}
