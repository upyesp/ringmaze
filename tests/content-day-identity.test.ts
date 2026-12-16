import { describe, expect, it } from 'vitest'
import { DAY_COUNT, isDayNumber } from '../src/content/day-identity'

/**
 * The day number rule (ADR 0025): the collection's 1…366 validation in
 * one place. The registry's day lookups, the progress store's day
 * readers and the generator's --from/--to all refuse through it, so
 * these few assertions back every refusal the surfaces pin — the same
 * days are answered (and refused) everywhere.
 */
describe('isDayNumber', () => {
  it('answers the collection’s days: the boundaries 1 and 366, and days between', () => {
    expect(isDayNumber(1)).toBe(true)
    expect(isDayNumber(166)).toBe(true)
    expect(isDayNumber(DAY_COUNT)).toBe(true)
  })

  it('refuses every number outside 1…366: zero, negatives, past the end', () => {
    for (const day of [0, -1, -3, DAY_COUNT + 1, 367, 1000]) {
      expect(isDayNumber(day), `day ${day}`).toBe(false)
    }
  })

  it('refuses non-integers: the collection answers whole days', () => {
    for (const day of [1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(isDayNumber(day), `day ${day}`).toBe(false)
    }
  })
})
