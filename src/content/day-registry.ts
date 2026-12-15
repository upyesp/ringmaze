import { dayOfYearUtc } from './day-calendar'
import { dayKey, DAY_NUMBERS, dayOfKey } from './day-identity'
import { DAY_PARS, DAY_ROUTES, type DayPars } from './day-set'
import { parseMazeFile, type DayMazeFile, type MazeFile } from './maze-file'
import type { MazeModel } from './maze'
import type { Route } from './solver'

/**
 * The Day registry (ADR 0025): the assembly that joins the Day
 * collection to the game, beside the played set (`played-set.ts`) but
 * never inside it. It answers a day number — or a `day:NNN` progress
 * key — with the Day Maze built from its shipped file, and the pars and
 * Route checked in under that same key (`day-set.ts`, keyed exactly as
 * the session layer persists day progress). "Today" comes from the UTC
 * calendar (`day-calendar.ts`); there is no server and no override.
 *
 * Like `played-set.ts`, this module is the pure, bundler-free
 * assembly: the browser hands it the texts from its bundle
 * (`maze-texts.ts`); the tests hand it the same files read from disk.
 * A Day Maze is not progression content (ADR 0025): it belongs to no
 * Tier, and the played set refuses a Day file outright, so nothing
 * here can leak into the Gallery's progression, the Demo reel or the
 * Template candidates.
 */

/** One Day Maze of the registry: its day, its file-built Maze, and its checked-in data. */
export interface DayMaze {
  /** The ordinal day-of-year this Maze answers (1…366, ADR 0025). */
  readonly day: number
  /** The Maze, built from its file (ADR 0020: the file is the definition). */
  readonly maze: MazeModel
  /** The checked-in pars (Warm-Up's rules; a Day Maze carries no Timer to derive). */
  readonly pars: DayPars
  /** The checked-in Route — the content that supplies the Maze's Hints; never re-solved. */
  readonly route: Route
}

/** The Day collection as the game sees it: lookups by day, by key, and by the UTC calendar. */
export interface DayRegistry {
  /**
   * Today's Puzzle of the Day: the Day Maze the UTC calendar offers.
   * Callers read the clock once (`day-calendar.ts`'s {@link utcClock}
   * or a test's injected clock) and hand the Date in, so one instant
   * answers both the Maze and the date label.
   */
  readonly puzzleOfDay: (date: Date) => DayMaze
  /** The Day Maze for an ordinal day number; throws outside 1…366. */
  readonly dayMazeFor: (day: number) => DayMaze
  /** The file for a Day Maze; every Day Maze ships as one. */
  readonly dayFileFor: (day: number) => MazeFile
  /** The Day Maze a `day:NNN` key names; throws on any other key. */
  readonly dayMazeOfKey: (key: string) => DayMaze
  /** All 366, in day order. Deterministic: the same list every call. */
  readonly dayMazes: () => DayMaze[]
}

/**
 * Build the Day registry from the Day files' raw texts. Throws unless
 * exactly the collection ships: one file per ordinal day, each
 * declaring itself a Day Maze, with checked-in pars and a Route under
 * its `day:NNN` key.
 */
export function buildDayRegistry(mazeTexts: Readonly<Record<string, string>>): DayRegistry {
  /** Every Day file, parsed once, keyed by the day its own `maze` line declares. */
  const FILES: ReadonlyMap<number, MazeFile> = new Map(
    Object.values(mazeTexts).map((text) => {
      const file = parseMazeFile(text)
      // A Day file is the only kind here: the group is split by path at
      // the bundle seam, and a Tier file landing in it is a wiring bug
      // to name, not a mystery to count.
      if (file.meta.collection === undefined) {
        throw new Error(
          `${file.meta.tier}:${file.meta.number} is a Tier file — the Day registry is the Day collection only (ADR 0025)`,
        )
      }
      return [(file as DayMazeFile).meta.number, file]
    }),
  )

  const missing = DAY_NUMBERS.filter((day) => !FILES.has(day))
  if (missing.length > 0) {
    throw new Error(
      `expected ${DAY_NUMBERS.length} Day files, found ${FILES.size} — every Day Maze ships as a file (missing: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''})`,
    )
  }

  /**
   * The registry's entries, built once, keyed by day number: the pars
   * and Route are the checked-in transcription data (never re-solved at
   * runtime — the solver's ball dynamics drift across CPU
   * architectures, and every player must be scored the same, ADR 0025).
   */
  const ENTRIES: ReadonlyMap<number, DayMaze> = new Map(
    DAY_NUMBERS.map((day) => {
      const key = dayKey(day)
      const pars = DAY_PARS.get(key)
      const route = DAY_ROUTES.get(key)
      if (pars === undefined || route === undefined) {
        throw new Error(`no checked-in pars or Route for ${key} — the transcription data must cover the collection`)
      }
      const file = FILES.get(day) as DayMazeFile
      return [day, { day, maze: file.maze, pars, route }]
    }),
  )

  const inCollection = (day: number): boolean => Number.isInteger(day) && day >= 1 && day <= DAY_NUMBERS.length

  const dayFileFor = (day: number): MazeFile => {
    if (!inCollection(day)) {
      throw new Error(`no Day Maze for ${day} — the collection answers 1…${DAY_NUMBERS.length} (ADR 0025)`)
    }
    return FILES.get(day) as DayMazeFile
  }

  const dayMazeFor = (day: number): DayMaze => {
    if (!inCollection(day)) {
      throw new Error(`no Day Maze for ${day} — the collection answers 1…${DAY_NUMBERS.length} (ADR 0025)`)
    }
    return ENTRIES.get(day) as DayMaze
  }

  const dayMazeOfKey = (key: string): DayMaze => {
    const day = dayOfKey(key)
    if (day === undefined) {
      throw new Error(`"${key}" is not a Day key — day progress is keyed day:NNN, three digits (ADR 0025)`)
    }
    return dayMazeFor(day)
  }

  const dayMazes = (): DayMaze[] => DAY_NUMBERS.map((day) => ENTRIES.get(day) as DayMaze)
  const puzzleOfDay = (date: Date): DayMaze => dayMazeFor(dayOfYearUtc(date))

  return { puzzleOfDay, dayMazeFor, dayFileFor, dayMazeOfKey, dayMazes }
}
