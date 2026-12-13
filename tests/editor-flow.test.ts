import { describe, expect, it } from 'vitest'
import { mazeFileFor, playedMazes } from '../src/content/played-mazes'
import { degreeToRadians, loadMazeFile, radiansToDegrees, serializeMazeFile } from '../src/content/maze-file'
import type { SolveAttempt } from '../src/content/solver'
import { verifyMazeBounded, type VerificationOutcome } from '../src/content/verify'
import { EditorFlow } from '../src/session/editor-flow'
import { mazeStorageKey, InMemoryProgressAdapter, ProgressStore } from '../src/session/progress'
import { SaveGate } from '../src/session/save-gate'
import type { TemplateOption } from '../src/session/gallery'
import type { VerifyExecutor, VerifyHandle, VerifyRequest } from '../src/session/verify-runner'
import { cloneCustomText } from '../src/session/custom-mazes'

/**
 * The editor flow (ADR 0022; spec #41 stories 1–5, 18–24; ticket #50):
 * the Session layer's authoring lifecycle — the Template picker, the
 * draft (the T8 editor model), and the naming and save steps that hand
 * the draft to the save gate. One flow per app; the presentation
 * renders its states and drives its methods, and decides nothing. No
 * DOM here — this is the session seam: the real store on an in-memory
 * adapter, the real minter of ids and default names, the gate on a
 * scripted executor for the verdicts.
 */

const mazes = playedMazes()

/** Let the runner's already-settled promise chains run their microtasks. */
const flushTasks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** A scripted executor: holds runs until the test settles them, and
 * records abandonment (what a close mid-verification must cause). */
class ScriptedExecutor implements VerifyExecutor {
  readonly requests: VerifyRequest[] = []
  #settlers: { resolve(value: VerificationOutcome): void }[] = []
  #lastAbandoned = false

  run(request: VerifyRequest): VerifyHandle {
    this.requests.push(request)
    const handle = { abandoned: false }
    const outcome = new Promise<VerificationOutcome>((resolve) => {
      this.#settlers.push({ resolve })
    })
    return {
      outcome,
      abandon: () => {
        handle.abandoned = true
        this.#lastAbandoned = true
      },
    }
  }

