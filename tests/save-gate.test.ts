import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, type MazeModel } from '../src/content/maze'
import { loadMazeFile } from '../src/content/maze-file'
import { MAZE_TEXTS } from '../src/content/maze-texts'
import type { SolveAttempt } from '../src/content/solver'
import type { Tier } from '../src/content/tiers'
import { verifyMazeBounded, type VerificationOutcome, type VerifiedMaze } from '../src/content/verify'
import { InMemoryProgressAdapter, ProgressStore } from '../src/session/progress'
import { inlineVerifyExecutor, type VerifyExecutor, type VerifyHandle, type VerifyRequest } from '../src/session/verify-runner'
import { SaveGate, type SaveGateState } from '../src/session/save-gate'

/**
 * The save gate (ADR 0022's solve-to-save; spec stories 22–26; ticket
 * #46): a draft becomes a stored Custom Maze only through a verified
 * solve. The gate drives the session's verification runner and, on the
 * verified verdict, persists file text, Route and Pars through the
 * store; every other verdict is a refusal with the data the editor's
 * dialog renders. No presentation here — these tests are the session
 * seam (spec #41, Testing Decisions): the real store with an in-memory
 * adapter, the ladder on the real verifier with injected clocks.
 */

/** Let the runner's already-settled promise chains run their microtasks. */
const flushTasks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** A scripted executor: records requests, hands the test the settle and progress controls. */
class ScriptedExecutor implements VerifyExecutor {
  readonly requests: VerifyRequest[] = []
  /** One entry per run, in run order: whether the gate told it to stop. */
  readonly handles: { abandoned(): boolean }[] = []
  #settlers: { resolve(value: VerificationOutcome): void }[] = []

  /** Whether the gate told the current run to stop (worker: terminate). */
  get abandoned(): boolean {
    return this.handles.at(-1)?.abandoned() ?? false
  }

