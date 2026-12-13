import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, type MazeModel } from '../src/content/maze'
import { type SolveAttempt } from '../src/content/solver'
import { type Tier } from '../src/content/tiers'
import { verifyMazeBounded, type VerificationOutcome, type VerifiedMaze } from '../src/content/verify'
import {
  FIRST_VERIFY_BUDGET_MS,
  RETRY_VERIFY_BUDGET_MS,
  inlineVerifyExecutor,
  VerificationRunner,
  type VerificationState,
  type VerifyExecutor,
  type VerifyHandle,
  type VerifyRequest,
} from '../src/session/verify-runner'

/**
 * The session seam's verification runner (spec #41, Implementation
 * Decisions "Verification"; ticket #44): the budget ladder (30 s, one
 * explicit retry at 2 min, then "too complex for this device"),
 * cancelable runs, and outcomes surfaced to the save gate and the import
 * flow. The executor is injected, so every test drives the runner with a
 * scripted fake — no test ever waits.
 */

/** Let the runner's already-settled promise chains run their microtasks. */
const flushTasks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** A scripted executor: records requests, hands the test the settle and progress controls. */
class ScriptedExecutor implements VerifyExecutor {
  readonly requests: VerifyRequest[] = []
  /** One entry per run, in run order: whether the runner told it to stop. */
  readonly handles: { abandoned(): boolean }[] = []
  /** One resolver per run, in run order — each run's promise settles once. */
  #settlers: { resolve(value: VerificationOutcome): void; reject(error: Error): void }[] = []

  /** Whether the runner told the current run to stop (worker: terminate). */
  get abandoned(): boolean {
    return this.handles.at(-1)?.abandoned() ?? false
  }

  run(request: VerifyRequest): VerifyHandle {
    this.requests.push(request)
    const handle = { abandoned: false }
    this.handles.push({ abandoned: () => handle.abandoned })
    const outcome = new Promise<VerificationOutcome>((resolve, reject) => {
      this.#settlers.push({ resolve, reject })
    })
    return {
      outcome,
      abandon: () => {
        handle.abandoned = true
      },
    }
  }

  /** The oldest unsettled run dies without an outcome (worker: error/death). */
  fail(error: Error): Promise<void> {
    const settle = this.#settlers.shift()
    if (settle === undefined) throw new Error('no unsettled run')
    return flushTasks().then(() => settle.reject(error))
  }

  /** A validated candidate observed by the run (the solver's trace idiom). */
  emit(attempt: SolveAttempt): void {
    this.requests.at(-1)?.onProgress?.(attempt)
  }

  /** The oldest unsettled run's end (worker: the result message). */
  settle(outcome: VerificationOutcome): Promise<void> {
    const settle = this.#settlers.shift()
    if (settle === undefined) throw new Error('no unsettled run')
    return flushTasks().then(() => settle.resolve(outcome))
  }
}

/** The failed-candidate diagnostics a trace emits (the shape is the solver's). */
const failedAttempt = (stage: string): SolveAttempt =>
  ({
    plan: {},
    postRotation: 0,
    rotation: null,
    failure: stage,
  }) as unknown as SolveAttempt

/** The verified outcome for a Maze, produced by the unbounded verifier. */
const verifiedOutcome = (
  maze: MazeModel,
  key: string,
  tier: Tier,
): { readonly end: 'verified'; readonly verified: VerifiedMaze } => {
  const outcome = verifyMazeBounded(maze, key, tier)
  if (outcome.end !== 'verified') throw new Error(`fixture maze did not verify: ${outcome.end}`)
  return outcome
}

/** The Maze whose Transfer can never align — the solver's no-route fixture. */
const stranded = (): MazeModel => {
  const handmade = createHandmadeMaze()
  return { ...handmade, inner: { ...handmade.inner, outerWall: { ...handmade.inner.outerWall, gates: [] } } }
}

/** Assert the state is verified and hand back the VerifiedMaze. */
const expectVerified = (state: VerificationState): VerifiedMaze => {
  expect(state.phase).toBe('verified')
  if (state.phase !== 'verified') throw new Error(`expected verified, got ${state.phase}`)
  return state.verified
}

