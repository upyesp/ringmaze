import { describe, expect, it } from 'vitest'
import { dayOfYearUtc } from '../src/content/day-calendar'
import { dayKey } from '../src/content/day-identity'
import {
  InMemoryProgressAdapter,
  PROGRESS_STORAGE_KEY,
  PROGRESS_STORAGE_VERSION,
  ProgressStore,
} from '../src/session/progress'

/** The raw payload string on the adapter, parsed, for the storage-shape tests. */
const storedPayload = (adapter: InMemoryProgressAdapter): { bestStars: Record<string, number>; bestSolveTimeMs: Record<string, number> } =>
  JSON.parse(adapter.read(PROGRESS_STORAGE_KEY) ?? 'null')

/** A UTC Date from calendar parts. */
const utc = (year: number, month: number, day: number): Date => new Date(Date.UTC(year, month - 1, day))

/** An adapter pre-seeded with a raw payload under the versioned key. */
const seededAdapter = (raw: string): InMemoryProgressAdapter => {
  const adapter = new InMemoryProgressAdapter()
  adapter.write(PROGRESS_STORAGE_KEY, raw)
  return adapter
}

describe('day progress keys (ADR 0025)', () => {
  it('persist a day solve under the collection’s `day:NNN` key, read back by day number', () => {
    const adapter = new InMemoryProgressAdapter()
    const store = new ProgressStore(adapter)
    store.recordDaySolve(166, 3, 6200)
    expect(store.bestDayStars(166)).toBe(3)
    expect(store.bestDaySolveTimeMs(166)).toBe(6200)
    // The key is the checked-in data's key (day-identity's dayKey): the
    // same `day:NNN` the Day registry answers, zero-padded to three
    // digits — not a calendar date, so a year can never enter it.
    expect(dayKey(166)).toBe('day:166')
    expect(Object.keys(storedPayload(adapter).bestStars)).toEqual(['day:166'])
    expect(Object.keys(storedPayload(adapter).bestSolveTimeMs)).toEqual(['day:166'])
    // The day entry lives in the same best maps every Maze's results
    // share, so the store's key API reads it back identically.
    expect(store.bestStars('day:166')).toBe(3)
    expect(store.bestSolveTimeMs('day:166')).toBe(6200)
  })

  it('keeps the best rules across day replays: maximum Stars, minimum Solve Time', () => {
    const store = new ProgressStore(new InMemoryProgressAdapter())
    store.recordDaySolve(60, 3, 6000)
    store.recordDaySolve(60, 1, 9000) // a worse replay lowers neither
    store.recordDaySolve(60, 2, 5500) // a better time, fewer Stars
    expect(store.bestDayStars(60)).toBe(3)
    expect(store.bestDaySolveTimeMs(60)).toBe(5500)
  })

  it('keeps days independent of each other', () => {
    const store = new ProgressStore(new InMemoryProgressAdapter())
    store.recordDaySolve(5, 2, 4000)
    store.recordDaySolve(6, 3, 5000)
    expect(store.bestDayStars(5)).toBe(2)
    expect(store.bestDayStars(6)).toBe(3)
    expect(store.bestDaySolveTimeMs(6)).toBe(5000)
  })

  it('answers the collection’s boundaries, and nothing outside them', () => {
    const store = new ProgressStore(new InMemoryProgressAdapter())
    store.recordDaySolve(1, 3, 3000)
    store.recordDaySolve(366, 3, 3000)
    expect(store.bestDayStars(1)).toBe(3)
    expect(store.bestDayStars(366)).toBe(3)
    // A day outside the collection is a caller bug, not a state: a
    // solve would write a key no Day Maze answers and read as
    // never-solved forever. Same contract as the registry's dayMazeFor.
    for (const day of [0, 367, -1, 1.5, Number.NaN]) {
      expect(() => store.recordDaySolve(day, 3, 3000), `recordDaySolve(${day})`).toThrow()
      expect(() => store.bestDayStars(day), `bestDayStars(${day})`).toThrow()
      expect(() => store.bestDaySolveTimeMs(day), `bestDaySolveTimeMs(${day})`).toThrow()
    }
  })

  it('survives a reload: day bests read back from the same adapter', () => {
    const adapter = new InMemoryProgressAdapter()
    new ProgressStore(adapter).recordDaySolve(166, 2, 7000)
    const reloaded = new ProgressStore(adapter)
    expect(reloaded.bestDayStars(166)).toBe(2)
    expect(reloaded.bestDaySolveTimeMs(166)).toBe(7000)
  })

  it('clears day results with everything else (Settings’ reset)', () => {
    const store = new ProgressStore(new InMemoryProgressAdapter())
    store.recordDaySolve(166, 2, 7000)
    store.recordSolve('warm-up:1', 3, 4000)
    store.resetProgress()
    // Day results are results: they go with the Tier bests in one stroke.
    expect(store.bestDayStars(166)).toBeNull()
    expect(store.bestDaySolveTimeMs(166)).toBeNull()
    expect(store.bestStars('warm-up:1')).toBeNull()
  })

  it('persists the reset across a reload', () => {
    const adapter = new InMemoryProgressAdapter()
    new ProgressStore(adapter).recordDaySolve(166, 2, 7000)
    new ProgressStore(adapter).resetProgress()
    const reloaded = new ProgressStore(adapter)
    expect(reloaded.bestDayStars(166)).toBeNull()
    expect(reloaded.bestDaySolveTimeMs(166)).toBeNull()
  })

  it('keeps a recurring Maze’s best across years: the key is the day number, never the date', () => {
    // ADR 0025: Feb 29 offers Maze 60, and non-leap Mar 1 offers it too
    // — one Maze, one key, one best, whichever year hands the calendar
    // its day number from (dayOfYearUtc is the content calendar's rule).
    const leapDay = dayOfYearUtc(utc(2024, 2, 29))
    const nonLeapDay = dayOfYearUtc(utc(2025, 3, 1))
    expect(leapDay).toBe(60)
    expect(nonLeapDay).toBe(60)
    const store = new ProgressStore(new InMemoryProgressAdapter())
    store.recordDaySolve(leapDay, 3, 6000)
    expect(store.bestDayStars(nonLeapDay)).toBe(3)
    expect(store.bestDaySolveTimeMs(nonLeapDay)).toBe(6000)
  })

  it('drops a day key no Day Maze answers, keeping the real entries (unknown data)', () => {
    // A `day:NNN` key outside 1…366 can never be read back — the day
    // readers refuse such days — so an entry under one is dead weight
    // from foreign or corrupt data. The rule every entry already lives
    // under: an implausible entry drops at parse, the rest stay.
    const adapter = seededAdapter(
      JSON.stringify({
        version: PROGRESS_STORAGE_VERSION,
        bestStars: { 'day:000': 3, 'day:777': 2, 'day:166': 3, 'warm-up:1': 1 },
        bestSolveTimeMs: { 'day:777': 4000, 'day:166': 6200 },
      }),
    )
    const store = new ProgressStore(adapter)
    // The real day entry survives intact.
    expect(store.bestDayStars(166)).toBe(3)
    expect(store.bestDaySolveTimeMs(166)).toBe(6200)
    expect(store.bestStars('warm-up:1')).toBe(1)
    // The impossible days read as never-solved — they are not Mazes.
    expect(store.bestStars('day:000')).toBeNull()
    expect(store.bestStars('day:777')).toBeNull()
    // And the next write persists the payload without them.
    store.recordDaySolve(167, 2, 5000)
    expect(Object.keys(storedPayload(adapter).bestStars).sort()).toEqual(['day:166', 'day:167', 'warm-up:1'])
    expect(Object.keys(storedPayload(adapter).bestSolveTimeMs).sort()).toEqual(['day:166', 'day:167'])
  })
})
