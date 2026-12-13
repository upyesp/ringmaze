import type { MazeModel } from '../content/maze'
import type { Tier } from '../content/tiers'
import type { SolveAttempt, SolveClock } from '../content/solver'
import { verifyMazeBounded, type VerificationOutcome } from '../content/verify'

/**
 * The verification worker's protocol and engine (ticket #46): one
 * posted request in — the Maze, its identity, its budget — and the
 * solver's diagnostics and outcome posted back. This module is the
 * testable half: it imports nothing browser-shaped, so the session
 * suites run it directly. {@link ./verify-worker.ts} is the three-line
 * glue that wires it to a real Worker's message events.
 *
 * The request deliberately carries no clock: functions cannot cross
 * `postMessage`, and the worker's own `performance.now` is the correct
 * timebase for the budget anyway. The executor on the main-thread side
 * strips everything but these fields.
 */

/** One verification run, as it crosses the pipe (the executor's request, minus its functions). */
export interface VerifyWorkerRequest {
  readonly maze: MazeModel
  /** The Maze's key in the caller's context — the custom id for Custom Mazes. */
  readonly key: string
  readonly tier: Tier
  /** The rung's wall-clock budget in milliseconds. */
  readonly budgetMs: number
  /** Test-only: a fake clock, injected by the handler's own tests. Never set by the production executor. */
  readonly clock?: SolveClock
}

/** One message back: a validated candidate, or the run's end. */
export type VerifyWorkerResponse =
  | { readonly kind: 'progress'; readonly attempt: SolveAttempt }
  | { readonly kind: 'outcome'; readonly outcome: VerificationOutcome }

/**
 * Run one bounded verification and post every validated candidate and
 * the outcome through `post`. The solver is synchronous here — which is
 * exactly the point: on the main thread it would freeze the UI; in the
 * worker it cannot touch anything the UI needs.
 */
export function verifyInWorker(request: VerifyWorkerRequest, post: (response: VerifyWorkerResponse) => void): void {
  const outcome = verifyMazeBounded(request.maze, request.key, request.tier, {
    budgetMs: request.budgetMs,
    clock: request.clock,
    trace: (attempt) => post({ kind: 'progress', attempt }),
  })
  post({ kind: 'outcome', outcome })
}