describe('the inline executor (the real bounded verifier)', () => {
  /** A fake clock that advances `stepMs` per reading, continuing across runs. */
  const fakeClock = (stepMs: number): (() => number) => {
    let now = 0
    return () => {
      const reading = now
      now += stepMs
      return reading
    }
  }

  // The waits here are exact (a fake clock; one macrotask tick per
  // rung), but the run itself is the real CPU-bound solver — the point
  // of the test — and a loaded CI box can push it past vitest's 5 s
  // default. This is headroom, not a wait the test performs.
  it('lives the whole ladder on real budgets: 30 s fails, the 2 min retry verifies', { timeout: 30_000 }, async () => {
    // Readings 25 s apart: at the 30 s first budget the second candidate
    // never validates (the handmade Maze's first candidate fails), but
    // the 120 s retry runs it — the slower device's fair second chance,
    // proven on the solver itself.
    const runner = new VerificationRunner(inlineVerifyExecutor, { clock: fakeClock(25_000) })
    const maze = createHandmadeMaze()
    const expected = verifyMazeBounded(maze, 'custom-11', 'warm-up')
    if (expected.end !== 'verified') throw new Error('fixture maze did not verify')

    runner.start(maze, 'custom-11', 'warm-up')
    expect(runner.state).toEqual({ phase: 'verifying', rung: 1 })
    await flushTasks()
    expect(runner.state).toEqual({ phase: 'awaiting-retry' })

    runner.retry()
    await flushTasks()
    const verified = expectVerified(runner.state)
    expect(JSON.stringify(verified.route)).toBe(JSON.stringify(expected.verified.route))
    expect(JSON.stringify(verified.pars)).toBe(JSON.stringify(expected.verified.pars))
  })

  it('ends too-complex when both rungs exhaust with nothing validated', async () => {
    // Readings 200 s apart: neither the 30 s nor the 120 s budget
    // validates even one candidate — the final verdict (story 41).
    const runner = new VerificationRunner(inlineVerifyExecutor, { clock: fakeClock(200_000) })
    runner.start(createHandmadeMaze(), 'custom-12', 'warm-up')
    await flushTasks()
    expect(runner.state).toEqual({ phase: 'awaiting-retry' })
    expect(runner.progress).toBeNull()

    runner.retry()
    await flushTasks()
    expect(runner.state).toEqual({ phase: 'too-complex' })
  })

  it('refuses a candidate-less Maze as no-route with no stuck hint', async () => {
    // The stranded fixture has no candidates at all: the verifier ends
    // no-route before any validation, so there is nothing to point at.
    const runner = new VerificationRunner(inlineVerifyExecutor)
    runner.start(stranded(), 'custom-13', 'warm-up')
    await flushTasks()
    expect(runner.state.phase).toBe('no-route')
    expect(runner.state.phase === 'no-route' && runner.state.stuck).toBeNull()
  })
})

