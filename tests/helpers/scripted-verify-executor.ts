import type { SolveAttempt } from '../../src/content/solver'
import type { VerificationOutcome } from '../../src/content/verify'
import type { VerifyExecutor, VerifyHandle, VerifyRequest } from '../../src/session/verify-runner'

/**
 * The scripted VerifyExecutor test double, shared by the suites that
 * drive a real gate, flow or screen over a fake verifier (editor
 * screen and flow, gallery screen). It records every request, holds
 * each run until the test settles it, and records abandonment — so no
 * test ever waits a real solve, and each asserts its own outcomes.
 */

/** Let the runner's already-settled promise chains run their microtasks. */
export const flushTasks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

export class ScriptedExecutor implements VerifyExecutor {
  readonly requests: VerifyRequest[] = []
  #settlers: { resolve(value: VerificationOutcome): void }[] = []
  #lastAbandoned = false

  run(request: VerifyRequest): VerifyHandle {
    this.requests.push(request)
    const outcome = new Promise<VerificationOutcome>((resolve) => {
      this.#settlers.push({ resolve })
    })
    return {
      outcome,
      abandon: (): void => {
        this.#lastAbandoned = true
      },
    }
  }

  /** Whether any run was abandoned (what a close mid-verification must cause). */
  get abandoned(): boolean {
    return this.#lastAbandoned
  }

  /** A validated candidate observed by the run (the solver's trace idiom). */
  emit(attempt: SolveAttempt): void {
    this.requests.at(-1)?.onProgress?.(attempt)
  }

  /** The oldest unsettled run's end. */
  settle(outcome: VerificationOutcome): Promise<void> {
    const settle = this.#settlers.shift()
    if (settle === undefined) throw new Error('no unsettled run')
    return flushTasks().then(() => settle.resolve(outcome))
  }
}
