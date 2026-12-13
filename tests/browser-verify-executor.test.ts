import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, type MazeModel } from '../src/content/maze'
import type { SolveAttempt } from '../src/content/solver'
import type { Tier } from '../src/content/tiers'
import { verifyMazeBounded, type VerifiedMaze } from '../src/content/verify'
import type { VerifyExecutor, VerifyRequest } from '../src/session/verify-runner'
import { createBrowserVerifyExecutor, type VerifyWorkerLike } from '../src/presentation/browser-verify-executor'

/**
 * Node's main thread has no `ErrorEvent` global before v21 — CI runs
 * Node 22, local development runs newer. The executor's error path
 * never reads a field off the event (it rejects the outcome the moment
 * `onerror` fires), so when the global is missing this bare type
 * carrier stands in honestly; when it exists, the real one is used.
 */
const ErrorEventCtor: typeof ErrorEvent =
  globalThis.ErrorEvent ??
  (class MinimalErrorEvent {
    constructor(readonly type: string) {}
  } as unknown as typeof ErrorEvent)

/**
 * The production verify executor (ticket #46): a thin wrapper that runs
 * each verification in its own Worker — verifyMazeBounded off the main
 * thread — so the pinned "Verifying… is cancelable and the UI stays
 * responsive" requirement holds in the real app (spec #41). The tests
 * drive it against a scripted Worker double: the message routing, the
 * stripping of everything that cannot cross the pipe, terminate-on-
 * cancel, and the error reading. The real Worker construction is one
 * line of composition, exercised in the browser.
 */

/** The verified outcome for a Maze, produced by the unbounded verifier. */
const verifiedOutcome = (maze: MazeModel, key: string, tier: Tier): { readonly end: 'verified'; readonly verified: VerifiedMaze } => {
  const outcome = verifyMazeBounded(maze, key, tier)
  if (outcome.end !== 'verified') throw new Error(`fixture maze did not verify: ${outcome.end}`)
  return outcome
}

/** A Worker double: records posts, hands the test the receive/fail controls. */
class FakeWorker implements VerifyWorkerLike {
  readonly posted: unknown[] = []
  terminated = false
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null

  postMessage(message: unknown): void {
    this.posted.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  /** The worker posts a response back. */
  receive(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent)
  }

  /** The worker errors out (a crash mid-solve). */
  fail(): void {
    this.onerror?.(new ErrorEventCtor('error'))
  }
}

describe('the browser verify executor', () => {
  const executorWithFake = () => {
    const workers: FakeWorker[] = []
    const executor = createBrowserVerifyExecutor(() => {
      const worker = new FakeWorker()
      workers.push(worker)
      return worker
    })
    return { executor, workers }
  }

  const request = (onProgress?: (attempt: SolveAttempt) => void): VerifyRequest => ({
    maze: createHandmadeMaze(),
    key: 'abcd1234',
    tier: 'warm-up',
    budgetMs: 30_000,
    onProgress,
  })

  it('spawns a worker per run and posts the request stripped to what can cross the pipe', () => {
    const { executor, workers } = executorWithFake()
    const onProgress = (): void => undefined

    executor.run({ ...request(onProgress), clock: (): number => 0, onProgress })

    expect(workers).toHaveLength(1)
    expect(workers[0]!.posted).toHaveLength(1)
    const posted = workers[0]!.posted[0] as Record<string, unknown>
    expect(posted.key).toBe('abcd1234')
    expect(posted.tier).toBe('warm-up')
    expect(posted.budgetMs).toBe(30_000)
    // The functions — the progress callback and any injected clock —
    // cannot (and must not) cross: the worker reads its own clock.
    expect('onProgress' in posted).toBe(false)
    expect('clock' in posted).toBe(false)
    // Exactly what a structured clone would accept.
    expect(() => structuredClone(posted)).not.toThrow()
  })

  it('routes progress posts to the run\u2019s onProgress and the outcome post to the promise', async () => {
    const { executor, workers } = executorWithFake()
    const seen: SolveAttempt[] = []
    const handle = executor.run(request((attempt) => seen.push(attempt)))
    const worker = workers[0]!

    const failed = { plan: {}, postRotation: 0, rotation: null, failure: 'transfer' } as unknown as SolveAttempt
    worker.receive({ kind: 'progress', attempt: failed })
    expect(seen).toEqual([failed])

    const outcome = verifiedOutcome(createHandmadeMaze(), 'abcd1234', 'warm-up')
    worker.receive({ kind: 'outcome', outcome })
    await expect(handle.outcome).resolves.toBe(outcome)
    // The run is over: its worker is reclaimed.
    expect(worker.terminated).toBe(true)
  })

  it('terminate-on-cancel: abandon stops the worker at once (the run\u2019s promise may sleep)', async () => {
    const { executor, workers } = executorWithFake()
    const handle = executor.run(request())
    const worker = workers[0]!

    handle.abandon()
    expect(worker.terminated).toBe(true)
    // The promise never settles; the runner has already detached from it.
    let settled = false
    void handle.outcome.then(() => {
      settled = true
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(settled).toBe(false)
  })

  it('a worker that errors rejects the outcome: the runner reads it as cancelled', async () => {
    const { executor, workers } = executorWithFake()
    const handle = executor.run(request())
    workers[0]!.fail()
    await expect(handle.outcome).rejects.toThrow(/worker/)
  })
})

/** Type-level honesty: the executor is the session seam's executor. */
const _executorCheck: VerifyExecutor = createBrowserVerifyExecutor()
void _executorCheck
