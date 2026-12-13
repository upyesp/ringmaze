import type { MazeModel } from '../content/maze'
import type { Tier } from '../content/tiers'
import type { SolveAttempt, SolveClock } from '../content/solver'
import { verifyMazeBounded, type VerificationOutcome, type VerifiedMaze } from '../content/verify'

/**
 * The session-layer verification runner (spec #41, Implementation
 * Decisions "Verification"; ADR 0022; ticket #44). Saving a Custom Maze
 * and first-opening a shared one both run the Solver under a budget —
 * the budget ladder: about 30 seconds first (ADR 0022's save and
 * first-open budget), one explicit "Try again" at about 2 minutes, and
 * a second budget failure is final: "too complex for this device". The
 * ladder resets per maze context — every {@link VerificationRunner.start}
 * begins again at the first rung.
 *
 * The pinned requirement (spec #41) is cancelable and a responsive UI —
 * the mechanism is an injected {@link VerifyExecutor}: a run is a
 * promise plus progress ticks plus an {@link VerifyHandle.abandon} hook,
 * so the solve runs off the session's thread (a Worker executor in the
 * browser composition: the content solver is a synchronous CPU-bound
 * search, and time-slicing it would mean reimplementing it). The
 * default {@link inlineVerifyExecutor} runs the bounded verifier in a
 * microtask — right for tests and instantly-solvable Mazes. Cancel
 * takes effect promptly wherever the run actually is: the runner marks
 * the context cancelled at once and ignores whatever the abandoned run
 * later reports — no partial state remains.
 *
 * The DOM presentation of the states ("Verifying…", the retry offer,
 * the refusals) is other tickets' job; this layer only decides.
 */

/**
 * The ladder's first rung: the save and first-open budget (ADR 0022's
 * "about 30 seconds"; spec #41 story 25). Session-layer policy — the
 * content layer deliberately carries only the mechanism.
 */
export const FIRST_VERIFY_BUDGET_MS = 30_000

/**
 * The explicit retry's budget (ADR 0022's "one explicit retry at about
 * 2 minutes"; spec #41 story 40) — the slower device's fair second
 * chance, and the last rung: past it, "too complex for this device".
 */
export const RETRY_VERIFY_BUDGET_MS = 120_000

/** One run handed to the executor: the Maze, its context, and this rung's bounds. */
export interface VerifyRequest {
  readonly maze: MazeModel
  /** The Maze's key in the caller's context — the custom id for Custom Mazes. */
  readonly key: string
  readonly tier: Tier
  /** This rung's wall-clock budget in milliseconds (the ladder's position). */
  readonly budgetMs: number
  /** The runner's injected clock, forwarded to the solver's budget check. */
  readonly clock?: SolveClock
  /** Validated-candidate progress, in validation order (the solver's diagnostics idiom). */
  readonly onProgress?: (attempt: SolveAttempt) => void
}

/** A run in the executor's hands: its end, and how to stop it now. */
export interface VerifyHandle {
  /** Settles with the run's outcome — eventually, however the executor can. */
  readonly outcome: Promise<VerificationOutcome>
  /** Stop the run as soon as possible (a Worker executor terminates). The
   * promise may then settle however the executor can manage; the runner
   * has already detached from it. */
  abandon(): void
}

/**
 * Where the solve actually runs. The session layer decides the ladder,
 * the states and the cancellation; the executor only executes — inline
 * in a microtask here, in a Worker in the browser composition.
 */
export interface VerifyExecutor {
  run(request: VerifyRequest): VerifyHandle
}

/** How a verification context stands right now (the states the UI builds on). */
export type VerificationState =
  /** No verification in this context yet. */
  | { readonly phase: 'idle' }
  /** A run is in flight; `rung` is the ladder position (1: first budget, 2: the explicit retry). */
  | { readonly phase: 'verifying'; readonly rung: 1 | 2 }
  /** The first rung spent its budget; the explicit "Try again" (story 40) is offered. */
  | { readonly phase: 'awaiting-retry' }
  /** Verified: the Maze keeps the Solver's Route and Pars (story 26). */
  | { readonly phase: 'verified'; readonly verified: VerifiedMaze }
  /** No Route exists (story 24): refused, with where the Ball got stuck. */
  | { readonly phase: 'no-route'; readonly stuck: SolveAttempt | null }
  /** Both rungs spent their budgets (story 41): final, not retryable. */
  | { readonly phase: 'too-complex' }
  /** Cancelled (story 23): the context ends, no partial state remains. */
  | { readonly phase: 'cancelled' }

/**
 * The default executor: the content layer's bounded verifier, run in a
 * microtask so {@link VerificationRunner.start} hands control straight
 * back — the run's outcome arrives on a later tick, exactly as a
 * Worker's would. The injected clock bounds the search; abandonment
 * skips a run that has not begun (an already-running synchronous solve
 * cannot be interrupted, so the browser composition — which needs real
 * mid-solve cancellation — wires a Worker executor instead).
 */
export const inlineVerifyExecutor: VerifyExecutor = {
  run(request: VerifyRequest): VerifyHandle {
    let abandoned = false
    const outcome = new Promise<VerificationOutcome>((resolve, reject) => {
      queueMicrotask(() => {
        if (abandoned) {
          reject(new Error('verification abandoned before it began'))
          return
        }
        resolve(
          verifyMazeBounded(request.maze, request.key, request.tier, {
            budgetMs: request.budgetMs,
            clock: request.clock,
            trace: request.onProgress,
          }),
        )
      })
    })
    return {
      outcome,
      abandon: () => {
        abandoned = true
      },
    }
  },
}

