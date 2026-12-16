/**
 * The Day calendar (ADR 0025, "The calendar"): how the app turns the
 * device's UTC clock into the day number the Day collection answers
 * with, and into the fixed "15 June" date label the Gallery and the
 * Share show. There is no server — the boundary is UTC midnight, the
 * same instant for every player worldwide — and no override: the
 * shipped app reads only this clock, and tests drive the date by
 * handing these functions a Date (or a clock returning one; Playwright's
 * clock API drives the same `Date` the shipped clock reads).
 */

/** A clock reading a Date: the device clock, or a test's injected fake. */
export type UtcClock = () => Date

/** The shipped clock: the device's now, read as a Date. */
export const utcClock: UtcClock = () => new Date()

/** The fixed English month names of the "15 June" label (never the locale). */
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const

/** The UTC milliseconds of a Date's own calendar date at UTC midnight. */
const utcMidnightMs = (date: Date): number => Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())

/**
 * The ordinal day-of-year of a UTC date: Jan 1 is day 1; Feb 29 and
 * non-leap Mar 1 are both day 60; Dec 31 is day 365, or 366 in a leap
 * year. Reads the Date's UTC fields only, so no timezone can move the
 * day boundary.
 */
export const dayOfYearUtc = (date: Date): number => {
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 1)
  return (utcMidnightMs(date) - startOfYear) / 86_400_000 + 1
}

/**
 * The date label in the ADR's fixed "15 June" style: the UTC day of
 * month, unpadded, then the English month name — never the device
 * locale, so every player reads the same label for the same day.
 */
export const formatDayDateUtc = (date: Date): string =>
  `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`