describe('the verification runner', () => {
  it('records progress ticks while the run is in flight', () => {
    const executor = new ScriptedExecutor()
    const runner = new VerificationRunner(executor)
    runner.start(createHandmadeMaze(), 'custom-2', 'warm-up')

    // Progress observable at the seam while the solve is still pending:
    // each validated candidate the executor reports updates the run.
    executor.emit(failedAttempt('drop'))
    expect(runner.progress?.failure).toBe('drop')
    executor.emit(failedAttempt('transfer'))
    expect(runner.progress?.failure).toBe('transfer')
    expect(runner.state).toEqual({ phase: 'verifying', rung: 1 })
  })

  it('refuses a no-route Maze with where the Ball got stuck', async () => {
    const executor = new ScriptedExecutor()
    const runner = new VerificationRunner(executor)
    runner.start(createHandmadeMaze(), 'custom-2', 'warm-up')

    executor.emit(failedAttempt('drop'))
    executor.emit(failedAttempt('transfer'))
    await executor.settle({ end: 'no-route' })

    // The refusal carries the hint data (story 24): the last candidate
    // that failed, and the stage it failed at — the solver's own
    // diagnostics, lossless for the presentation to phrase.
    expect(runner.state.phase).toBe('no-route')
    if (runner.state.phase !== 'no-route') throw new Error('unreachable')
    expect(runner.state.stuck?.failure).toBe('transfer')
  })

  it('reads an executor that dies without an outcome as cancelled', async () => {
    // A worker that errors or dies cannot produce a verdict: the honest
    // reading is the cancel's — nothing was verified, nothing remains —
    // and the ladder resets, so a fresh start begins at 30 s again.
    const executor = new ScriptedExecutor()
    const runner = new VerificationRunner(executor)
    runner.start(createHandmadeMaze(), 'custom-14', 'warm-up')
    executor.emit(failedAttempt('drop'))

    await executor.fail(new Error('worker errored'))

    expect(runner.state).toEqual({ phase: 'cancelled' })
    expect(runner.progress).toBeNull()
  })

  it('abandons an in-flight run when a new start begins a fresh context', async () => {
    const executor = new ScriptedExecutor()
    const runner = new VerificationRunner(executor)
    const first = createHandmadeMaze()
    runner.start(first, 'custom-9', 'warm-up')

    // A new Maze arrives (the editor saved again, or the import flow
    // started): the old run is stopped, not waited on.
    const second = createHandmadeMaze()
    runner.start(second, 'custom-10', 'warm-up')
    expect(executor.handles[0]!.abandoned()).toBe(true)
    expect(runner.state).toEqual({ phase: 'verifying', rung: 1 })
    expect(executor.requests).toHaveLength(2)
    expect(executor.requests[1]!.maze).toBe(second)

    // The first run's late report changes nothing.
    await executor.settle(verifiedOutcome(first, 'custom-9', 'warm-up'))
    expect(runner.state).toEqual({ phase: 'verifying', rung: 1 })

    // And the second run still settles normally.
    await executor.settle(verifiedOutcome(second, 'custom-10', 'warm-up'))
    expect(runner.state.phase).toBe('verified')
    expect(runner.state.phase === 'verified' && runner.state.verified.key).toBe('custom-10')
  })

  it('cancels a retry offer, and does nothing once the context has ended', async () => {
    const executor = new ScriptedExecutor()
    const runner = new VerificationRunner(executor)
    runner.start(createHandmadeMaze(), 'custom-8', 'warm-up')
    await executor.settle({ end: 'budget-exceeded' })

    // The player declines the "Try again" (story 23's cancel, at the
    // retry offer): the context ends cancelled.
    runner.cancel()
    expect(runner.state).toEqual({ phase: 'cancelled' })
    expect(() => runner.retry()).toThrow()

    // An ended context has nothing to cancel: terminal states stand.
    runner.cancel()
    expect(runner.state).toEqual({ phase: 'cancelled' })
    runner.start(createHandmadeMaze(), 'custom-8', 'warm-up')
    await executor.settle(verifiedOutcome(createHandmadeMaze(), 'custom-8', 'warm-up'))
    runner.cancel()
    expect(runner.state.phase).toBe('verified')
  })

  it('stays responsive during a long fake solve: ticks interleave, cancel is prompt, nothing remains', async () => {
    const executor = new ScriptedExecutor()
    const runner = new VerificationRunner(executor)
    const transitions: VerificationState['phase'][] = []
    runner.onChange = () => transitions.push(runner.state.phase)
    runner.start(createHandmadeMaze(), 'custom-7', 'warm-up')

    // The run is pending — the executor has not settled — yet the
    // session keeps handing control back: ticks arrive and are observed
    // between ticks of the surrounding program (worker: message events
    // on a free main thread).
    expect(runner.state).toEqual({ phase: 'verifying', rung: 1 })
    executor.emit(failedAttempt('drop'))
    executor.emit(failedAttempt('pocket'))
    expect(runner.progress?.failure).toBe('pocket')

    // Cancel takes effect promptly while the fake solve is still running
    // (story 23): the context ends at once and the executor is told to
    // stop now (a worker executor terminates).
    runner.cancel()
    expect(runner.state).toEqual({ phase: 'cancelled' })
    expect(executor.abandoned).toBe(true)
    // No partial state remains: no progress, no outcome, no rung.
    expect(runner.progress).toBeNull()

    // The abandoned run's eventual report is ignored — even a verified
    // one: the context is over.
    await executor.settle(verifiedOutcome(createHandmadeMaze(), 'custom-7', 'warm-up'))
    expect(runner.state).toEqual({ phase: 'cancelled' })

    // Every change was announced, in order, for the presentation.
    expect(transitions).toEqual(['verifying', 'verifying', 'verifying', 'cancelled'])
  })

  it('resets the ladder per maze context and refuses a stray retry', async () => {
    const executor = new ScriptedExecutor()
    const runner = new VerificationRunner(executor)

    // retry() is only meaningful on the retry offer (a stray call is a
    // caller bug, not a state to paper over).
    expect(() => runner.retry()).toThrow()

    runner.start(createHandmadeMaze(), 'custom-5', 'warm-up')
    await executor.settle({ end: 'budget-exceeded' })
    expect(runner.state).toEqual({ phase: 'awaiting-retry' })
    expect(() => runner.retry()).not.toThrow()

    // A new Maze is a fresh context: the ladder starts again at 30 s —
    // never straight at the retry budget.
    const next = createHandmadeMaze()
    runner.start(next, 'custom-6', 'warm-up')
    expect(runner.state).toEqual({ phase: 'verifying', rung: 1 })
    expect(executor.requests).toHaveLength(3)
    expect(executor.requests[2]!.maze).toBe(next)
    expect(executor.requests[2]!.budgetMs).toBe(FIRST_VERIFY_BUDGET_MS)
  })

  it('reruns the same Maze at 2 minutes on the explicit retry, then fails final', async () => {
    const executor = new ScriptedExecutor()
    const runner = new VerificationRunner(executor)
    const maze = createHandmadeMaze()
    runner.start(maze, 'custom-4', 'warm-up')
    await executor.settle({ end: 'budget-exceeded' })

    runner.retry()

    // The retry is the same Maze and context, at the retry budget.
    expect(runner.state).toEqual({ phase: 'verifying', rung: 2 })
    expect(executor.requests).toHaveLength(2)
    expect(executor.requests[1]!.maze).toBe(maze)
    expect(executor.requests[1]!.key).toBe('custom-4')
    expect(executor.requests[1]!.budgetMs).toBe(RETRY_VERIFY_BUDGET_MS)
    expect(RETRY_VERIFY_BUDGET_MS).toBe(120_000)

    // A second budget failure is final (story 41): no further rung.
    await executor.settle({ end: 'budget-exceeded' })
    expect(runner.state).toEqual({ phase: 'too-complex' })
  })

  it('offers the explicit retry after the first budget failure', async () => {
    const executor = new ScriptedExecutor()
    const runner = new VerificationRunner(executor)
    runner.start(createHandmadeMaze(), 'custom-3', 'warm-up')

    await executor.settle({ end: 'budget-exceeded' })

    // Rung 1 spent: the retry offer (story 40), not a verdict.
    expect(runner.state).toEqual({ phase: 'awaiting-retry' })
  })

  it('runs the first rung at 30 s and keeps the verified Route and Pars', async () => {
    const executor = new ScriptedExecutor()
    const runner = new VerificationRunner(executor)
    const maze = createHandmadeMaze()
    const expected = verifiedOutcome(maze, 'custom-1', 'warm-up')

    runner.start(maze, 'custom-1', 'warm-up')

    // The run is in flight at the first rung with the ladder's first
    // budget, and the runner handed over the maze untouched.
    expect(runner.state).toEqual({ phase: 'verifying', rung: 1 })
    expect(executor.requests).toHaveLength(1)
    expect(executor.requests[0]!.maze).toBe(maze)
    expect(executor.requests[0]!.key).toBe('custom-1')
    expect(executor.requests[0]!.tier).toBe('warm-up')
    expect(executor.requests[0]!.budgetMs).toBe(FIRST_VERIFY_BUDGET_MS)
    expect(FIRST_VERIFY_BUDGET_MS).toBe(30_000)

    await executor.settle(expected)

    // The outcome keeps the verification whole — Route and Pars are the
    // solver's own, ready for the save gate to persist.
    const verified = expectVerified(runner.state)
    expect(JSON.stringify(verified.route)).toBe(JSON.stringify(expected.verified.route))
    expect(JSON.stringify(verified.pars)).toBe(JSON.stringify(expected.verified.pars))
    expect(verified.key).toBe('custom-1')
  })
})
