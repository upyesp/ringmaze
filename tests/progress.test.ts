import { describe, expect, it } from 'vitest'
import { loadTierMazeFile, serializeMazeFile } from '../src/content/maze-file'
import { MAZE_TEXTS } from '../src/content/maze-texts'
import type { Tier } from '../src/content/tiers'
import {
  InMemoryProgressAdapter,
  LEGACY_PROGRESS_STORAGE_KEY,
  LEGACY_V5_PROGRESS_STORAGE_KEY,
  PROGRESS_STORAGE_KEY,
  PROGRESS_STORAGE_VERSION,
  ProgressStore,
  mazeStorageKey,
  type ProgressAdapter,
} from '../src/session/progress'
import { PREFERENCES_STORAGE_KEY, PreferencesStore } from '../src/session/preferences'

/** An adapter whose read (or write) always throws, to prove no crash. */
const throwingAdapter = (mode: 'read' | 'write'): ProgressAdapter => ({
  read: () => {
    throw new Error(`read of ${mode} adapter exploded`)
  },
  write: () => {
    if (mode === 'write') {
      throw new Error('write exploded')
    }
  },
})

/** An adapter pre-seeded with a raw payload under the versioned key. */
const seededAdapter = (raw: string | null): ProgressAdapter => {
  const backing = new Map<string, string>()
  if (raw !== null) {
    backing.set(PROGRESS_STORAGE_KEY, raw)
  }
  return {
    read: (key) => backing.get(key) ?? null,
    write: (key, value) => {
      backing.set(key, value)
    },
  }
}

const storedPayload = (adapter: ProgressAdapter): unknown =>
  JSON.parse(adapter.read(PROGRESS_STORAGE_KEY) ?? 'null')

describe('the versioned storage key', () => {
  it('names the data version, so a shape change moves the key', () => {
    // Version 6 (ADR 0026): the `cove at` keyword became `blocker at` —
    // a Maze change, so stored Custom files migrate once on read. Two
    // legacy keys hang below it: v5 (the keyword rename's source) and
    // v4 (ADR 0022: Custom Mazes joined the payload), each read only
    // while every newer key is missing or unusable.
    expect(PROGRESS_STORAGE_KEY).toBe('ringmaze.progress.v6')
    expect(PROGRESS_STORAGE_VERSION).toBe(6)
    expect(LEGACY_V5_PROGRESS_STORAGE_KEY).toBe('ringmaze.progress.v5')
    expect(LEGACY_PROGRESS_STORAGE_KEY).toBe('ringmaze.progress.v4')
  })

  it('keys a Maze by its Tier and number (the file is the Maze, its number is its identity)', () => {
    expect(mazeStorageKey('warm-up', 1)).toBe('warm-up:1')
    // The same number in a different Tier is a different Maze.
    expect(mazeStorageKey('traps', 1)).not.toBe(mazeStorageKey('warm-up', 2))
  })
})

describe('the in-memory adapter', () => {
  it('round-trips values and reads missing keys as null', () => {
    const adapter = new InMemoryProgressAdapter()
    expect(adapter.read(PROGRESS_STORAGE_KEY)).toBeNull()
    adapter.write(PROGRESS_STORAGE_KEY, '{"version":2}')
    expect(adapter.read(PROGRESS_STORAGE_KEY)).toBe('{"version":2}')
  })
})