  get abandoned(): boolean {
    return this.#lastAbandoned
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

/** The failed-candidate diagnostic a no-route trace carries. */
const failedAttempt = (stage: string): SolveAttempt =>
  ({ plan: {}, postRotation: 0, rotation: null, failure: stage }) as unknown as SolveAttempt

/** A verified outcome for the Maze a request is holding, produced by
 * the real unbounded verifier — memoized per key (a real verification
 * costs ~1s, and several tests share one). */
const verifiedMemo = new Map<string, VerificationOutcome>()
const verifiedOutcome = (request: VerifyRequest): VerificationOutcome => {
  const cached = verifiedMemo.get(request.key)
  if (cached !== undefined) return cached
  const outcome = verifyMazeBounded(request.maze, request.key, request.tier)
  verifiedMemo.set(request.key, outcome)
  return outcome
}

/** A stored Custom Maze — "Spiral", cloned from Warm-Up 1, verified. */
const spiralFixture = (progress: ProgressStore): string => {
  const template = serializeMazeFile(mazeFileFor(mazes[0]!.curated))
  const customId = 'abc12345'
  progress.saveCustomMaze(customId, {
    fileText: cloneCustomText(template, customId, 'Spiral'),
    route: mazes[0]!.route,
    pars: mazes[0]!.curated.pars,
  })
  return customId
}

/** A flow with its own gate on a scripted executor, plus the store. */
const flowFixture = (seedSpiral = false): {
  flow: EditorFlow
  progress: ProgressStore
  gate: SaveGate
  executor: ScriptedExecutor
  spiralId: string | null
} => {
  const adapter = new InMemoryProgressAdapter()
  const progress = new ProgressStore(adapter)
  const spiralId = seedSpiral ? spiralFixture(progress) : null
  const executor = new ScriptedExecutor()
  const gate = new SaveGate(progress, executor)
  const resolveTemplate = (option: TemplateOption): string => {
    if (option.kind === 'custom') {
      const entry = progress.customMaze(option.id)
      if (entry === null) throw new Error(`no Custom Maze “${option.id}” is stored`)
      return entry.fileText
    }
    const played = mazes.find((maze) => mazeStorageKey(maze.curated.tier, maze.curated.number) === option.id)
    if (played === undefined) throw new Error(`no played Maze “${option.id}”`)
    return serializeMazeFile(mazeFileFor(played.curated))
  }
  const flow = new EditorFlow({ gate, progress, mazes, resolveTemplate })
  return { flow, progress, gate, executor, spiralId }
}

/** Open the editor on Warm-Up 1 and hand back the editing context. */
const editingWarmUp1 = (): ReturnType<typeof flowFixture> & { customId: string } => {
  const fixture = flowFixture()
  fixture.flow.openPicker()
  fixture.flow.pick('warm-up:1')
  if (fixture.flow.state.phase !== 'editing') throw new Error('pick did not open the editor')
  const customId = fixture.flow.state.draft.file.meta.customId!
  return { ...fixture, customId }
}

/** Placement only: every entry without its provenance line number. */
const placementOf = (content: ReturnType<typeof loadMazeFile>['content']): unknown => ({
  ...content,
  gates: content.gates.map(({ line: _line, ...entry }) => entry),
  paddles: content.paddles.map(({ line: _line, ...entry }) => entry),
  traps: content.traps.map(({ line: _line, ...entry }) => entry),
  coves: content.coves.map(({ line: _line, ...entry }) => entry),
  jumps: content.jumps.map(({ line: _line, ...entry }) => entry),
  ...(content.pocket === undefined ? {} : { pocket: (({ line: _line, ...entry }) => entry)(content.pocket) }),
})

describe('the editor flow at rest', () => {
  it('is closed: no picker, no draft, no file text', () => {
    const { flow } = flowFixture()
    expect(flow.state.phase).toBe('closed')
    expect(flow.currentFileText()).toBeNull()
  })
})

describe('the Template picker', () => {
  it('opens from the gallery’s data: the played set in progression order, then the stored Customs', () => {
    const { flow, spiralId } = flowFixture(true)
    flow.openPicker()
    expect(flow.state.phase).toBe('picking')
    if (flow.state.phase !== 'picking') throw new Error('unreachable')
    const templates = flow.state.templates
    expect(templates).toHaveLength(mazes.length + 1)
    expect(templates[0]).toEqual({ id: 'warm-up:1', kind: 'played', label: 'Warm-Up 1', tier: 'warm-up' })
    const custom = templates.at(-1)!
    expect(custom).toEqual({ id: spiralId, kind: 'custom', label: 'Spiral', tier: 'warm-up' })
  })

  it('never lists a maze the device does not have — a fresh device sees the played set alone', () => {
    const { flow } = flowFixture(false)
    flow.openPicker()
    if (flow.state.phase !== 'picking') throw new Error('unreachable')
    expect(flow.state.templates).toHaveLength(mazes.length)
    expect(flow.state.templates.every((template) => template.kind === 'played')).toBe(true)
  })

  it('closing the picker returns to the Gallery', () => {
    const { flow } = flowFixture()
    flow.openPicker()
    flow.close()
    expect(flow.state.phase).toBe('closed')
  })

  it('picking a played Template opens the draft: its parts, a minted identity, the store’s default name', () => {
    const { flow, progress } = flowFixture()
    flow.openPicker()
    flow.pick('warm-up:1')
    expect(flow.state.phase).toBe('editing')
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const { draft } = flow.state
    // The parts are the Template's, exactly where they were (story 4)
    // — placement only: line numbers are file provenance, and the clone
    // gains two header lines (`custom`, `name`), shifting every line.
    const template = loadMazeFile(serializeMazeFile(mazeFileFor(mazes[0]!.curated)))
    expect(placementOf(draft.file.content)).toEqual(placementOf(template.content))
    // The rules are the Template Tier's (story 5).
    expect(draft.rules).toEqual({ timer: false, gravity: 'down' })
    // The identity is minted fresh: a new custom id, the store's next
    // default name — never the Template's label (stories 19–20).
    expect(draft.file.meta.customId).toMatch(/^[a-z0-9]{6,16}$/)
    expect(progress.customIds()).not.toContain(draft.file.meta.customId)
    expect(draft.file.meta.name).toBe('Custom 1')
    expect(draft.dirty).toBe(false)
    // The draft is a file the game can load, byte for byte.
    const text = flow.currentFileText()!
    expect(serializeMazeFile(draft.file)).toBe(text)
    expect(serializeMazeFile(loadMazeFile(text))).toBe(text)
  })

  it('a clone of a Custom Maze defaults to the next free “Custom N” — never the Template’s name', () => {
    const { flow, spiralId } = flowFixture(true)
    flow.openPicker()
    flow.pick(spiralId!)
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.draft.file.meta.name).toBe('Custom 1')
    expect(flow.state.draft.file.meta.name).not.toBe('Spiral')
  })

  it('the default name counts the names already stored: the next free number', () => {
    const { flow, progress } = flowFixture()
    // A stored Custom whose author named it exactly "Custom 1" reserves
    // the number: the next clone is Custom 2.
    const template = serializeMazeFile(mazeFileFor(mazes[1]!.curated))
    progress.saveCustomMaze('aaa11111', {
      fileText: cloneCustomText(template, 'aaa11111', 'Custom 1'),
      route: mazes[1]!.route,
      pars: mazes[1]!.curated.pars,
    })
    flow.openPicker()
    flow.pick('warm-up:1')
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.draft.file.meta.name).toBe('Custom 2')
  })

  it('refuses to pick an id the gallery never offered', () => {
    const { flow } = flowFixture(true)
    flow.openPicker()
    expect(() => flow.pick('nope0000')).toThrow(/no Template “nope0000” was offered/)
    expect(() => flow.pick('warm-up:99')).toThrow(/no Template “warm-up:99” was offered/)
  })

  it('picking outside the picker is a UI bug, and a loud one', () => {
    const { flow } = flowFixture()
    expect(() => flow.pick('warm-up:1')).toThrow()
  })
})

