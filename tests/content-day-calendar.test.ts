import { describe, expect, it } from 'vitest'
import { dayOfYearUtc, formatDayDateUtc, utcClock, type UtcClock } from '../src/content/day-calendar'

/**
 * The Day calendar (ADR 0025, "The calendar"): the Puzzle of the Day is
 * the ordinal day-of-year of the device's UTC clock — Jan 1 offers Day
 * Maze 1; Feb 29 and non-leap Mar 1 both offer Maze 60; Dec 31 offers
 * Maze 365, except in leap years, when it offers Maze 366. The day
 * boundary is UTC midnight, the same instant for every player
 * worldwide. The date label is a fixed "15 June" style — never the
 * device locale. The clock reaches the app through this module's seam:
 * the functions take a Date (or a clock returning one), so tests drive
 * the calendar and the shipped app only ever reads the device clock.
 */

/** A UTC Date from calendar parts: tests speak in dates, never in locale strings. */
const utc = (year: number, month: number, day: number): Date => new Date(Date.UTC(year, month - 1, day))

describe('the UTC ordinal day-of-year', () => {
  it('numbers Jan 1 as day 1, every year', () => {
    for (const year of [1970, 1900, 2000, 2023, 2024, 2026, 2100]) {
      expect(dayOfYearUtc(utc(year, 1, 1)), `${year}-01-01`).toBe(1)
    }
  })

  it('pins the ADR’s leap-year map', () => {
    expect(dayOfYearUtc(utc(2024, 1, 1)), '2024-01-01').toBe(1)
    expect(dayOfYearUtc(utc(2024, 2, 29)), '2024-02-29').toBe(60)
    expect(dayOfYearUtc(utc(2023, 3, 1)), '2023-03-01 — the non-leap year offers the same Maze').toBe(60)
    expect(dayOfYearUtc(utc(2024, 12, 31)), '2024-12-31 — leap Dec 31 offers Maze 366').toBe(366)
    expect(dayOfYearUtc(utc(2023, 12, 31)), '2023-12-31 — a common year ends on 365').toBe(365)
  })

  it('offers the same Maze on leap Feb 29 and non-leap Mar 1', () => {
    expect(dayOfYearUtc(utc(2024, 2, 29))).toBe(dayOfYearUtc(utc(2023, 3, 1)))
  })

  it('keeps the century rule: a turn-of-century year is leap only when divisible by 400', () => {
    expect(dayOfYearUtc(utc(2000, 12, 31)), '2000 is leap (÷400)').toBe(366)
    expect(dayOfYearUtc(utc(1900, 12, 31)), '1900 is common (÷100, not ÷400)').toBe(365)
  })

  it('counts each year out exactly: 366 days in a leap year, 365 in a common one, +1 per day', () => {
    for (const year of [2023, 2024]) {
      const expected = dayOfYearUtc(utc(year, 12, 31))
      let previous = 0
      for (let day = 1; day <= expected; day++) {
        const reading = dayOfYearUtc(new Date(Date.UTC(year, 0, day)))
        expect(reading, `${year} day ${day}`).toBe(previous + 1)
        previous = reading
      }
      expect(previous, `${year} ends on`).toBe(expected)
    }
  })

  it('reads the UTC fields only — the hour of the UTC day cannot leak in', () => {
    // The same UTC calendar date at its last and first instants: the
    // ordinal answers from the date, not from elapsed milliseconds.
    expect(dayOfYearUtc(new Date('2026-06-15T00:00:00Z'))).toBe(166)
    expect(dayOfYearUtc(new Date('2026-06-15T23:59:59.999Z'))).toBe(166)
    expect(dayOfYearUtc(new Date('2026-06-16T00:00:00Z'))).toBe(167)
  })
})

describe('the fixed date label (“15 June”, never the locale)', () => {
  it('formats the UTC date as an unpadded day and a fixed English month name', () => {
    expect(formatDayDateUtc(utc(2026, 1, 1))).toBe('1 January')
    expect(formatDayDateUtc(utc(2024, 2, 29))).toBe('29 February')
    expect(formatDayDateUtc(utc(2026, 6, 15))).toBe('15 June')
    expect(formatDayDateUtc(utc(2026, 9, 9))).toBe('9 September')
    expect(formatDayDateUtc(utc(2023, 12, 31))).toBe('31 December')
  })

  it('is the same label whatever the device locale or timezone', () => {
    // The ADR's Share example: “Puzzle of the Day #166 (15 June)”.
    // Pinned as exact strings, so no environment's Intl can rewrite it;
    // the label reads the UTC fields, so an offset that lands on the
    // same UTC calendar date cannot rewrite it either.
    expect(formatDayDateUtc(new Date('2026-06-15T12:00:00Z'))).toBe('15 June')
    expect(formatDayDateUtc(new Date('2026-06-15T00:30:00-05:00'))).toBe('15 June')
    expect(formatDayDateUtc(new Date('2026-06-15T23:59:59+01:00'))).toBe('15 June')
  })
})

describe('the clock seam', () => {
  it('reads the device clock as a Date', () => {
    expect(utcClock()).toBeInstanceOf(Date)
  })

  it('takes any injected clock — tests drive the date', () => {
    const clock: UtcClock = () => utc(2026, 6, 15)
    expect(dayOfYearUtc(clock())).toBe(166)
    expect(formatDayDateUtc(clock())).toBe('15 June')
  })
})