describe('recording a solve', () => {
  it('persists best Stars and best Solve Time under the versioned key', () => {
    const adapter = seededAdapter(null)
    const store = new ProgressStore(adapter)
    const key = mazeStorageKey('warm-up', 1)
    store.recordSolve(key, 3, 4210)
    expect(store.bestStars(key)).toBe(3)
    expect(store.bestSolveTimeMs(key)).toBe(4210)
    // The payload on the adapter is the versioned shape. coachSeen is
    // the one-time coach flag (ticket #15), defaulted false like
    // hintConfirmed so pre-flag payloads still read.
    expect(storedPayload(adapter)).toEqual({
      version: 6,
      bestStars: { 'warm-up:1': 3 },
      bestSolveTimeMs: { 'warm-up:1': 4210 },
      hintConfirmed: false,
      coachSeen: false,
      tierUnlocksSeen: 0,
      customs: {},
    })
  })

  it('keeps the maximum Stars and the minimum Solve Time; a worse replay never lowers either', () => {
    const store = new ProgressStore(new InMemoryProgressAdapter())
    const key = mazeStorageKey('traps', 3)
    store.recordSolve(key, 3, 4000)
    store.recordSolve(key, 1, 9000) // worse on both counts
    expect(store.bestStars(key)).toBe(3)
    expect(store.bestSolveTimeMs(key)).toBe(4000)
    store.recordSolve(key, 2, 3500) // better time, fewer Stars
    expect(store.bestStars(key)).toBe(3)
    expect(store.bestSolveTimeMs(key)).toBe(3500)
  })

  it('keeps Mazes independent of each other', () => {
    const store = new ProgressStore(new InMemoryProgressAdapter())
    store.recordSolve(mazeStorageKey('warm-up', 2), 3, 4000)
    store.recordSolve(mazeStorageKey('traps', 1), 1, 8000)
    expect(store.bestStars(mazeStorageKey('warm-up', 2))).toBe(3)
    expect(store.bestStars(mazeStorageKey('traps', 1))).toBe(1)
    expect(store.bestSolveTimeMs(mazeStorageKey('traps', 1))).toBe(8000)
  })

  it('reports null bests for a Maze nothing was recorded for', () => {
    const store = new ProgressStore(new InMemoryProgressAdapter())
    expect(store.bestStars(mazeStorageKey('warm-up', 2))).toBeNull()
    expect(store.bestSolveTimeMs(mazeStorageKey('warm-up', 2))).toBeNull()
  })

  it('survives a new store over the same adapter (a reload)', () => {
    const adapter = new InMemoryProgressAdapter()
    const key = mazeStorageKey('against-the-clock', 1)
    new ProgressStore(adapter).recordSolve(key, 2, 5200)
    const reloaded = new ProgressStore(adapter)
    expect(reloaded.bestStars(key)).toBe(2)
    expect(reloaded.bestSolveTimeMs(key)).toBe(5200)
  })
})