describe('editing a stored Custom Maze in place', () => {
  it('opens the draft under the SAME identity: its id and name (story 21)', () => {
    const { flow, spiralId } = flowFixture(true)
    flow.edit(spiralId!)
    expect(flow.state.phase).toBe('editing')
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.draft.file.meta.customId).toBe(spiralId)
    expect(flow.state.draft.file.meta.name).toBe('Spiral')
    expect(flow.state.draft.dirty).toBe(false)
  })

  it('refuses an id that is not stored', () => {
    const { flow } = flowFixture()
    expect(() => flow.edit('nope0000')).toThrow(/no Custom Maze/)
  })
})

describe('the naming field', () => {
  it('a rename rewrites the draft’s name and announces it', () => {
    const { flow } = flowFixture()
    flow.openPicker()
    flow.pick('warm-up:1')
    let changes = 0
    flow.onChange = () => {
      changes += 1
    }
    const renamed = flow.rename('My Gentle Warm-Up')
    expect(renamed.ok).toBe(true)
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.draft.file.meta.name).toBe('My Gentle Warm-Up')
    expect(changes).toBe(1)
  })

  it('a refused rename keeps the draft and hands the loader’s reason to the screen', () => {
    const { flow } = flowFixture()
    flow.openPicker()
    flow.pick('warm-up:1')
    const refused = flow.rename('Cove #1')
    expect(refused.ok).toBe(false)
    if (refused.ok) throw new Error('rename kept')
    expect(refused.reason).toMatch(/#/)
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.draft.file.meta.name).toBe('Custom 1')
  })

  it('renaming outside editing is a UI bug, and a loud one', () => {
    const { flow } = flowFixture()
    expect(() => flow.rename('X')).toThrow()
  })
})

