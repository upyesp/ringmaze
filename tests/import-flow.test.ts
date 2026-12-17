import { describe, expect, it } from 'vitest'
import { loadMazeFile, loadTierMazeFile, MazeFileError, serializeMazeFile } from '../src/content/maze-file'
import { MAZE_TEXTS } from '../src/content/maze-texts'
import type { SolveAttempt } from '../src/content/solver'
import type { Tier } from '../src/content/tiers'
import { verifyMazeBounded, type VerificationOutcome, type VerifiedMaze } from '../src/content/verify'
import { InMemoryProgressAdapter, ProgressStore } from '../src/session/progress'
import { inlineVerifyExecutor, type VerifyExecutor, type VerifyHandle, type VerifyRequest } from '../src/session/verify-runner'
import { ImportFlow } from '../src/session/import-flow'

/**
 * The import flow (ADR 0022 sharing; spec stories 38–43; ticket #46):
 * pasted text is parsed (garbage and hostile pastes fail safely — at
 * parse or at budget, never hanging), a duplicate id produces the
 * Replace / Keep-both decision data, the file is stored *unverified*
 * the moment it parses, and the first-open verification then gates
 * play: verified → Route and Pars saved; no-route refused with the
 * stuck hint; budget ladder → the once-only retry → "too complex for
 * this device", final. Cancel leaves the stored maze unverified, not
 * broken. No presentation here — the session seam, as in the save
 * gate's suite.
 */

/** Let the runner's already-settled promise chains run their microtasks. */
const flushTasks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** A scripted executor: records requests, hands the test the settle and progress controls. */
class ScriptedExecutor implements VerifyExecutor {
  readonly requests: VerifyRequest[] = []
  readonly handles: { abandoned(): boolean }[] = []
  #settlers: { resolve(value: VerificationOutcome): void }[] = []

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

  /** The oldest unsettled run's end. */
  settle(outcome: VerificationOutcome): Promise<void> {
    const settle = this.#settlers.shift()
    if (settle === undefined) throw new Error('no unsettled run')
    return flushTasks().then(() => settle.resolve(outcome))
  }
}

/** The verified outcome for a Maze, produced by the unbounded verifier — memoized: real verifications cost ~1s each. */
const verifiedCache = new Map<string, { readonly end: 'verified'; readonly verified: VerifiedMaze }>()
const verifiedOutcome = (text: string, key: string, tier: Tier): { readonly end: 'verified'; readonly verified: VerifiedMaze } => {
  const cached = verifiedCache.get(text)
  if (cached !== undefined) return cached
  const outcome = verifyMazeBounded(loadMazeFile(text).maze, key, tier)
  if (outcome.end !== 'verified') throw new Error(`fixture file did not verify: ${outcome.end}`)
  verifiedCache.set(text, outcome)
  return outcome
}

/** A played Maze's file text, straight from the checked-in set. */
const playedText = (tier: Tier, number: number): string => {
  const text = MAZE_TEXTS[`./mazes/${tier}/${String(number).padStart(2, '0')}.maze`]
  expect(text, `${tier} ${number} ships as a file`).toBeDefined()
  return text!
}

/** A Custom Maze file as a friend would have shared it: a re-headed played Maze. */
const sharedText = (id: string, name: string): string => {
  const file = loadTierMazeFile(playedText('warm-up', 1))
  return serializeMazeFile({ ...file, meta: { ...file.meta, customId: id, name } })
}

/** The same, minus its name line (a file that parses but carries no Maze name). */
const sharedNamelessText = (id: string): string => {
  const file = loadTierMazeFile(playedText('warm-up', 1))
  return serializeMazeFile({ ...file, meta: { ...file.meta, customId: id } })
}

/** The failed-candidate diagnostics a trace emits (the shape is the solver's). */
const failedAttempt = (stage: string): SolveAttempt =>
  ({
    plan: {},
    postRotation: 0,
    rotation: null,
    failure: stage,
  }) as unknown as SolveAttempt