describe('unknown or corrupt stored data', () => {
  it('resets to defaults on unparsable JSON, without crashing', () => {
    const store = new ProgressStore(seededAdapter('{{{not json at all'))
    expect(store.bestStars(mazeStorageKey('warm-up', 2))).toBeNull()
    expect(store.bestSolveTimeMs(mazeStorageKey('warm-up', 2))).toBeNull()
  })

  it('resets to defaults when the payload names another version', () => {
    const raw = JSON.stringify({ version: 99, bestStars: { 'warm-up:2': 3 }, bestSolveTimeMs: {} })
    const store = new ProgressStore(seededAdapter(raw))
    expect(store.bestStars(mazeStorageKey('warm-up', 2))).toBeNull()
  })

  it('resets the previous storage version wholesale: old bests never read as this Maze\'s', () => {
    // Maze files re-drew every Maze slightly (whole-degree placement,
    // ADR 0020) and moved the keys from tier:seed to tier:number; a
    // content change that alters a Maze is a storage-version change
    // (ADR 0006), so the key moved to ringmaze.progress.v4: a best
    // earned on version 3's seeded Mazes resets instead of masquerading
    // as the file Mazes'.
    const raw = JSON.stringify({
      version: 3,
      bestStars: { 'warm-up:2': 3 },
      bestSolveTimeMs: { 'warm-up:2': 4000 },
    })
    const store = new ProgressStore(seededAdapter(raw))
    expect(store.bestStars(mazeStorageKey('warm-up', 2))).toBeNull()
    expect(store.bestSolveTimeMs(mazeStorageKey('warm-up', 2))).toBeNull()
  })

  it('resets to defaults when the payload is not an object of the expected shape', () => {
    for (const raw of ['"a string"', '42', 'null', '[1,2]', '{"bestStars":[]}', '{"version":3,"bestStars":"x"}']) {
      const store = new ProgressStore(seededAdapter(raw))
      expect(store.bestStars(mazeStorageKey('warm-up', 2)), raw).toBeNull()
      expect(store.bestSolveTimeMs(mazeStorageKey('warm-up', 2)), raw).toBeNull()
    }
  })

  it('drops entries whose values are not plausible bests, keeping the rest', () => {
    const raw = JSON.stringify({
      version: PROGRESS_STORAGE_VERSION,
      bestStars: { 'warm-up:2': 3, 'warm-up:3': 'three', 'warm-up:10': 17 },
      bestSolveTimeMs: { 'warm-up:2': 4000, 'warm-up:3': -5 },
    })
    const store = new ProgressStore(seededAdapter(raw))
    expect(store.bestStars(mazeStorageKey('warm-up', 2))).toBe(3)
    expect(store.bestSolveTimeMs(mazeStorageKey('warm-up', 2))).toBe(4000)
    // Non-numeric Stars, out-of-range Stars and non-positive times are dropped.
    expect(store.bestStars(mazeStorageKey('warm-up', 3))).toBeNull()
    expect(store.bestStars(mazeStorageKey('warm-up', 10))).toBeNull()
    expect(store.bestSolveTimeMs(mazeStorageKey('warm-up', 3))).toBeNull()
  })

  it('resets to defaults when the adapter read fails, and still works afterwards', () => {
    const store = new ProgressStore(throwingAdapter('read'))
    expect(store.bestStars(mazeStorageKey('warm-up', 2))).toBeNull()
    store.recordSolve(mazeStorageKey('warm-up', 2), 2, 3000)
    expect(store.bestStars(mazeStorageKey('warm-up', 2))).toBe(2)
  })

  it('keeps its in-memory state when a write fails, without crashing', () => {
    const store = new ProgressStore(throwingAdapter('write'))
    store.recordSolve(mazeStorageKey('warm-up', 2), 3, 3000)
    expect(store.bestStars(mazeStorageKey('warm-up', 2))).toBe(3)
    expect(store.bestSolveTimeMs(mazeStorageKey('warm-up', 2))).toBe(3000)
  })
})

describe('the first-Hint confirmation', () => {
  it('is needed on a fresh device, until it is recorded', () => {
    const adapter = new InMemoryProgressAdapter()
    const store = new ProgressStore(adapter)
    expect(store.hintConfirmationNeeded()).toBe(true)
    store.recordHintConfirmation()
    expect(store.hintConfirmationNeeded()).toBe(false)
    expect(storedPayload(adapter)).toMatchObject({ version: PROGRESS_STORAGE_VERSION, hintConfirmed: true })
  })

  it('survives a reload and a later solve', () => {
    const adapter = new InMemoryProgressAdapter()
    const store = new ProgressStore(adapter)
    store.recordHintConfirmation()
    const reloaded = new ProgressStore(adapter)
    expect(reloaded.hintConfirmationNeeded()).toBe(false)
    // Recording a solve keeps the flag: it is a preference, not progress.
    reloaded.recordSolve(mazeStorageKey('warm-up', 2), 2, 4000)
    expect(new ProgressStore(adapter).hintConfirmationNeeded()).toBe(false)
  })

  it('is needed again when stored data is unknown or corrupt', () => {
    for (const raw of [null, '{{{not json', JSON.stringify({ version: 99, hintConfirmed: true }), JSON.stringify({ version: 3 }), JSON.stringify({ version: 4 })]) {
      const store = new ProgressStore(seededAdapter(raw))
      expect(store.hintConfirmationNeeded(), String(raw)).toBe(true)
    }
  })

  it('keeps its in-memory confirmation when a write fails, without crashing', () => {
    const store = new ProgressStore(throwingAdapter('write'))
    store.recordHintConfirmation()
    expect(store.hintConfirmationNeeded()).toBe(false)
  })
})

