import type { SolveAttempt } from '../content/solver'
import type { VerificationOutcome } from '../content/verify'
import type { VerifyExecutor, VerifyHandle, VerifyRequest } from '../session/verify-runner'
import type { VerifyWorkerRequest, VerifyWorkerResponse } from './verify-worker-handler'

/**
 * The production verify executor (ticket #46, completing T3's deferred
 * composition): each verification run gets its own Web Worker running
 * the content layer's bounded verifier — the solve is CPU-bound and
 * synchronous, so off the main thread is the honest way to keep the UI
 * responsive while "Verifying…" runs (the pinned requirement, spec #41:
 * cancelable and responsive). Cancel is terminate: the worker dies
 * mid-solve, the runner has already detached from the outcome, and the
 * main thread never waits on anything.
 *
 * One worker per run. Verifications are rare (the save and the first
 * open, ADR 0022), so the spawn cost is noise next to the solve, and
 * termination needs no protocol — killing the worker reclaims
 * everything. The session layer stays DOM-free: this file is the
 * presentation side's browser capability, the same shape as the
 * progress and theme adapters, wired in `game.ts` into the app's flows.
 *
 * The worker never sees a clock: the request crosses `postMessage`
 * stripped to plain data, and the budget reads the worker's own
 * `performance.now` — the correct timebase for a run that lives there.
 */

/** The slice of Worker the executor uses (injected in tests). */
export interface VerifyWorkerLike {
  postMessage(message: unknown): void
  terminate(): void
  onmessage: ((event: { data: unknown }) => void) | null
  onerror: ((event: unknown) => void) | null
}

/** Spawns the worker entry; injected in tests, real in the browser. */
export type VerifyWorkerFactory = () => VerifyWorkerLike

const spawnVerifyWorker = (): VerifyWorkerLike =>
  new Worker(new URL('./verify-worker.ts', import.meta.url), { type: 'module' })

/** The request, stripped to what can cross the pipe (the runner's functions stay here). */
const crossable = (request: VerifyRequest): VerifyWorkerRequest => ({
  maze: request.maze,
  key: request.key,
  tier: request.tier,
  budgetMs: request.budgetMs,
})

/**
 * The browser composition's executor: verify in a Worker, progress and
 * outcome posted back, terminate on abandon or error. The worker's
 * error path rejects the outcome — the runner's honest reading of a
 * run that died without a verdict is the cancel's.
 */
export function createBrowserVerifyExecutor(spawn: VerifyWorkerFactory = spawnVerifyWorker): VerifyExecutor {
  return {
    run(request: VerifyRequest): VerifyHandle {
      const worker = spawn()
      const outcome = new Promise<VerificationOutcome>((resolve, reject) => {
        worker.onmessage = (event: { data: unknown }) => {
          const response = event.data as VerifyWorkerResponse
          if (response.kind === 'progress') {
            request.onProgress?.(response.attempt as SolveAttempt)
            return
          }
          worker.terminate()
          resolve(response.outcome)
        }
        worker.onerror = () => {
          worker.terminate()
          reject(new Error('the verification worker errored or died'))
        }
        worker.postMessage(crossable(request))
      })
      return {
        outcome,
        abandon: () => {
          worker.terminate()
        },
      }
    },
  }
}
