import { verifyInWorker, type VerifyWorkerRequest, type VerifyWorkerResponse } from './verify-worker-handler'

/**
 * The verification worker's entry (ticket #46): the Vite-bundled worker
 * script behind {@link ./browser-verify-executor.ts}'s
 * `new Worker(new URL('./verify-worker.ts', import.meta.url))`. One run
 * per worker message; the executor terminates the worker when the run
 * ends or the runner cancels it.
 */

/** This file only ever runs as a dedicated worker: its global scope is the worker's. */
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<VerifyWorkerRequest>) => void) | null
  postMessage(message: VerifyWorkerResponse): void
}

scope.onmessage = (event) => {
  verifyInWorker(event.data, (response) => scope.postMessage(response))
}