describe('the coach-seen flag (ticket #15)', () => {
  it('is unset on a fresh device, until the coach completes', () => {
    const adapter = new InMemoryProgressAdapter()
    const store = new ProgressStore(adapter)
    expect(store.coachSeen()).toBe(false)
    store.recordCoachSeen()
    expect(store.coachSeen()).toBe(true)
    expect(storedPayload(adapter)).toMatchObject({ version: PROGRESS_STORAGE_VERSION, coachSeen: true })
  })

  it('survives a reload: the coach never returns after it is recorded', () => {
    const adapter = new InMemoryProgressAdapter()
    const store = new ProgressStore(adapter)
    store.recordCoachSeen()
    expect(new ProgressStore(adapter).coachSeen()).toBe(true)
  })

  it('is independent of the Hint confirmation and the Bests', () => {
    const adapter = new InMemoryProgressAdapter()
    const store = new ProgressStore(adapter)
    store.recordHintConfirmation()
    store.recordCoachSeen()
    store.recordSolve(mazeStorageKey('warm-up', 2), 2, 4000)
    const reloaded = new ProgressStore(adapter)
    expect(reloaded.coachSeen()).toBe(true)
    expect(reloaded.hintConfirmationNeeded()).toBe(false)
    expect(reloaded.bestStars(mazeStorageKey('warm-up', 2))).toBe(2)
  })

  it('reads as unset from a payload that predates the flag', () => {
    const key = mazeStorageKey('warm-up', 1)
    const store = new ProgressStore(
      seededAdapter(
        JSON.stringify({ version: PROGRESS_STORAGE_VERSION, bestStars: { [key]: 2 }, bestSolveTimeMs: { [key]: 3210 } }),
      ),
    )
    expect(store.coachSeen()).toBe(false)
    // The Bests ride along untouched.
    expect(store.bestStars(key)).toBe(2)
  })

  it('reads as unset when stored data is unknown or corrupt', () => {
    for (const raw of [null, '{{{not json', JSON.stringify({ version: 99, coachSeen: true }), JSON.stringify({ version: 3 }), JSON.stringify({ version: 4 })]) {
      const store = new ProgressStore(seededAdapter(raw))
      expect(store.coachSeen(), String(raw)).toBe(false)
    }
  })

  it('keeps its in-memory flag when a write fails, without crashing', () => {
    const store = new ProgressStore(throwingAdapter('write'))
    store.recordCoachSeen()
    expect(store.coachSeen()).toBe(true)
  })
})

describe('resetting progress', () => {
  it('clears every Maze\'s results, so nothing stays unlocked', () => {
    const store = new ProgressStore(new InMemoryProgressAdapter())
    store.recordSolve(mazeStorageKey('warm-up', 1), 3, 4000)
    store.recordSolve(mazeStorageKey('warm-up', 2), 2, 5000)
    store.resetProgress()
    expect(store.bestStars(mazeStorageKey('warm-up', 1))).toBeNull()
    expect(store.bestSolveTimeMs(mazeStorageKey('warm-up', 1))).toBeNull()
    expect(store.bestStars(mazeStorageKey('warm-up', 2))).toBeNull()
  })

  it('clears the coach flag, keeps the Hint acknowledgement', () => {
    const store = new ProgressStore(new InMemoryProgressAdapter())
    store.recordHintConfirmation()
    store.recordCoachSeen()
    store.resetProgress()
    expect(store.coachSeen()).toBe(false)
    // A once-acknowledged cost stays acknowledged: a preference, not progress.
    expect(store.hintConfirmationNeeded()).toBe(false)
  })

  it('persists the reset across a reload', () => {
    const adapter = new InMemoryProgressAdapter()
    const key = mazeStorageKey('warm-up', 1)
    const store = new ProgressStore(adapter)
    store.recordSolve(key, 3, 4000)
    store.recordCoachSeen()
    store.resetProgress()
    const reloaded = new ProgressStore(adapter)
    expect(reloaded.bestStars(key)).toBeNull()
    expect(reloaded.coachSeen()).toBe(false)
  })

  it('keeps theme and sound structurally: it never touches the preferences key', () => {
    const adapter = new InMemoryProgressAdapter()
    new PreferencesStore(adapter).setTheme('dark')
    new ProgressStore(adapter).resetProgress()
    expect(adapter.read(PREFERENCES_STORAGE_KEY)).not.toBeNull()
    expect(new PreferencesStore(adapter).theme).toBe('dark')
  })

  it('keeps its in-memory state when a write fails, without crashing', () => {
    const store = new ProgressStore(throwingAdapter('write'))
    store.recordSolve(mazeStorageKey('warm-up', 2), 3, 3000)
    store.resetProgress()
    expect(store.bestStars(mazeStorageKey('warm-up', 2))).toBeNull()
  })
})

