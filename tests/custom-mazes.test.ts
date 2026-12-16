import { describe, expect, it } from 'vitest'
import { loadMazeFile, loadTierMazeFile, MazeFileError, serializeMazeFile } from '../src/content/maze-file'
import { CUSTOM_ID_PATTERN } from '../src/content/maze-file'
import { MAZE_TEXTS } from '../src/content/maze-texts'
import type { Tier } from '../src/content/tiers'
import {
  cloneCustomText,
  mintCustomId,
  nextDefaultCustomName,
  renamedCustomText,
} from '../src/session/custom-mazes'
import { InMemoryProgressAdapter, PROGRESS_STORAGE_KEY, ProgressStore, type ProgressAdapter } from '../src/session/progress'

describe('minting a custom id (ADR 0022 identity)', () => {
  it('emits ids inside the language grammar window: 6–16 lowercase letters and digits', () => {
    const ids = Array.from({ length: 200 }, () => mintCustomId(new Set()))
    for (const id of ids) {
      expect(id).toMatch(CUSTOM_ID_PATTERN)
    }
  })

  it('mints unique ids: no two calls agree, and no minted id repeats one already taken', () => {
    const taken = new Set(['7k3f9a', 'abc123', 'zzzzzz9'])
    const ids = Array.from({ length: 200 }, () => mintCustomId(taken))
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) {
      expect(taken.has(id)).toBe(false)
    }
  })
})

describe('the default Maze name (spec story 19: "Custom 1", "Custom 2", …)', () => {
  it('numbers from 1 on an empty collection', () => {
    expect(nextDefaultCustomName([])).toBe('Custom 1')
  })

  it('takes the smallest number no stored name has taken, so deletes keep the numbering tight', () => {
    expect(nextDefaultCustomName(['Custom 1'])).toBe('Custom 2')
    expect(nextDefaultCustomName(['Custom 1', 'My Crueller Traps', 'Custom 3'])).toBe('Custom 2')
    expect(nextDefaultCustomName(['My First', 'Custom 2'])).toBe('Custom 1')
  })

  it('counts only exact default names: a Maze merely called “Custom 4 Ever” does not reserve 4', () => {
    expect(nextDefaultCustomName(['Custom 4 Ever'])).toBe('Custom 1')
  })
})

/** A played Maze's file text, straight from the checked-in set. */
const playedText = (tier: Tier, number: number): string => {
  const text = MAZE_TEXTS[`./mazes/${tier}/${String(number).padStart(2, '0')}.maze`]
  expect(text, `${tier} ${number} ships as a file`).toBeDefined()
  return text!
}

/** An adapter whose write always throws: quota exhausted, private mode. */
const throwingWriteAdapter = (): ProgressAdapter => ({
  read: () => null,
  write: () => {
    throw new Error('QuotaExceededError')
  },
})

/** A stored-Custom-Maze fixture: a played Maze re-headed as a custom file. */
const customFile = (sourceText: string, id: string, name: string): string => {
  const file = loadTierMazeFile(sourceText)
  return serializeMazeFile({ ...file, meta: { ...file.meta, customId: id, name } })
}

