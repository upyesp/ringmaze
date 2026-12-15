import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DAY_COUNT, dayKey } from '../src/content/day-identity'
import { DAY_PARS, DAY_ROUTES } from '../src/content/day-set'
import { buildDayRegistry } from '../src/content/day-registry'
import { buildPlayedSet } from '../src/content/played-set'

/**
 * The Day registry (ADR 0025): the played-set assembly learns the Day
 * collection. The registry answers a day number — or a `day:NNN`
 * progress key — with the Day Maze built from its shipped file, the
 * pars and Route checked in under that same key (`day-set.ts`), and
 * "today" by the UTC calendar (`day-calendar.ts`). The Day Mazes are
 * not progression content: the played set itself refuses a Day file,
 * so the sixty stay the Gallery's progression and the Demo reel's
 * source, and a Day Maze can never enter a Tier.
 *
 * Like `played-set.ts`, the registry is bundler-free: these tests hand
 * it the very files the app inlines, read from disk.
 */

const DAY_DIR = new URL('../src/content/mazes/day/', import.meta.url)

/** Every Day file's text, keyed the way the bundle keys it. */
const dayTexts: Record<string, string> = Object.fromEntries(
  readdirSync(DAY_DIR).map((name) => [`./mazes/day/${name}`, readFileSync(new URL(name, DAY_DIR), 'utf8')]),
)

/** One shipped Tier file's text, for the boundary tests. */
const tierText = (tier: string, file: string): string =>
  readFileSync(new URL(`../src/content/mazes/${tier}/${file}`, import.meta.url), 'utf8')

/** The sixty story texts, keyed the way the bundle keys them. */
const tierTexts: Record<string, string> = Object.fromEntries(
  (['warm-up', 'traps', 'against-the-clock', 'dense', 'ramps', 'black-hole'] as const).flatMap((tier) =>
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((number) => [
      `./mazes/${tier}/${String(number).padStart(2, '0')}.maze`,
      tierText(tier, `${String(number).padStart(2, '0')}.maze`),
    ]),
  ),
)

/** A UTC Date from calendar parts. */
const utc = (year: number, month: number, day: number): Date => new Date(Date.UTC(year, month - 1, day))

describe('the Day registry', () => {
  const registry = buildDayRegistry(dayTexts)

  it('ships all 366 Day Mazes, one per ordinal day, in day order', () => {
    const all = registry.dayMazes()
    expect(all).toHaveLength(DAY_COUNT)
    all.forEach((entry, index) => {
      expect(entry.day, `registry position ${index}`).toBe(index + 1)
    })
  })

  it('answers a day number with its Maze, its checked-in pars and its checked-in Route', () => {
    for (const day of [1, 20, 60, 166, 366]) {
      const entry = registry.dayMazeFor(day)
      // One parse per Day Maze: the entry's model is its file's model.
      expect(entry.maze, `day ${day}`).toBe(registry.dayFileFor(day).maze)
      // The pars and Route are the checked-in transcription data,
      // resolved under the same day:NNN key the progress keys use.
      expect(entry.pars, `day ${day} pars`).toBe(DAY_PARS.get(dayKey(day)))
      expect(entry.route, `day ${day} route`).toBe(DAY_ROUTES.get(dayKey(day)))
    }
  })

  it('carries checked-in pars and a Route for every one of the 366', () => {
    for (const entry of registry.dayMazes()) {
      expect(entry.pars, `day ${entry.day} pars`).toBeDefined()
      expect(entry.route.steps.length, `day ${entry.day} route`).toBeGreaterThan(0)
    }
  })

  it('parses each Day file once — the registry hands out the same Maze and file every time', () => {
    expect(registry.dayFileFor(5), 'the file').toBe(registry.dayFileFor(5))
    expect(registry.dayMazeFor(5), 'the entry').toBe(registry.dayMazeFor(5))
  })

  it('looks a day:NNN progress key up', () => {
    expect(registry.dayMazeOfKey('day:001')?.day).toBe(1)
    expect(registry.dayMazeOfKey('day:042')?.day).toBe(42)
    expect(registry.dayMazeOfKey('day:366')?.day).toBe(366)
  })

  it('refuses a key that is not a Day key', () => {
    expect(() => registry.dayMazeOfKey('warm-up:1')).toThrow(/day:NNN/)
    expect(() => registry.dayMazeOfKey('day:42')).toThrow(/day:NNN/)
  })

  it('refuses a well-formed Day key outside the collection with the range, not the key shape', () => {
    // "day:999" parses as a key — the failure is that day 999 does not
    // exist, so the error names the collection's range.
    expect(() => registry.dayMazeOfKey('day:999')).toThrow(/1…366/)
  })

  it('refuses a day number outside the collection', () => {
    for (const day of [0, -3, 367, 1000]) {
      expect(() => registry.dayMazeFor(day), `day ${day}`).toThrow(/1…366/)
    }
  })

  it('offers today’s Puzzle of the Day by the UTC calendar', () => {
    // Leap Feb 29 and non-leap Mar 1 both offer Maze 60 — the same Maze.
    expect(registry.puzzleOfDay(utc(2024, 2, 29)).day).toBe(60)
    expect(registry.puzzleOfDay(utc(2023, 3, 1)).day).toBe(60)
    expect(registry.puzzleOfDay(utc(2024, 2, 29))).toBe(registry.puzzleOfDay(utc(2023, 3, 1)))
    // The year's ends: Maze 366 in a leap year, Maze 365 in a common one.
    expect(registry.puzzleOfDay(utc(2024, 12, 31)).day).toBe(366)
    expect(registry.puzzleOfDay(utc(2023, 12, 31)).day).toBe(365)
    // And the year's start.
    expect(registry.puzzleOfDay(utc(2024, 1, 1)).day).toBe(1)
  })

  it('is complete — a missing Day file is a launch error, not a bare day', () => {
    const { './mazes/day/250.maze': _dropped, ...lacking } = dayTexts
    expect(() => buildDayRegistry(lacking)).toThrow(/365/)
  })

  it('is the Day collection only — a Tier file in the group is refused', () => {
    const stray = { ...dayTexts, './mazes/warm-up/01.maze': tierText('warm-up', '01.maze') }
    expect(() => buildDayRegistry(stray)).toThrow(/Tier/)
  })
})

describe('the boundary between the collections', () => {
  it('refuses a Day file in the played set — Day Mazes are never progression content (ADR 0025)', () => {
    // One Day text among the sixty: the refusal names the real cause,
    // instead of the count check's "found 61".
    const sixtyPlusOne = { ...tierTexts, './mazes/day/166.maze': dayTexts['./mazes/day/166.maze']! }
    expect(() => buildPlayedSet(sixtyPlusOne)).toThrow(/Day Maze/)
    expect(() => buildPlayedSet({ './mazes/day/166.maze': dayTexts['./mazes/day/166.maze']! })).toThrow(/Day Maze/)
  })
})