/**
 * Migrating the v4 payload (ADR 0022, ticket #45): Custom Mazes joined
 * the payload there, the key moved v4 → v5, and a pre-customs payload
 * must come along — a player's bests never reset because the Customs
 * feature shipped. The adapter cannot delete, so the v4 key lingers;
 * the v6 key is authoritative once written, and the v4 payload is read
 * only while both newer keys are unusable (the v5 layer above it is
 * ADR 0026's, tested in its own describe below).
 */
describe('migrating the v4 payload', () => {
  /** An adapter pre-seeded with a raw payload under the LEGACY key only. */
  const seededLegacyAdapter = (raw: string): ProgressAdapter => {
    const backing = new Map<string, string>([[LEGACY_PROGRESS_STORAGE_KEY, raw]])
    return {
      read: (key) => backing.get(key) ?? null,
      write: (key, value) => {
        backing.set(key, value)
      },
    }
  }

  /** A realistic v4 payload: bests, both flags, the unlock count. */
  const v4Payload = (): string =>
    JSON.stringify({
      version: 4,
      bestStars: { 'warm-up:1': 3, 'dense:10': 1 },
      bestSolveTimeMs: { 'warm-up:1': 4210 },
      hintConfirmed: true,
      coachSeen: true,
      tierUnlocksSeen: 2,
    })

  it('reads a v4 payload: bests, flags and unlock count carry; customs start empty', () => {
    const store = new ProgressStore(seededLegacyAdapter(v4Payload()))
    expect(store.bestStars('warm-up:1')).toBe(3)
    expect(store.bestSolveTimeMs('warm-up:1')).toBe(4210)
    expect(store.bestStars('dense:10')).toBe(1)
    expect(store.hintConfirmationNeeded()).toBe(false)
    expect(store.coachSeen()).toBe(true)
    expect(store.tierUnlocksSeen()).toBe(2)
    expect(store.customIds()).toEqual([])
  })

  it('persists the migration on the next write: the v6 payload carries the v4 bests', () => {
    const adapter = seededLegacyAdapter(v4Payload())
    const store = new ProgressStore(adapter)
    store.recordSolve('warm-up:2', 2, 3000)
    expect(storedPayload(adapter)).toEqual({
      version: 6,
      bestStars: { 'warm-up:1': 3, 'dense:10': 1, 'warm-up:2': 2 },
      bestSolveTimeMs: { 'warm-up:1': 4210, 'warm-up:2': 3000 },
      hintConfirmed: true,
      coachSeen: true,
      tierUnlocksSeen: 2,
      customs: {},
    })
  })

  it('v6 is authoritative: a stored v4 key is ignored once a v6 payload exists', () => {
    const adapter = seededLegacyAdapter(v4Payload())
    adapter.write(
      PROGRESS_STORAGE_KEY,
      JSON.stringify({
        version: 6,
        bestStars: { 'traps:1': 2 },
        bestSolveTimeMs: {},
        hintConfirmed: false,
        coachSeen: false,
        customs: {},
      }),
    )
    const store = new ProgressStore(adapter)
    expect(store.bestStars('traps:1')).toBe(2)
    expect(store.bestStars('warm-up:1')).toBeNull()
    expect(store.customIds()).toEqual([])
  })

  it('a usable v4 payload is recovered when the newer payloads are corrupt', () => {
    const adapter = seededLegacyAdapter(v4Payload())
    adapter.write(PROGRESS_STORAGE_KEY, '{{{not json')
    const store = new ProgressStore(adapter)
    expect(store.bestStars('warm-up:1')).toBe(3)
    expect(store.coachSeen()).toBe(true)
  })

  it('an unusable v4 payload resets to defaults, like any unknown data', () => {
    const store = new ProgressStore(seededLegacyAdapter('{"version":4}'))
    expect(store.bestStars('warm-up:1')).toBeNull()
    expect(store.hintConfirmationNeeded()).toBe(true)
    expect(store.customIds()).toEqual([])
  })
})