/** The runner's options: everything a test or composition injects. */
export interface VerificationRunnerOptions {
  /** The clock forwarded to every rung's budget check; the solver
   * defaults it to performance.now(). Tests inject a fake. */
  readonly clock?: SolveClock
}

/**
 * The budget ladder, cancelation and outcome states for one verification
 * context — the save gate's and the import flow's engine (spec #41). One
 * run at a time: a {@link VerificationRunner.start} while a run is in
 * flight abandons it and resets the ladder.
 */
export class VerificationRunner {
  readonly #executor: VerifyExecutor
  readonly #clock: SolveClock | undefined
  /** Fired on every state change and progress tick (the app's onChange idiom). */
  onChange: (() => void) | null = null
  #state: VerificationState = { phase: 'idle' }
  /** The active run's handle; null whenever no run is in flight. */
  #handle: VerifyHandle | null = null
  /** The rung of the run in flight (ladder position for the settle mapping). */
  #rung: 1 | 2 = 1
  /** The context's Maze — what a retry reruns at the bigger budget. */
  #maze: MazeModel | null = null
  #key = ''
  #tier: Tier | null = null
  /** The active run's latest validated candidate; cleared with the context. */
  #progress: SolveAttempt | null = null
  /** The active run's last candidate that failed, and where (the stuck hint). */
  #lastFailure: SolveAttempt | null = null

  constructor(executor: VerifyExecutor, options: VerificationRunnerOptions = {}) {
    this.#executor = executor
    this.#clock = options.clock
  }

  /** The context's current state. */
  get state(): VerificationState {
    return this.#state
  }

  /** The run in flight's latest validated candidate, or null. */
  get progress(): SolveAttempt | null {
    return this.#progress
  }

  /**
   * Begin verifying a Maze at the ladder's first rung. Starts a fresh
   * context: an in-flight run is abandoned, the ladder resets, and the
   * new Maze becomes what a retry would rerun.
   */
  start(maze: MazeModel, key: string, tier: Tier): void {
    this.#detach()
    this.#maze = maze
    this.#key = key
    this.#tier = tier
    this.#begin(1)
  }

  /**
   * Run the explicit retry (story 40): the same Maze again, at the
   * retry budget. Only the retry offer makes this valid — a second
   * budget failure ends the context as too-complex.
   */
  retry(): void {
    if (this.#state.phase !== 'awaiting-retry') {
      throw new Error('retry is offered only after a first budget failure')
    }
    this.#begin(2)
  }

  /**
   * Abandon the run in flight — or a retry offer — ending the context as
   * cancelled: the executor is told to stop, progress is dropped, and
   * whatever the abandoned run later reports is ignored. Cancelling an
   * already-ended context does nothing.
   */
  cancel(): void {
    const cancelable = this.#state.phase === 'verifying' || this.#state.phase === 'awaiting-retry'
    if (!cancelable) {
      return
    }
    this.#detach()
    this.#state = { phase: 'cancelled' }
    this.#emit()
  }

  /** Launch one rung against the context's Maze. */
  #begin(rung: 1 | 2): void {
    const maze = this.#maze!
    const handle = this.#executor.run({
      maze,
      key: this.#key,
      tier: this.#tier!,
      budgetMs: rung === 1 ? FIRST_VERIFY_BUDGET_MS : RETRY_VERIFY_BUDGET_MS,
      clock: this.#clock,
      onProgress: (attempt) => {
        if (this.#handle !== handle) {
          return
        }
        this.#progress = attempt
        if (attempt.failure !== null) {
          this.#lastFailure = attempt
        }
        this.#emit()
      },
    })
    this.#handle = handle
    this.#rung = rung
    this.#progress = null
    this.#lastFailure = null
    this.#state = { phase: 'verifying', rung }
    this.#emit()
    handle.outcome.then(
      (outcome) => this.#settle(handle, outcome),
      () => this.#settle(handle, null),
    )
  }

  /** Tell the run in flight to stop and forget everything about it. */
  #detach(): void {
    const handle = this.#handle
    if (handle !== null) {
      this.#handle = null
      handle.abandon()
    }
    this.#progress = null
    this.#lastFailure = null
  }

  /** Map a settled outcome onto the state, unless the run was detached. */
  #settle(handle: VerifyHandle, outcome: VerificationOutcome | null): void {
    if (this.#handle !== handle) {
      // A detached run's late report (cancelled, or superseded by a new
      // start) changes nothing — no partial state remains.
      return
    }
    this.#handle = null
    this.#progress = null
    if (outcome === null) {
      // The executor stopped without an outcome (a worker that errored
      // or died): the honest reading is the same as a cancel — nothing
      // was verified and nothing remains.
      this.#state = { phase: 'cancelled' }
    } else {
      switch (outcome.end) {
        case 'verified':
          this.#state = { phase: 'verified', verified: outcome.verified }
          break
        case 'no-route':
          // The hint data (story 24): the last candidate that failed and
          // the stage it failed at; null when no candidate ever ran.
          this.#state = { phase: 'no-route', stuck: this.#lastFailure }
          break
        case 'budget-exceeded':
          this.#state = this.#rung === 1 ? { phase: 'awaiting-retry' } : { phase: 'too-complex' }
          break
      }
    }
    this.#emit()
  }

  #emit(): void {
    this.onChange?.()
  }
}
