import { describe, expect, it } from 'vitest'
import {
  InMemoryProgressAdapter,
  LEGACY_PROGRESS_STORAGE_KEY,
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
    // Version 5 (ADR 0022): Custom Mazes joined the payload; version 4
    // is the key the migration reads while no v5 payload exists.
    expect(PROGRESS_STORAGE_KEY).toBe('ringmaze.progress.v5')
    expect(PROGRESS_STORAGE_VERSION).toBe(5)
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
      version: 5,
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
      version: 5,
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
    expect(storedPayload(adapter)).toMatchObject({ version: 5, hintConfirmed: true })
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
    expect(storedPayload(adapter)).toMatchObject({ version: 5, coachSeen: true })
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
      seededAdapter(JSON.stringify({ version: 5, bestStars: { [key]: 2 }, bestSolveTimeMs: { [key]: 3210 } })),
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
 * the payload, the key moved v4 → v5, and a pre-customs payload must
 * come along — a player's bests never reset because the Customs
 * feature shipped. The adapter cannot delete, so the v4 key lingers;
 * the v5 key is authoritative once written.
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

  it('persists the migration on the next write: the v5 payload carries the v4 bests', () => {
    const adapter = seededLegacyAdapter(v4Payload())
    const store = new ProgressStore(adapter)
    store.recordSolve('warm-up:2', 2, 3000)
    expect(storedPayload(adapter)).toEqual({
      version: 5,
      bestStars: { 'warm-up:1': 3, 'dense:10': 1, 'warm-up:2': 2 },
      bestSolveTimeMs: { 'warm-up:1': 4210, 'warm-up:2': 3000 },
      hintConfirmed: true,
      coachSeen: true,
      tierUnlocksSeen: 2,
      customs: {},
    })
  })

  it('v5 is authoritative: a stored v4 key is ignored once a v5 payload exists', () => {
    const adapter = seededLegacyAdapter(v4Payload())
    adapter.write(
      PROGRESS_STORAGE_KEY,
      JSON.stringify({
        version: 5,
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

  it('a usable v4 payload is recovered when the v5 payload is corrupt', () => {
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