/**
 * Migrating the v5 payload (ADR 0026, ticket #110): the Maze language's
 * `cove at` keyword became `blocker at`, and the file is the truth
 * (ADR 0020) — so every stored Custom's file text carries the keyword
 * and must move with it. The migration is one read wide: whole `cove
 * at` lines respell, nothing else changes, and the v6 parser (which no
 * longer accepts `cove at`) reads the result. The v4 layer below is
 * untouched — a v4 payload has no customs at all.
 */
describe('migrating the v5 payload (ADR 0026: cove at became blocker at)', () => {
  const route = {
    steps: [
      { ring: 'outer' as const, wall: 'entry' as const, gateIndex: 1, rotation: 1.4, role: 'align' as const },
      { ring: 'inner' as const, wall: 'home' as const, gateIndex: 0, rotation: -3.3, role: 'carry' as const },
    ],
    rotation: 4.7,
  }
  const pars = { rotationPar: 5.405, solveTimeParMs: 5750 }

  /** A played Maze's file text, straight from the checked-in set. */
  const playedText = (tier: Tier, number: number): string => {
    const text = MAZE_TEXTS[`./mazes/${tier}/${String(number).padStart(2, '0')}.maze`]
    expect(text, `${tier} ${number} ships as a file`).toBeDefined()
    return text!
  }

  /** A stored Custom's file text: a played Maze re-headed as a custom
   * file — the exact text the store itself writes at save time. */
  const customFile = (sourceText: string, id: string, name: string): string => {
    const file = loadTierMazeFile(sourceText)
    return serializeMazeFile({ ...file, meta: { ...file.meta, customId: id, name } })
  }

  /** The v5 spelling of a stored file: every whole `blocker at` line
   * respelled back — the exact transformation the migration undoes. */
  const v5Spelling = (fileText: string): string =>
    fileText
      .split('\n')
      .map((line) => line.replace(/^blocker\s+at\s+(\S+(?:\s+o'?clock)?)$/, 'cove at $1'))
      .join('\n')

  /** An adapter pre-seeded with a raw payload under the v5 key only. */
  const seededV5Adapter = (raw: string): ProgressAdapter => {
    const backing = new Map<string, string>([[LEGACY_V5_PROGRESS_STORAGE_KEY, raw]])
    return {
      read: (key) => backing.get(key) ?? null,
      write: (key, value) => {
        backing.set(key, value)
      },
    }
  }

  /** A realistic v5 payload: bests on a Custom and a played Maze, both
   * flags, the unlock count, and one verified Custom whose file still
   * speaks the old keyword. */
  const v5Payload = (customFileText: string): string =>
    JSON.stringify({
      version: 5,
      bestStars: { abcd1234: 2, 'warm-up:1': 3 },
      bestSolveTimeMs: { abcd1234: 8320 },
      hintConfirmed: true,
      coachSeen: true,
      tierUnlocksSeen: 1,
      customs: { abcd1234: { fileText: customFileText, route, pars } },
    })

  it('migrates the customs: cove at lines respell and the files parse under the new parser', () => {
    const fileText = customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1')
    const v5FileText = v5Spelling(fileText)
    expect(v5FileText).toContain('cove at') // the fixture speaks the old keyword
    const store = new ProgressStore(seededV5Adapter(v5Payload(v5FileText)))
    // The Custom survived the read: parsed under the v6 parser, with its
    // verified Route and Pars, and its bests keyed by its id.
    expect(store.customIds()).toEqual(['abcd1234'])
    expect(store.customNames()).toEqual(['Custom 1'])
    expect(store.customMaze('abcd1234')?.route).toEqual(route)
    expect(store.customMaze('abcd1234')?.pars).toEqual(pars)
    expect(store.bestStars('abcd1234')).toBe(2)
    expect(store.bestStars('warm-up:1')).toBe(3)
    // And the respell is visible in the entry the store now holds.
    expect(store.customMaze('abcd1234')?.fileText).not.toContain('cove at')
  })

  it('changes nothing but the cove at lines: a Custom named “Hidden Cove” survives byte-identical', () => {
    // The name carries the term, and the file is otherwise the
    // canonical serialization — so the migrated text must equal the
    // v6 spelling of the very file v5 stored, byte for byte.
    const fileText = customFile(playedText('warm-up', 1), 'abcd1234', 'Hidden Cove')
    const v5FileText = v5Spelling(fileText)
    const store = new ProgressStore(seededV5Adapter(v5Payload(v5FileText)))
    // The name is untouched, even though it contains the old term.
    expect(store.customNames()).toEqual(['Hidden Cove'])
    // And the whole file: byte-identical except its cove at lines.
    expect(store.customMaze('abcd1234')?.fileText).toBe(fileText)
  })

  it('persists the migration on the next write: the v6 payload carries the respelled customs', () => {
    const fileText = customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1')
    const adapter = seededV5Adapter(v5Payload(v5Spelling(fileText)))
    const store = new ProgressStore(adapter)
    store.recordSolve('warm-up:2', 1, 5000)
    const payload = storedPayload(adapter) as {
      version: number
      bestStars: Record<string, number>
      customs: Record<string, { fileText: string }>
    }
    expect(payload.version).toBe(6)
    expect(payload.customs['abcd1234']!.fileText).toBe(fileText)
    expect(payload.bestStars['abcd1234']).toBe(2)
    expect(payload.bestStars['warm-up:2']).toBe(1)
  })

  it('an unusable v6 payload falls back to the v5 migration, then to v4, like any unknown data', () => {
    // Corrupt v6, usable v5: the migration still arrives.
    const migrated = seededV5Adapter(v5Payload(v5Spelling(customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1'))))
    migrated.write(PROGRESS_STORAGE_KEY, '{{{not json')
    const store = new ProgressStore(migrated)
    expect(store.customIds()).toEqual(['abcd1234'])
    expect(store.customNames()).toEqual(['Custom 1'])
    expect(store.bestStars('abcd1234')).toBe(2)

    // Corrupt v6 and v5, usable v4: the pre-customs bests arrive, and
    // customs start empty (a v4 payload predates the whole feature).
    const backing = new Map<string, string>([
      [PROGRESS_STORAGE_KEY, '{{{not json'],
      [LEGACY_V5_PROGRESS_STORAGE_KEY, 'nope'],
      [
        LEGACY_PROGRESS_STORAGE_KEY,
        JSON.stringify({
          version: 4,
          bestStars: { 'warm-up:1': 3, 'dense:10': 1 },
          bestSolveTimeMs: { 'warm-up:1': 4210 },
          hintConfirmed: true,
          coachSeen: true,
          tierUnlocksSeen: 2,
        }),
      ],
    ])
    const store4 = new ProgressStore({
      read: (key) => backing.get(key) ?? null,
      write: (key, value) => {
        backing.set(key, value)
      },
    })
    expect(store4.customIds()).toEqual([])
    expect(store4.bestStars('warm-up:1')).toBe(3)
    expect(store4.bestStars('dense:10')).toBe(1)
    expect(store4.coachSeen()).toBe(true)
  })
})