describe('the import flow (ticket #46)', () => {
  const flowWithScript = () => {
    const progress = new ProgressStore(new InMemoryProgressAdapter())
    const executor = new ScriptedExecutor()
    const flow = new ImportFlow(progress, executor)
    return { progress, executor, flow }
  }

  it('garbage fails safely at parse: an error state carrying the file\u2019s own message, the store untouched (story 42)', () => {
    const { progress, flow } = flowWithScript()
    flow.present('this is not a maze file at all\njust hostile paste')

    expect(flow.state.phase).toBe('parse-error')
    if (flow.state.phase !== 'parse-error') throw new Error('unreachable')
    expect(flow.state.error).toBeInstanceOf(MazeFileError)
    expect(flow.state.error.message).toMatch(/Line \d+/)
    expect(progress.customIds()).toEqual([])
  })

  it('a played Maze\u2019s file parses but is refused: it is not player-authored', () => {
    const { progress, flow } = flowWithScript()
    flow.present(playedText('warm-up', 1))

    expect(flow.state.phase).toBe('refused-not-custom')
    expect(progress.customIds()).toEqual([])
  })

  it('a fresh import is stored unverified at once, then verified through the ladder (story 39)', async () => {
    const { progress, executor, flow } = flowWithScript()
    const text = sharedText('abcd1234', 'From A Friend')
    flow.present(text)

    // Stored the moment it parsed — before any verdict — so a crash or
    // a cancel mid-verification cannot lose the received file (story 36).
    expect(flow.state.phase).toBe('verifying')
    if (flow.state.phase !== 'verifying') throw new Error('unreachable')
    expect(flow.state.rung).toBe(1)
    expect(flow.state.customId).toBe('abcd1234')
    expect(flow.state.name).toBe('From A Friend')
    expect(progress.customIds()).toEqual(['abcd1234'])
    expect(progress.customMaze('abcd1234')!.route).toBeNull()

    const verified = verifiedOutcome(text, 'abcd1234', 'warm-up')
    await executor.settle(verified)

    // The first-open verification saves Route and Pars: playable now.
    expect(flow.state.phase).toBe('verified')
    const entry = progress.customMaze('abcd1234')!
    expect(JSON.stringify(entry.route)).toBe(JSON.stringify(verified.verified.route))
    expect(entry.pars).toEqual(verified.verified.pars)
    expect(entry.fileText).toBe(text)
  })

  it('a duplicate id produces the Replace / Keep-both decision data, storing nothing yet (story 43)', () => {
    const { progress, flow } = flowWithScript()
    progress.saveCustomMaze('abcd1234', {
      fileText: sharedText('abcd1234', 'Mine'),
      route: { steps: [{ ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3, role: 'align' }], rotation: 0.3 },
      pars: { rotationPar: 4.6, solveTimeParMs: 4900 },
    })
    flow.present(sharedText('abcd1234', 'Theirs'))

    expect(flow.state.phase).toBe('decision')
    if (flow.state.phase !== 'decision') throw new Error('unreachable')
    expect(flow.state.customId).toBe('abcd1234')
    expect(flow.state.duplicateOf).toBe('abcd1234')
    expect(flow.state.storedName).toBe('Mine')
    expect(flow.state.incomingName).toBe('Theirs')
    // Nothing changed yet: one verified custom, untouched.
    expect(progress.customIds()).toEqual(['abcd1234'])
    expect(progress.customMaze('abcd1234')!.route).not.toBeNull()
  })

  it('keep-both clones the arrival to a fresh id and name, stores it unverified, and verifies it', async () => {
    const { progress, executor, flow } = flowWithScript()
    progress.saveCustomMaze('abcd1234', {
      fileText: sharedText('abcd1234', 'Mine'),
      route: { steps: [{ ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3, role: 'align' }], rotation: 0.3 },
      pars: { rotationPar: 4.6, solveTimeParMs: 4900 },
    })
    const arrival = sharedText('abcd1234', 'Theirs')
    flow.present(arrival)
    flow.accept('keep-both')

    // A new identity, minted on this device; the arrival's own name.
    expect(flow.state.phase).toBe('verifying')
    if (flow.state.phase !== 'verifying') throw new Error('unreachable')
    const newId = flow.state.customId
    expect(newId).not.toBe('abcd1234')
    expect(flow.state.name).toBe('Theirs')
    expect(progress.customIds()).toEqual(['abcd1234', newId])
    const cloned = progress.customMaze(newId)!
    expect(cloned.route).toBeNull()
    expect(loadMazeFile(cloned.fileText).meta.name).toBe('Theirs')
    expect(loadMazeFile(cloned.fileText).meta.customId).toBe(newId)
    // The original is untouched.
    expect(loadMazeFile(progress.customMaze('abcd1234')!.fileText).meta.name).toBe('Mine')

    await executor.settle(verifiedOutcome(cloned.fileText, newId, 'warm-up'))
    expect(flow.state.phase).toBe('verified')
    expect(progress.customMaze(newId)!.route).not.toBeNull()
  })

  it('replace re-stores the arrival over the id: unverified again, results keyed by the id stay', async () => {
    const { progress, executor, flow } = flowWithScript()
    progress.saveCustomMaze('abcd1234', {
      fileText: sharedText('abcd1234', 'Mine'),
      route: { steps: [{ ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3, role: 'align' }], rotation: 0.3 },
      pars: { rotationPar: 4.6, solveTimeParMs: 4900 },
    })
    progress.recordSolve('abcd1234', 2, 5000)

    flow.present(sharedText('abcd1234', 'Theirs'))
    flow.accept('replace')

    expect(flow.state.phase).toBe('verifying')
    expect(progress.customIds()).toEqual(['abcd1234'])
    const entry = progress.customMaze('abcd1234')!
    expect(entry.route).toBeNull()
    expect(loadMazeFile(entry.fileText).meta.name).toBe('Theirs')
    expect(progress.bestStars('abcd1234')).toBe(2)

    await executor.settle({ end: 'no-route' })
    expect(flow.state.phase).toBe('refused-no-route')
    expect(progress.customMaze('abcd1234')!.route).toBeNull()
  })

  it('a nameless arrival is stored under the next default name (every stored Custom carries its name)', () => {
    const { progress, flow } = flowWithScript()
    flow.present(sharedNamelessText('abcd1234'))

    expect(flow.state.phase).toBe('verifying')
    if (flow.state.phase !== 'verifying') throw new Error('unreachable')
    expect(flow.state.name).toBe('Custom 1')
    expect(progress.customNames()).toEqual(['Custom 1'])
  })

  it('cancel mid-verification keeps the stored maze unverified, not broken (acceptance)', async () => {
    const { progress, executor, flow } = flowWithScript()
    flow.present(sharedText('abcd1234', 'From A Friend'))
    executor.emit(failedAttempt('drop'))

    flow.cancel()
    expect(flow.state.phase).toBe('cancelled')
    if (flow.state.phase !== 'cancelled') throw new Error('unreachable')
    expect(flow.state.kept).toEqual({ customId: 'abcd1234', name: 'From A Friend' })
    expect(executor.abandoned).toBe(true)

    // The entry is whole: stored, named, unverified — a cancelled
    // verification is not a lost import. (Persistence across a reload
    // is the store suite's ground; here the memory rule is what counts.)
    const entry = progress.customMaze('abcd1234')!
    expect(entry.route).toBeNull()
    expect(loadMazeFile(entry.fileText).meta.name).toBe('From A Friend')
    expect(progress.customIds()).toEqual(['abcd1234'])

    // The abandoned run's late verdict changes nothing.
    await executor.settle(verifiedOutcome(sharedText('abcd1234', 'From A Friend'), 'abcd1234', 'warm-up'))
    expect(flow.state.phase).toBe('cancelled')
  })

  it('cancel at the duplicate decision stores nothing', () => {
    const { progress, flow } = flowWithScript()
    progress.saveCustomMaze('abcd1234', {
      fileText: sharedText('abcd1234', 'Mine'),
      route: { steps: [{ ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3, role: 'align' }], rotation: 0.3 },
      pars: { rotationPar: 4.6, solveTimeParMs: 4900 },
    })
    flow.present(sharedText('abcd1234', 'Theirs'))
    flow.cancel()

    expect(flow.state.phase).toBe('cancelled')
    if (flow.state.phase !== 'cancelled') throw new Error('unreachable')
    expect(flow.state.kept).toBeNull()
    expect(progress.customMaze('abcd1234')!.route).not.toBeNull()
  })

  it('a no-route verdict refuses the import with the stuck hint; the entry stays stored unverified', async () => {
    const { progress, executor, flow } = flowWithScript()
    flow.present(sharedText('abcd1234', 'From A Friend'))
    executor.emit(failedAttempt('drop'))
    executor.emit(failedAttempt('transfer'))
    await executor.settle({ end: 'no-route' })

    expect(flow.state.phase).toBe('refused-no-route')
    if (flow.state.phase !== 'refused-no-route') throw new Error('unreachable')
    expect(flow.state.stuck?.failure).toBe('transfer')
    // The received maze is kept — deleting it is the friend's explicit act.
    expect(progress.customIds()).toEqual(['abcd1234'])
    expect(progress.customMaze('abcd1234')!.route).toBeNull()
  })

  it('the budget ladder: the first failure offers the retry; the retry saves Route and Pars (story 40)', async () => {
    const { progress, executor, flow } = flowWithScript()
    const text = sharedText('abcd1234', 'From A Friend')
    flow.present(text)
    await executor.settle({ end: 'budget-exceeded' })

    expect(flow.state.phase).toBe('awaiting-retry')
    expect(progress.customMaze('abcd1234')!.route).toBeNull()

    flow.retry()
    expect(flow.state).toMatchObject({ phase: 'verifying', rung: 2 })
    expect(executor.requests[1]!.budgetMs).toBe(120_000)
    expect(executor.requests[1]!.key).toBe('abcd1234')

    await executor.settle(verifiedOutcome(text, 'abcd1234', 'warm-up'))
    expect(flow.state.phase).toBe('verified')
    expect(progress.customMaze('abcd1234')!.route).not.toBeNull()
  })

  it('a second budget failure is final: too complex, the maze stays stored unverified (story 41)', async () => {
    const { progress, executor, flow } = flowWithScript()
    flow.present(sharedText('abcd1234', 'A Hostile Paste'))
    await executor.settle({ end: 'budget-exceeded' })
    flow.retry()
    await executor.settle({ end: 'budget-exceeded' })

    expect(flow.state.phase).toBe('too-complex')
    if (flow.state.phase !== 'too-complex') throw new Error('unreachable')
    expect(flow.state.customId).toBe('abcd1234')
    // The honest dead end: stored, named, never playable.
    expect(progress.customMaze('abcd1234')!.route).toBeNull()
  })

  it('verifyStored re-runs the first-open gate on a stored unverified custom, from rung 1', async () => {
    const { progress, executor, flow } = flowWithScript()
    flow.present(sharedText('abcd1234', 'From A Friend'))
    flow.cancel()
    expect(progress.customMaze('abcd1234')!.route).toBeNull()

    flow.verifyStored('abcd1234')
    expect(flow.state).toMatchObject({ phase: 'verifying', rung: 1 })

    // Two settles, FIFO: the first is the abandoned run's late report
    // (ignored), the second the fresh ladder's verdict.
    await executor.settle(verifiedOutcome(sharedText('abcd1234', 'From A Friend'), 'abcd1234', 'warm-up'))
    await executor.settle(verifiedOutcome(sharedText('abcd1234', 'From A Friend'), 'abcd1234', 'warm-up'))
    expect(flow.state.phase).toBe('verified')
    expect(progress.customMaze('abcd1234')!.route).not.toBeNull()
  })

  it('verifyStored throws on a verified custom and on an unknown id: caller bugs, loudly', () => {
    const { progress, flow } = flowWithScript()
    progress.saveCustomMaze('abcd1234', {
      fileText: sharedText('abcd1234', 'Mine'),
      route: { steps: [{ ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3, role: 'align' }], rotation: 0.3 },
      pars: { rotationPar: 4.6, solveTimeParMs: 4900 },
    })
    expect(() => flow.verifyStored('abcd1234')).toThrow(/verified/)
    expect(() => flow.verifyStored('zzzzzz9')).toThrow(/stored/)
  })

  it('a re-present while verifying abandons the old run: the newest paste wins', async () => {
    const { progress, executor, flow } = flowWithScript()
    flow.present(sharedText('abcd1234', 'First'))
    flow.present('garbage again')

    // The first import's run was stopped; its stored maze remains, and
    // the dialog now shows the second paste's parse error.
    expect(executor.handles[0]!.abandoned()).toBe(true)
    expect(flow.state.phase).toBe('parse-error')
    expect(progress.customIds()).toEqual(['abcd1234'])

    // The abandoned run's late verdict changes nothing.
    await executor.settle(verifiedOutcome(sharedText('abcd1234', 'First'), 'abcd1234', 'warm-up'))
    expect(flow.state.phase).toBe('parse-error')
  })

  it('announces every state for the dialog to render, in order', async () => {
    const { progress, executor, flow } = flowWithScript()
    progress.saveCustomMaze('abcd1234', {
      fileText: sharedText('abcd1234', 'Mine'),
      route: { steps: [{ ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3, role: 'align' }], rotation: 0.3 },
      pars: { rotationPar: 4.6, solveTimeParMs: 4900 },
    })
    const phases: string[] = []
    flow.onChange = () => phases.push(flow.state.phase)
    flow.present(sharedText('abcd1234', 'Theirs'))
    flow.accept('keep-both')
    await executor.settle({ end: 'budget-exceeded' })
    flow.cancel()

    // The dialog's whole story: the duplicate question, the keep-both
    // verification, the retry offer, the decline.
    expect(phases).toEqual(['decision', 'verifying', 'awaiting-retry', 'cancelled'])
    expect(progress.customIds()).toHaveLength(2)
  })
})

describe('the import flow on the real verifier (no scripted ends)', () => {
  it('a real shared file imports, verifies, and is stored playable', async () => {
    const progress = new ProgressStore(new InMemoryProgressAdapter())
    const flow = new ImportFlow(progress, inlineVerifyExecutor)
    const text = sharedText('abcd1234', 'From A Friend')
    flow.present(text)
    await flushTasks()

    expect(flow.state.phase).toBe('verified')
    const entry = progress.customMaze('abcd1234')!
    expect(entry.route!.steps.length).toBeGreaterThan(0)
    expect(entry.pars!.solveTimeParMs).toBeGreaterThan(0)
  })
})