  run(request: VerifyRequest): VerifyHandle {
    this.requests.push(request)
    const handle = { abandoned: false }
    this.handles.push({ abandoned: () => handle.abandoned })
    const outcome = new Promise<VerificationOutcome>((resolve) => {
      this.#settlers.push({ resolve })
    })
    return {
      outcome,
      abandon: () => {
        handle.abandoned = true
      },
    }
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

/** The verified outcome for a Maze, produced by the unbounded verifier — memoized per key: real Maze verifications cost ~1s each, and several tests share one. */
const verifiedOutcomeCache = new Map<string, { readonly end: 'verified'; readonly verified: VerifiedMaze }>()
const verifiedOutcome = (maze: MazeModel, key: string, tier: Tier): { readonly end: 'verified'; readonly verified: VerifiedMaze } => {
  const cachedKey = `${key}:${(maze as { contentVersion?: number }).contentVersion}`
  const cached = verifiedOutcomeCache.get(cachedKey)
  if (cached !== undefined) return cached
  const outcome = verifyMazeBounded(maze, key, tier)
  if (outcome.end !== 'verified') throw new Error(`fixture maze did not verify: ${outcome.end}`)
  verifiedOutcomeCache.set(cachedKey, outcome)
  return outcome
}

/** A played Maze's file text, straight from the checked-in set. */
const playedText = (tier: Tier, number: number): string => {
  const text = MAZE_TEXTS[`./mazes/${tier}/${String(number).padStart(2, '0')}.maze`]
  expect(text, `${tier} ${number} ships as a file`).toBeDefined()
  return text!
}

/** Assert the state is saved and hand back its id. */
const expectSaved = (state: SaveGateState): string => {
  expect(state.phase).toBe('saved')
  if (state.phase !== 'saved') throw new Error(`expected saved, got ${state.phase}`)
  return state.customId
}

/** A fresh store and the draft the editor would hand the gate, with a scripted executor. */
const gateWithScript = () => {
  const progress = new ProgressStore(new InMemoryProgressAdapter())
  const draft = progress.createCustomDraft(playedText('warm-up', 1))
  const executor = new ScriptedExecutor()
  const gate = new SaveGate(progress, executor)
  return { progress, draft, executor, gate }
}

describe('the save gate (solve-to-save; ticket #46)', () => {
  it('runs a draft through the ladder: verifying at the first rung with the file\u2019s Maze and identity', () => {
    const { progress, draft, executor, gate } = gateWithScript()
    gate.save(draft)

    // The run is in flight at the first rung: the request carries the
    // draft's parsed Maze, its custom id and Tier, and the ladder's
    // first budget.
    expect(gate.state.phase).toBe('verifying')
    expect(executor.requests).toHaveLength(1)
    const request = executor.requests[0]!
    expect(request.key).toBe(draft.customId)
    expect(request.tier).toBe('warm-up')
    expect(request.budgetMs).toBe(30_000)
    // Nothing is stored before a verdict: the draft is NOT saved yet
    // (the whole point of the gate).
    expect(progress.customIds()).toEqual([])
    expect(gate.state.phase === 'verifying' && gate.state.name).toBe(draft.name)
  })

  it('a verified run saves the draft: file text, Route and Pars stored under the id (story 26)', async () => {
    const { progress, draft, executor, gate } = gateWithScript()
    gate.save(draft)
    const maze = executor.requests[0]!.maze
    const expected = verifiedOutcome(maze, draft.customId, 'warm-up')

    await executor.settle(expected)

    // The gate persisted exactly what the verification produced — and
    // nothing until it did.
    expectSaved(gate.state)
    expect(gate.state.phase === 'saved' && gate.state.name).toBe(draft.name)
    expect(progress.customIds()).toEqual([draft.customId])
    const entry = progress.customMaze(draft.customId)!
    expect(entry.fileText).toBe(draft.fileText)
    expect(JSON.stringify(entry.route)).toBe(JSON.stringify(expected.verified.route))
    expect(entry.pars).toEqual(expected.verified.pars)
  })

  it('a no-route verdict refuses the save with the stuck hint, and stores nothing (story 24)', async () => {
    const { progress, draft, executor, gate } = gateWithScript()
    gate.save(draft)

    // The solver's diagnostics ride along: the last candidate that
    // failed, and where — the data the editor's refusal dialog points
    // at, lossless for the presentation to phrase.
    executor.emit(failedAttempt('drop'))
    executor.emit(failedAttempt('transfer'))
    await executor.settle({ end: 'no-route' })

    expect(gate.state.phase).toBe('refused')
    if (gate.state.phase !== 'refused') throw new Error('unreachable')
    expect(gate.state.stuck?.failure).toBe('transfer')
    expect(gate.state.customId).toBe(draft.customId)
    expect(progress.customIds()).toEqual([])
  })

  it('a first budget failure offers the retry; the retry verifies and saves at the bigger budget', async () => {
    const { progress, draft, executor, gate } = gateWithScript()
    gate.save(draft)
    const maze = executor.requests[0]!.maze

    await executor.settle({ end: 'budget-exceeded' })
    expect(gate.state.phase).toBe('awaiting-retry')
    expect(progress.customIds()).toEqual([])

    gate.retry()
    expect(gate.state).toMatchObject({ phase: 'verifying', rung: 2 })
    expect(executor.requests[1]!.budgetMs).toBe(120_000)
    expect(executor.requests[1]!.maze).toBe(maze)
    expect(executor.requests[1]!.key).toBe(draft.customId)

    await executor.settle(verifiedOutcome(maze, draft.customId, 'warm-up'))
    expectSaved(gate.state)
    expect(progress.customIds()).toEqual([draft.customId])
  })

  it('a second budget failure is final: too complex, and still nothing stored (story 41)', async () => {
    const { progress, draft, executor, gate } = gateWithScript()
    gate.save(draft)
    await executor.settle({ end: 'budget-exceeded' })
    gate.retry()
    await executor.settle({ end: 'budget-exceeded' })

    expect(gate.state.phase).toBe('too-complex')
    expect(progress.customIds()).toEqual([])
  })

  it('cancel mid-verification saves nothing and tells the executor to stop now (story 23)', async () => {
    const { progress, draft, executor, gate } = gateWithScript()
    gate.save(draft)
    executor.emit(failedAttempt('drop'))

    gate.cancel()
    expect(gate.state.phase).toBe('cancelled')
    expect(executor.abandoned).toBe(true)
    expect(progress.customIds()).toEqual([])

    // The abandoned run's late verdict changes nothing.
    await executor.settle(verifiedOutcome(createHandmadeMaze(), draft.customId, 'warm-up'))
    expect(gate.state.phase).toBe('cancelled')
  })

  it('after a refusal the draft is still the editor\u2019s: a fresh save starts a new ladder at rung 1', async () => {
    const { progress, executor, gate } = gateWithScript()
    const refused = progress.createCustomDraft(playedText('warm-up', 1))
    gate.save(refused)
    await executor.settle({ end: 'no-route' })
    expect(gate.state.phase).toBe('refused')

    // The author fixes the Maze in the editor and saves again: the new
    // draft is a new verification context, back at the first rung.
    const fixed = progress.createCustomDraft(playedText('warm-up', 2))
    gate.save(fixed)
    expect(gate.state).toMatchObject({ phase: 'verifying', rung: 1 })
    expect(executor.requests[1]!.budgetMs).toBe(30_000)
    expect(executor.requests[1]!.key).toBe(fixed.customId)

    await executor.settle(verifiedOutcome(executor.requests[1]!.maze, fixed.customId, 'warm-up'))
    expectSaved(gate.state)
    expect(progress.customIds()).toEqual([fixed.customId])
    expect(loadMazeFile(progress.customMaze(fixed.customId)!.fileText).meta.name).toBe(fixed.name)
  })

  it('a stray retry (no ladder in flight) throws: a UI bug, not a state to paper over', () => {
    const { gate } = gateWithScript()
    expect(() => gate.retry()).toThrow()
  })

  it('cancel with nothing in flight does nothing: idle stays idle, terminals stand', () => {
    const { gate } = gateWithScript()
    gate.cancel()
    expect(gate.state.phase).toBe('idle')
  })

  describe('reset (the editor contexts, ticket #50)', () => {
    it('returns the gate to idle and abandons a run in flight', () => {
      const { progress, executor, gate } = gateWithScript()
      gate.save(progress.createCustomDraft(playedText('warm-up', 1)))
      expect(gate.state.phase).toBe('verifying')

      gate.reset()
      expect(gate.state.phase).toBe('idle')
      expect(executor.abandoned).toBe(true)
      // The abandoned run's late verdict changes nothing: still idle.
      return executor.settle(verifiedOutcome(createHandmadeMaze(), 'reset0', 'warm-up')).then(() => {
        expect(gate.state.phase).toBe('idle')
      })
    })

    it('clears a settled state too, so no stale dialog leaks into a fresh editor context', async () => {
      const { progress, executor, gate } = gateWithScript()
      const draft = progress.createCustomDraft(playedText('warm-up', 1))
      gate.save(draft)
      await executor.settle(verifiedOutcome(executor.requests[0]!.maze, draft.customId, 'warm-up'))
      expectSaved(gate.state)

      gate.reset()
      expect(gate.state.phase).toBe('idle')
      // Reset clears the gate's CONTEXT, never the store: the saved
      // Maze stays stored.
      expect(progress.customIds()).toEqual([draft.customId])
    })
  })
})

describe('the save gate on the real verifier (no scripted ends)', () => {
  it('a real draft verifies end to end and is stored with its Route and Pars', async () => {
    // The inline executor runs the unbounded real solver in a microtask;
    // one real verification (~1s) buys the whole save path: parse →
    // verify → persist → saved, on the content the editor ships.
    const progress = new ProgressStore(new InMemoryProgressAdapter())
    const draft = progress.createCustomDraft(playedText('warm-up', 1))
    const gate = new SaveGate(progress, inlineVerifyExecutor)
    gate.save(draft)
    expect(gate.state.phase).toBe('verifying')
    await flushTasks()

    expectSaved(gate.state)
    const entry = progress.customMaze(draft.customId)!
    expect(entry.route!.steps.length).toBeGreaterThan(0)
    expect(entry.pars!.rotationPar).toBeGreaterThan(0)
    // The stored file is the draft's, byte for byte.
    expect(entry.fileText).toBe(draft.fileText)
  })
})

/** Collect every phase the gate announced, for the presentation-sync assertion. */
function phasesOf(gate: SaveGate): SaveGateState['phase'][] {
  const phases: SaveGateState['phase'][] = []
  gate.onChange = () => phases.push(gate.state.phase)
  return phases
}

describe('the save gate announces its states', () => {
  it('every transition is emitted, in order, for the editor dialog to render', async () => {
    const { progress, draft, executor, gate } = gateWithScript()
    const phases = phasesOf(gate)
    gate.save(draft)
    await executor.settle({ end: 'budget-exceeded' })
    gate.retry()
    await executor.settle(verifiedOutcome(executor.requests[1]!.maze, draft.customId, 'warm-up'))
    gate.cancel()
    // Cancel after the terminal saved state does nothing.
    expect(phases).toEqual(['verifying', 'awaiting-retry', 'verifying', 'saved'])
    expect(gate.state.phase).toBe('saved')
    expect(progress.customIds()).toEqual([draft.customId])
  })
})