describe('saving through the gate', () => {
  it('hands the CURRENT draft to the gate: its id, its name, its file text', () => {
    const { flow, gate, executor } = flowFixture()
    flow.openPicker()
    flow.pick('warm-up:1')
    flow.rename('Renamed Before Save')
    flow.save()
    expect(gate.state).toMatchObject({ phase: 'verifying', rung: 1 })
    if (gate.state.phase !== 'verifying') throw new Error('unreachable')
    expect(executor.requests[0]!.key).toBe(flow.currentCustomId())
    expect(gate.state.customId).toBe(flow.currentCustomId())
    expect(gate.state.name).toBe('Renamed Before Save')
  })

  it('a verified save closes the editor (back to the Gallery) and stores the draft', async () => {
    const { flow, executor, progress } = editingWarmUp1()
    const customId = flow.currentCustomId()!
    flow.rename('Saved Under This Name')
    const text = flow.currentFileText()!
    flow.save()
    expect(flow.state.phase).toBe('editing')

    await executor.settle(verifiedOutcome(executor.requests[0]!))
    expect(flow.state.phase).toBe('closed')
    expect(progress.customIds()).toEqual([customId])
    const stored = progress.customMaze(customId)!
    expect(stored.fileText).toBe(text)
    expect(loadMazeFile(stored.fileText).meta.name).toBe('Saved Under This Name')
  })

  it('a refusal keeps the editor open with the stuck hint available', async () => {
    const { flow, gate, executor } = editingWarmUp1()
    flow.save()
    // The solver's trace of a failed candidate rides the refusal.
    executor.emit(failedAttempt('drop'))
    await executor.settle({ end: 'no-route' })
    expect(flow.state.phase).toBe('editing')
    expect(gate.state.phase).toBe('refused')
    if (gate.state.phase !== 'refused') throw new Error('unreachable')
    expect(gate.state.stuck?.failure).toBe('drop')
  })

  it('saving outside editing is a UI bug, and a loud one', () => {
    const { flow } = flowFixture()
    expect(() => flow.save()).toThrow()
  })
})

describe('closing the editor', () => {
  it('abandons a verification in flight: nothing lands, even on a late verdict', async () => {
    const { flow, gate, executor, progress, customId } = editingWarmUp1()
    flow.save()
    flow.close()
    expect(flow.state.phase).toBe('closed')
    expect(gate.state.phase).toBe('cancelled')
    expect(executor.abandoned).toBe(true)

    // The abandoned run's late verified verdict changes nothing: the
    // editor held no save open, so nothing is stored.
    await executor.settle(verifiedOutcome(executor.requests[0]!))
    expect(progress.customIds()).toEqual([])
    expect(customId).toBeTruthy()
  })

  it('close is idempotent: closing a closed flow does nothing', () => {
    const { flow } = flowFixture()
    flow.openPicker()
    flow.close()
    flow.close()
    expect(flow.state.phase).toBe('closed')
  })
})

describe('a fresh context never inherits a stale save verdict', () => {
  it('entering the editor resets the gate: a previous “saved” renders no stale dialog', async () => {
    const { flow, gate, spiralId, executor } = flowFixture(true)
    flow.edit(spiralId!)
    flow.save()
    await executor.settle(verifiedOutcome(executor.requests[0]!))
    expect(flow.state.phase).toBe('closed')
    expect(gate.state.phase).toBe('saved')

    // The author comes back to the same Custom Maze: a fresh context.
    flow.edit(spiralId!)
    expect(gate.state.phase).toBe('idle')
  })
})

