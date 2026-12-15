import { describe, expect, it } from 'vitest'
import { dayOfYearUtc } from '../src/content/day-calendar'
import { dayKey } from '../src/content/day-identity'
import { InMemoryProgressAdapter, PROGRESS_STORAGE_KEY, ProgressStore } from '../src/session/progress'

/** The raw payload string on the adapter, parsed, for the storage-shape tests. */
const storedPayload = (adapter: InMemoryProgressAdapter): { bestStars: Record<string, number>; bestSolveTimeMs: Record<string, number> } =>
  JSON.parse(adapter.read(PROGRESS_STORAGE_KEY) ?? 'null')

/** A UTC Date from calendar parts. */
const utc = (year: number, month: number, day: number): Date => new Date(Date.UTC(year, month - 1, day))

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
})
