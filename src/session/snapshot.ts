import type { MazeModel, RingId } from '../content/maze'
import type { Pars } from '../content/pars'
import type { RouteGateWall, RouteStep } from '../content/solver'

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

/**
 * The Ball's state within the Attempt. `held` waits in the Spout;
 * `free` is in play; `home` has solved the Attempt; `trapped` was
 * swallowed by a Trap; `lost` is out of the Maze for good (GLOSSARY:
 * Lost) — below the Maze's lowest part, where the Enclosure holds it in
 * view until the Attempt restarts (ADR 0021); `popped` burst under a
 * squeeze between a Paddle and a Blocker (GLOSSARY: Popped; ADR 0024) —
 * it is gone, and the burst plays where it stood until the restart.
 */
export type BallState = 'held' | 'free' | 'home' | 'trapped' | 'lost' | 'popped'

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
 * The active Hint's reveal (GLOSSARY: "a paid reveal of the next Gate
 * the Ball must pass through, taken from the Solver's Route"). The Gate
 * is ring-relative: the presentation adds the Ring's snapshot angle to
 * place it, which is what makes the highlight follow the Ring's
 * rotation. The rotation to target is the shortest signed rotation
 * bringing the Gate from where it is right now to its working position;
 * its sign is the direction to turn (+1 clockwise on screen). A carry
 * step reveals the Paddle's push instead (its named Gate is the home
 * Gate it prepares): rotationToTarget is zero and turnDirection is the
 * route's chosen sweep direction. Null while no Hint is showing.
 */
export interface HintReveal {
  readonly ring: RingId
  /** Which wall the revealed Gate sits in (resolves its radius from the Maze model). */
  readonly wall: RouteGateWall
  /** The step's Gate, by index in that wall's Gate list. */
  readonly gateIndex: number
  /** The route step's role: 'align' brings the Gate to its working position; 'carry' is the Paddle's push. */
  readonly role: RouteStep['role']
  /** The Gate's centre, ring-relative radians in [-π, π). */
  readonly gateAngle: number
  /** Half the Gate's angular span, radians. */
  readonly gateHalfAngle: number
  /** Shortest signed rotation (radians) from the Gate's current position to its working position; zero for a carry. */
  readonly rotationToTarget: number
  /** Which way to turn the Ring: +1 clockwise on screen, −1 counter-clockwise. */
  readonly turnDirection: 1 | -1
}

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
  /** Set when the Attempt ends: solved (Home) or failed (a Trap, an
   * expired Timer or a Lost Ball). */
  readonly result: AttemptResult | null
  /** Solve Time: simulated milliseconds since release; zero before it,
   * frozen once the Attempt ends (spec: "Solve Time — from release to Home"). */
  readonly solveTimeMs: number
  /** Rotation: the sum of absolute angular change of both Rings after the
   * release, radians; turning before the release is uncounted (spec:
   * "Attempt rules — Rotation accumulates... after release"). */
  readonly rotation: number
  /** Hints remaining in this Attempt (three at the start; the Hints
   * ticket spends them). Every restart restores the count. */
  readonly hintsRemaining: number
  /** The active Hint's reveal — the next route step for the Ball's
   * observed progress — or null while no Hint is showing. Spent with
   * useHint(); the reveal clears when the Ball passes the revealed Gate
   * (or when the carry's Ball seats itself), and on every restart. */
  readonly hint: HintReveal | null
  /** Whether the device still owes the first-Hint confirmation (the
   * −1 Star cost explained once, remembered in the progress store).
   * Always false without an injected store. */
  readonly hintConfirmationNeeded: boolean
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
  /** True while this Attempt is a solved one on the played set's last
   * Maze — the completion celebration's state (spec: "A completion
   * celebration after the thirtieth Maze"). The presentation renders
   * its flourish from this; the one-shot `gameCompleted` event names the
   * moment in the stream. False from a restart (the Attempt is no longer
   * solved) and for every Maze that is not the set's last. */
  readonly celebratesCompletion: boolean
  /**
   * The Tier Unlock this solved Attempt celebrates, or null (GLOSSARY:
   * Tier Unlock; ADR 0017): non-null while this Attempt is a solved one
   * on the tenth Maze of a Tier whose boundary celebration the device
   * has not seen yet — the banner over the Maze names the next Tier
   * from it, once per boundary, tracked with the Bests. The one-shot
   * `tierUnlocked` event names the moment in the stream. Same lifecycle
   * as {@link celebratesCompletion}: null from a restart, and for every
   * Maze that is not an uncelebrated boundary.
   */
  readonly tierUnlock: { readonly cleared: string; readonly next: string } | null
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