describe('part edits through the flow', () => {
  it('selecting a part records it in the editing state, and announces', () => {
    const { flow } = editingWarmUp1()
    let changes = 0
    flow.onChange = () => {
      changes += 1
    }
    const gateIndex = flow.state.phase === 'editing' ? flow.state.draft.file.content.gates.findIndex((gate) => gate.wall === 'rim' && gate.degree === 120) : -1
    flow.select({ kind: 'gate', index: gateIndex })
    expect(changes).toBe(1)
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.selected).toEqual({ kind: 'gate', index: gateIndex })
    flow.select(null)
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.selected).toBeNull()
  })

  it('selecting outside editing is a UI bug, and a loud one', () => {
    const { flow } = flowFixture()
    expect(() => flow.select(null)).toThrow()
  })

  it('movePart moves the referenced gate to the snapped whole degree', () => {
    const { flow } = editingWarmUp1()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const gateIndex = flow.state.draft.file.content.gates.findIndex((gate) => gate.wall === 'rim' && gate.degree === 93)
    const moved = flow.movePart({ kind: 'gate', index: gateIndex }, 2.5)
    expect(moved.ok).toBe(true)
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const gate = flow.state.draft.file.content.gates[gateIndex]!
    expect(gate.degree).toBe(radiansToDegrees(2.5))
    expect(Number.isInteger(gate.degree)).toBe(true)
    expect(loadMazeFile(flow.currentFileText()!)).toBeDefined()
  })

  it('movePart surfaces the loader’s refusal and keeps the draft', () => {
    const { flow } = editingWarmUp1()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const gateIndex = flow.state.draft.file.content.gates.findIndex((gate) => gate.wall === 'rim' && gate.degree === 93)
    // The Spout keeps exactly one Entry Gate: over the gate at 0 is refused.
    const refused = flow.movePart({ kind: 'gate', index: gateIndex }, degreeToRadians(0))
    expect(refused.ok).toBe(false)
    if (refused.ok) throw new Error('move kept')
    expect(refused.reason).toMatch(/Spout/)
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.draft.file.content.gates[gateIndex]!.degree).toBe(93)
  })

  it('movePart with a stale ref refuses honestly', () => {
    const { flow } = editingWarmUp1()
    expect(flow.movePart({ kind: 'gate', index: 999 }, 1).ok).toBe(false)
  })

  it('addPart appends the kind’s default part and selects it', () => {
    const { flow } = editingWarmUp1()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const covesBefore = flow.state.draft.file.content.coves.length
    const added = flow.addPart('cove')
    expect(added.ok).toBe(true)
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.draft.file.content.coves).toHaveLength(covesBefore + 1)
    expect(flow.state.selected).toEqual({ kind: 'cove', index: covesBefore })
    expect(flow.state.draft.dirty).toBe(true)
    expect(loadMazeFile(flow.currentFileText()!)).toBeDefined()
  })

  it('addPart offers every editable kind: gate, cove, trap, jump (ramp with its chasm)', () => {
    const { flow } = editingWarmUp1()
    for (const kind of ['gate', 'cove', 'trap', 'jump'] as const) {
      expect(flow.addPart(kind).ok).toBe(true)
    }
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const content = flow.state.draft.file.content
    expect(content.gates).toHaveLength(9) // Warm-Up 1 ships 8 gates
    expect(content.coves).toHaveLength(2)
    expect(content.traps).toHaveLength(1)
    expect(content.jumps).toHaveLength(1)
  })

  it('removePart removes the referenced part and clears the selection', () => {
    const { flow } = editingWarmUp1()
    const coveIndex = flow.state.phase === 'editing' ? flow.state.draft.file.content.coves.findIndex((cove) => cove.degree === 20) : -1
    flow.select({ kind: 'cove', index: coveIndex })
    const removed = flow.removePart({ kind: 'cove', index: coveIndex })
    expect(removed.ok).toBe(true)
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.draft.file.content.coves).toHaveLength(0)
    expect(flow.state.selected).toBeNull()
    expect(loadMazeFile(flow.currentFileText()!)).toBeDefined()
  })

  it('removePart surfaces the loader’s refusal — a Transfer passage’s host Gate goes last', () => {
    const { flow } = editingWarmUp1()
    const hostIndex = flow.state.phase === 'editing' ? flow.state.draft.file.content.gates.findIndex((gate) => gate.wall === 'moat-outer' && gate.degree === 96) : -1
    const refused = flow.removePart({ kind: 'gate', index: hostIndex })
    expect(refused.ok).toBe(false)
    if (refused.ok) throw new Error('remove kept')
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.draft.file.content.gates[hostIndex]).toBeDefined()
  })
})

describe('the flow announces its transitions', () => {
  it('open, pick, edit, close and gate-driven transitions each announce once', async () => {
    const { flow, executor, spiralId } = flowFixture(true)
    let changes = 0
    flow.onChange = () => {
      changes += 1
    }
    flow.openPicker()
    expect(changes).toBe(1)
    flow.pick('warm-up:1')
    expect(changes).toBe(2)
    flow.save()
    expect(changes).toBe(3)
    await executor.settle(verifiedOutcome(executor.requests[0]!))
    // The gate's saved verdict closes the editor: one announce.
    expect(changes).toBe(4)
    expect(flow.state.phase).toBe('closed')
    flow.edit(spiralId!)
    expect(changes).toBe(5)
    flow.close()
    expect(changes).toBe(6)
  })
})