describe('cloning a Template into a Custom draft (spec stories 2–5, 19–20)', () => {
  it('copies a played Maze exactly: same tier, number, flags and Maze model, under a fresh identity', () => {
    const source = playedText('black-hole', 1)
    const draft = cloneCustomText(source, 'abcd1234', 'Custom 1')
    const original = loadMazeFile(source)
    const file = loadMazeFile(draft)
    expect(file.meta.customId).toBe('abcd1234')
    expect(file.meta.name).toBe('Custom 1')
    expect(file.meta.tier).toBe('black-hole')
    expect(file.meta.number).toBe(original.meta.number)
    // The Black Hole's pull is the Template Tier's rule; it rides along.
    expect(draft).toContain('gravity centre')
    expect(draft).not.toContain('timer on')
    // The parts are the Template's, wherever they were.
    expect(file.maze).toEqual(original.maze)
  })

  it('carries the Timer flag of an Against the Clock Template, and the header provenance', () => {
    const draft = cloneCustomText(playedText('against-the-clock', 1), 'abcd1234', 'Custom 1')
    expect(draft).toContain('timer on')
    expect(draft).not.toContain('gravity centre')
    const original = loadMazeFile(playedText('against-the-clock', 1))
    expect(loadMazeFile(draft).meta.provenance).toEqual(original.meta.provenance)
  })

  it('never inherits a Custom Template’s identity or name (stories 19–20), only its parts and rules', () => {
    const template = customFile(playedText('traps', 1), 'aaa111', 'Original Name')
    const draft = cloneCustomText(template, 'bbb222', 'Custom 1')
    const file = loadMazeFile(draft)
    expect(file.meta.customId).toBe('bbb222')
    expect(file.meta.name).toBe('Custom 1')
    expect(file.maze).toEqual(loadMazeFile(template).maze)
  })

  it('is a snapshot: renaming the draft leaves the Template’s file byte-identical', () => {
    const template = customFile(playedText('warm-up', 1), 'aaa111', 'Original Name')
    const draft = cloneCustomText(template, 'bbb222', 'Custom 1')
    renamedCustomText(draft, 'Heavily Edited Draft')
    expect(template).toBe(customFile(playedText('warm-up', 1), 'aaa111', 'Original Name'))
  })

  it('refuses to name a draft with an empty or overlong name — one parser validates both kinds', () => {
    const source = playedText('warm-up', 1)
    expect(() => cloneCustomText(source, 'abcd1234', '')).toThrow(/carries the Maze's name/)
    expect(() => cloneCustomText(source, 'abcd1234', 'x'.repeat(61))).toThrow(/past 60 characters/)
  })
})

describe('the Custom Maze store (ADR 0022 storage; ticket #45)', () => {
  const route = {
    steps: [
      { ring: 'outer' as const, wall: 'entry' as const, gateIndex: 1, rotation: 1.4, role: 'align' as const },
      { ring: 'inner' as const, wall: 'home' as const, gateIndex: 0, rotation: -3.3, role: 'carry' as const },
    ],
    rotation: 4.7,
  }
  const pars = { rotationPar: 5.405, solveTimeParMs: 5750 }

  const store = () => new ProgressStore(new InMemoryProgressAdapter())

  /** Save one custom (a re-headed Warm-Up 1) into the store. */
  const saveCustom = (progress: ProgressStore, id = 'abcd1234', name = 'Custom 1'): void => {
    progress.saveCustomMaze(id, { fileText: customFile(playedText('warm-up', 1), id, name), route, pars })
  }

  it('saves and reads back a Custom Maze: file, verified Route and Pars, under its id', () => {
    const progress = store()
    saveCustom(progress)
    expect(progress.customIds()).toEqual(['abcd1234'])
    const entry = progress.customMaze('abcd1234')
    expect(entry).not.toBeNull()
    expect(entry!.pars).toEqual(pars)
    expect(loadMazeFile(entry!.fileText).meta.customId).toBe('abcd1234')
    expect(entry!.route!.rotation).toBe(route.rotation)
  })

  it('persists through the adapter: a fresh store on the same adapter reads the same custom', () => {
    const adapter = new InMemoryProgressAdapter()
    const progress = new ProgressStore(adapter)
    saveCustom(progress)
    const reloaded = new ProgressStore(adapter)
    expect(reloaded.customIds()).toEqual(['abcd1234'])
    expect(reloaded.customMaze('abcd1234')).not.toBeNull()
  })

  it('keys results off the custom id, in the same Bests the played set uses', () => {
    const progress = store()
    saveCustom(progress)
    progress.recordSolve('abcd1234', 2, 4321)
    expect(progress.bestStars('abcd1234')).toBe(2)
    expect(progress.bestSolveTimeMs('abcd1234')).toBe(4321)
    // A played Maze's key (tier:number) and a custom id never collide:
    // ids are 6–16 lowercase alphanumerics, keys are "tier:number".
    progress.recordSolve('warm-up:1', 3, 900)
    expect(progress.bestStars('warm-up:1')).toBe(3)
    expect(progress.bestStars('abcd1234')).toBe(2)
  })

  it('refuses a file that does not parse, and stores nothing', () => {
    const progress = store()
    expect(() =>
      progress.saveCustomMaze('abcd1234', { fileText: 'maze 1\ntier warm-up\ncustom abcd1234\ngate rim at 0, span 30', route, pars }),
    ).toThrow(MazeFileError)
    expect(progress.customIds()).toEqual([])
  })

  it('refuses an id that is not the file’s own custom line', () => {
    const progress = store()
    expect(() =>
      progress.saveCustomMaze('zzzzzz9', { fileText: customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1'), route, pars }),
    ).toThrow(/cannot be stored as zzzzzz9/)
    expect(progress.customIds()).toEqual([])
  })

  it('refuses to store a Custom Maze without its verified Route and Pars', () => {
    const progress = store()
    const fileText = customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1')
    expect(() => progress.saveCustomMaze('abcd1234', { fileText, route: { steps: [], rotation: 0 }, pars })).toThrow(/Route/)
    expect(() =>
      progress.saveCustomMaze('abcd1234', {
        fileText,
        route,
        pars: { ...pars, rotationPar: Number.NaN },
      }),
    ).toThrow(/Pars/)
    expect(() =>
      progress.saveCustomMaze('abcd1234', {
        fileText,
        route: { ...route, steps: [{ ...route.steps[0]!, ring: 'middle' as never }] },
        pars,
      }),
    ).toThrow(/Route/)
    expect(progress.customIds()).toEqual([])
  })

  it('refuses a nameless file: every stored Custom Maze carries its Maze name', () => {
    const progress = store()
    const file = loadTierMazeFile(playedText('warm-up', 1))
    const nameless = serializeMazeFile({ ...file, meta: { ...file.meta, customId: 'abcd1234' } })
    expect(() => progress.saveCustomMaze('abcd1234', { fileText: nameless, route, pars })).toThrow(/name/)
    expect(progress.customIds()).toEqual([])
  })

  it('survives a read of hand-corrupted storage: a bad entry is dropped, good ones kept', () => {
    const adapter = new InMemoryProgressAdapter()
    const progress = new ProgressStore(adapter)
    saveCustom(progress, 'abcd1234')
    saveCustom(progress, 'eeee5555', 'Custom 2')
    const payload = JSON.parse(adapter.read(PROGRESS_STORAGE_KEY)!) as Record<string, unknown>
    const customs = payload.customs as Record<string, unknown>
    delete (customs['abcd1234'] as Record<string, unknown>).route
    customs['ffff6666'] = { fileText: customFile(playedText('warm-up', 2), 'abcd1234', 'Wrong Id'), route, pars }
    adapter.write(PROGRESS_STORAGE_KEY, JSON.stringify(payload))
    const reloaded = new ProgressStore(adapter)
    expect(reloaded.customIds()).toEqual(['eeee5555'])
  })
})

describe('the Custom Maze lifecycle through the store (ticket #45 acceptance)', () => {
  const route = {
    steps: [{ ring: 'inner' as const, wall: 'home' as const, gateIndex: 0, rotation: 0.3, role: 'align' as const }],
    rotation: 0.3,
  }
  const pars = { rotationPar: 4.6, solveTimeParMs: 4900 }

  /** A store with one saved custom (re-headed Warm-Up 1). */
  const stored = (): { adapter: InMemoryProgressAdapter; progress: ProgressStore } => {
    const adapter = new InMemoryProgressAdapter()
    const progress = new ProgressStore(adapter)
    progress.saveCustomMaze('abcd1234', {
      fileText: customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1'),
      route,
      pars,
    })
    return { adapter, progress }
  }

  it('renames in place: the name line changes, the custom id and the results stay', () => {
    const { adapter, progress } = stored()
    progress.recordSolve('abcd1234', 3, 4210)
    progress.renameCustomMaze('abcd1234', 'My Gentle Warm-Up')
    const entry = progress.customMaze('abcd1234')
    expect(loadMazeFile(entry!.fileText).meta.name).toBe('My Gentle Warm-Up')
    expect(loadMazeFile(entry!.fileText).meta.customId).toBe('abcd1234')
    expect(progress.bestStars('abcd1234')).toBe(3)
    // The rename persisted: a fresh store reads the new name, same id.
    expect(loadMazeFile(new ProgressStore(adapter).customMaze('abcd1234')!.fileText).meta.name).toBe('My Gentle Warm-Up')
  })

  it('refuses an overlong rename and stores nothing', () => {
    const { progress } = stored()
    expect(() => progress.renameCustomMaze('abcd1234', 'x'.repeat(61))).toThrow(/past 60 characters/)
    expect(loadMazeFile(progress.customMaze('abcd1234')!.fileText).meta.name).toBe('Custom 1')
  })

  it('renaming is unknown-id-loud: no Custom, no rename', () => {
    const { progress } = stored()
    expect(() => progress.renameCustomMaze('zzzzzz9', 'Ghost')).toThrow(/no Custom Maze/)
  })

  it('shares the raw Maze file text: verbatim, canonical, re-parseable, identity intact', () => {
    const { progress } = stored()
    const text = progress.shareCustomText('abcd1234')
    const file = loadMazeFile(text)
    expect(file.meta.customId).toBe('abcd1234')
    expect(file.meta.name).toBe('Custom 1')
    // What travels is what a friend's device parses: the language's own fixed point.
    expect(serializeMazeFile(file)).toBe(text)
  })

  it('detects a duplicate id: decision data for Replace / Keep both', () => {
    const { progress } = stored()
    const sameId = customFile(playedText('warm-up', 2), 'abcd1234', 'Their Copy')
    expect(progress.duplicateCustom(sameId)).toEqual({ customId: 'abcd1234', duplicateOf: 'abcd1234' })
    const freshId = customFile(playedText('warm-up', 2), 'eeee5555', 'A Friend’s')
    expect(progress.duplicateCustom(freshId)).toEqual({ customId: 'eeee5555', duplicateOf: null })
  })

  it('reports a played Maze’s file as not importable: no custom line, no identity', () => {
    const { progress } = stored()
    expect(progress.duplicateCustom(playedText('warm-up', 1))).toEqual({ customId: null, duplicateOf: null })
  })

  it('lets a grammar-broken paste throw the parser’s error (the hostile-paste refusal)', () => {
    const { progress } = stored()
    expect(() => progress.duplicateCustom('gate rim at 0, span 30\ntier nope\nmaze 1')).toThrow(MazeFileError)
  })

  it('deletes a Custom Maze: its file, Route, Pars and results go together; others stay', () => {
    const { adapter, progress } = stored()
    progress.saveCustomMaze('eeee5555', { fileText: customFile(playedText('warm-up', 2), 'eeee5555', 'Custom 2'), route, pars })
    progress.recordSolve('abcd1234', 2, 4210)
    progress.recordSolve('eeee5555', 3, 3000)
    progress.deleteCustomMaze('abcd1234')
    expect(progress.customIds()).toEqual(['eeee5555'])
    expect(progress.customMaze('abcd1234')).toBeNull()
    expect(progress.bestStars('abcd1234')).toBeNull()
    expect(progress.bestSolveTimeMs('abcd1234')).toBeNull()
    expect(progress.bestStars('eeee5555')).toBe(3)
    expect(new ProgressStore(adapter).customIds()).toEqual(['eeee5555'])
  })

  it('mints a draft from a played Template: unique id, default name, no persist until saved', () => {
    const { progress } = stored()
    const draft = progress.createCustomDraft(playedText('black-hole', 1))
    expect(draft.customId).toMatch(CUSTOM_ID_PATTERN)
    expect(draft.customId).not.toBe('abcd1234')
    expect(draft.name).toBe('Custom 2') // "Custom 1" is taken by the stored custom
    const file = loadMazeFile(draft.fileText)
    expect(file.meta.customId).toBe(draft.customId)
    expect(file.meta.name).toBe('Custom 2')
    expect(file.maze).toEqual(loadMazeFile(playedText('black-hole', 1)).maze)
    // A draft is not a Custom Maze yet: nothing persisted.
    expect(progress.customIds()).toEqual(['abcd1234'])
  })

  it('defaults never collide with an author-chosen name, and drafts of drafts chain the tier', () => {
    const adapter = new InMemoryProgressAdapter()
    const progress = new ProgressStore(adapter)
    progress.saveCustomMaze('abcd1234', {
      fileText: customFile(playedText('traps', 1), 'abcd1234', 'Custom 2'),
      route,
      pars,
    })
    const draft = progress.createCustomDraft(progress.shareCustomText('abcd1234'))
    expect(draft.name).toBe('Custom 1') // "Custom 2" is taken; the smallest free number wins
    // A Custom cloned from a Custom keeps the Template's Tier's rules (story 5).
    expect(loadMazeFile(draft.fileText).meta.tier).toBe('traps')
  })

  it('clones are independent in storage: renaming the draft never rewrites its Template', () => {
    const { adapter, progress } = stored()
    const templateText = progress.shareCustomText('abcd1234')
    const draft = progress.createCustomDraft(templateText)
    progress.saveCustomMaze(draft.customId, { fileText: draft.fileText, route, pars })
    progress.renameCustomMaze(draft.customId, 'Heavily Edited')
    expect(progress.shareCustomText('abcd1234')).toBe(templateText)
    expect(new ProgressStore(adapter).shareCustomText('abcd1234')).toBe(templateText)
  })

  it('reset keeps every Custom Maze and clears every result — played and custom alike', () => {
    const { adapter, progress } = stored()
    progress.recordSolve('abcd1234', 3, 4210)
    progress.recordSolve('warm-up:1', 2, 900) // a played Maze's best
    progress.recordCoachSeen()
    progress.resetProgress()
    // The Mazes stay: files, Routes, Pars.
    expect(progress.customIds()).toEqual(['abcd1234'])
    expect(progress.customMaze('abcd1234')).not.toBeNull()
    expect(progress.shareCustomText('abcd1234')).toBe(customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1'))
    // The results go, played and custom alike.
    expect(progress.bestStars('abcd1234')).toBeNull()
    expect(progress.bestStars('warm-up:1')).toBeNull()
    expect(progress.coachSeen()).toBe(false)
    // And the reset persisted: a fresh store sees the kept Maze, no results.
    const reloaded = new ProgressStore(adapter)
    expect(reloaded.customIds()).toEqual(['abcd1234'])
    expect(reloaded.bestStars('abcd1234')).toBeNull()
  })

  it('storage failure degrades exactly as today: in memory, no crash', () => {
    const progress = new ProgressStore(throwingWriteAdapter())
    progress.saveCustomMaze('abcd1234', {
      fileText: customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1'),
      route,
      pars,
    })
    progress.recordSolve('abcd1234', 2, 4210)
    expect(progress.customIds()).toEqual(['abcd1234'])
    expect(progress.bestStars('abcd1234')).toBe(2)
    expect(progress.shareCustomText('abcd1234')).toBe(customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1'))
  })

  it('there is no count cap: a large collection stores, reloads and resets whole', () => {
    const adapter = new InMemoryProgressAdapter()
    const progress = new ProgressStore(adapter)
    for (let n = 0; n < 150; n += 1) {
      const id = `cap${String(n).padStart(5, '0')}`
      progress.saveCustomMaze(id, {
        fileText: customFile(playedText('warm-up', 1 + (n % 10)), id, `Bulk ${n}`),
        route,
        pars,
      })
    }
    expect(progress.customIds()).toHaveLength(150)
    const reloaded = new ProgressStore(adapter)
    expect(reloaded.customIds()).toHaveLength(150)
    expect(reloaded.customMaze('cap00042')).not.toBeNull()
    reloaded.resetProgress()
    expect(reloaded.customIds()).toHaveLength(150)
    expect(reloaded.bestStars('cap00000')).toBeNull()
  })
})

describe('names that cannot round-trip (the T8 editor’s “#” rule, at the store too)', () => {
  it('refuses a rename whose name would not re-read identically: everything from “#” is a comment', () => {
    const draft = customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1')
    expect(() => renamedCustomText(draft, 'Sneaky #comment')).toThrow(/"#"/)
    expect(() => cloneCustomText(playedText('warm-up', 1), 'abcd1234', 'Sneaky #comment')).toThrow(/"#"/)
  })

  it('the store refuses such a rename and keeps the stored name', () => {
    const progress = new ProgressStore(new InMemoryProgressAdapter())
    progress.saveCustomMaze('abcd1234', {
      fileText: customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1'),
      route: { steps: [{ ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3, role: 'align' }], rotation: 0.3 },
      pars: { rotationPar: 4.6, solveTimeParMs: 4900 },
    })
    expect(() => progress.renameCustomMaze('abcd1234', 'Sneaky #comment')).toThrow(/"#"/)
    expect(loadMazeFile(progress.customMaze('abcd1234')!.fileText).meta.name).toBe('Custom 1')
  })
})

/**
 * Storing an imported Custom Maze *unverified* (ADR 0022's first-open
 * verification; ticket #46): a shared file is kept the moment it
 * parses — before any verification — so a cancelled or failed
 * verification leaves the received Maze stored, awaiting another
 * first-open verification, and never half-broken. A stored entry
 * becomes verified exactly when its verification's Route and Pars are
 * saved over it; until then it cannot be played (gating play is the
 * T10 ticket's rule, read here as `route: null`).
 */
describe('storing an imported Custom Maze unverified (ticket #46)', () => {
  const store = () => new ProgressStore(new InMemoryProgressAdapter())

  /** A plausible verified Route/Pars pair (the store save rule's shape). */
  const route = {
    steps: [
      { ring: 'outer' as const, wall: 'entry' as const, gateIndex: 1, rotation: 1.4, role: 'align' as const },
      { ring: 'inner' as const, wall: 'home' as const, gateIndex: 0, rotation: -3.3, role: 'carry' as const },
    ],
    rotation: 4.7,
  }
  const pars = { rotationPar: 5.405, solveTimeParMs: 5750 }

  it('stores an imported file without Route or Pars, and reads back unverified', () => {
    const progress = store()
    const text = customFile(playedText('warm-up', 1), 'abcd1234', 'Shared With Me')
    const storedId = progress.importCustomMaze(text)
    expect(storedId).toBe('abcd1234')
    expect(progress.customIds()).toEqual(['abcd1234'])
    const entry = progress.customMaze('abcd1234')
    expect(entry!.fileText).toBe(text)
    expect(entry!.route).toBeNull()
    expect(entry!.pars).toBeNull()
  })

  it('an unverified import persists: a reload keeps the entry, still unverified (story 36)', () => {
    const adapter = new InMemoryProgressAdapter()
    const progress = new ProgressStore(adapter)
    progress.importCustomMaze(customFile(playedText('warm-up', 1), 'abcd1234', 'Shared With Me'))
    const reloaded = new ProgressStore(adapter)
    expect(reloaded.customIds()).toEqual(['abcd1234'])
    const entry = reloaded.customMaze('abcd1234')
    expect(entry!.route).toBeNull()
    expect(entry!.pars).toBeNull()
  })

  it('the first-open verification saves Route and Pars over the unverified entry', () => {
    const progress = store()
    const text = customFile(playedText('warm-up', 1), 'abcd1234', 'Shared With Me')
    progress.importCustomMaze(text)
    progress.saveCustomMaze('abcd1234', { fileText: text, route, pars })
    const entry = progress.customMaze('abcd1234')
    expect(entry!.route).toEqual(route)
    expect(entry!.pars).toEqual(pars)
  })

  it('re-importing over an id (Replace) un-verifies the entry and keeps its id-keyed results', () => {
    const progress = store()
    const first = customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1')
    progress.saveCustomMaze('abcd1234', { fileText: first, route, pars })
    progress.recordSolve('abcd1234', 2, 5000)

    // The same identity arrives again — friends re-share among friends
    // (story 43). The stored file is replaced wholesale; the results are
    // keyed by the id (ADR 0022), so they follow the id.
    const arriving = customFile(playedText('warm-up', 2), 'abcd1234', 'Custom 1 Again')
    progress.importCustomMaze(arriving)
    const entry = progress.customMaze('abcd1234')
    expect(entry!.fileText).toBe(arriving)
    expect(entry!.route).toBeNull()
    expect(entry!.pars).toBeNull()
    expect(progress.bestStars('abcd1234')).toBe(2)
  })

  it('refuses to import a played Maze\'s file: no custom line, not player-authored', () => {
    const progress = store()
    expect(() => progress.importCustomMaze(playedText('warm-up', 1))).toThrow(/custom/)
    expect(progress.customIds()).toEqual([])
  })

  it('refuses to import a nameless custom file: every stored Custom carries its Maze name', () => {
    const progress = store()
    const file = loadTierMazeFile(playedText('warm-up', 1))
    const nameless = serializeMazeFile({ ...file, meta: { ...file.meta, customId: 'abcd1234' } })
    expect(() => progress.importCustomMaze(nameless)).toThrow(/name/)
    expect(progress.customIds()).toEqual([])
  })

  it('lists stored names in stored order, unverified Customs included (the default-name rule reads them)', () => {
    const progress = store()
    progress.importCustomMaze(customFile(playedText('warm-up', 1), 'abcd1234', 'Imported One'))
    progress.saveCustomMaze('eeee5555', {
      fileText: customFile(playedText('warm-up', 2), 'eeee5555', 'Custom 2'),
      route,
      pars,
    })
    expect(progress.customNames()).toEqual(['Imported One', 'Custom 2'])
  })

  it('a stored entry with a Route but no Pars is dropped at read, not half-read', () => {
    const adapter = new InMemoryProgressAdapter()
    const text = customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1')
    const progress = new ProgressStore(adapter)
    progress.saveCustomMaze('abcd1234', { fileText: text, route, pars })
    // Corrupt one half of the verified pair, the way a truncated write
    // would: the entry is not read as verified-with-missing-data.
    const payload = JSON.parse(adapter.read(PROGRESS_STORAGE_KEY)!) as { customs?: Record<string, Record<string, unknown>> }
    delete payload.customs!['abcd1234']!.pars
    adapter.write(PROGRESS_STORAGE_KEY, JSON.stringify(payload))
    const reloaded = new ProgressStore(adapter)
    expect(reloaded.customMaze('abcd1234')).toBeNull()
  })
})
