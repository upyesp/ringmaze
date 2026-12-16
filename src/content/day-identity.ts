import type { MazeCollection } from './maze-file'

/**
 * The Day collection's identity rules (ADR 0025): how a day number
 * becomes its seed, its file, its storage key and its file header. One
 * place, so the generator script, the transcription pipeline, the
 * content tests and (in later tickets) the registry and the progress
 * keys all name a Day Maze identically.
 *
 * The collection is 366 Mazes, one per ordinal day-of-year — Maze 366
 * exists for leap-year Dec 31 and is otherwise unplayed (ADR 0025). The
 * naming is zero-padded throughout: seed `daily-001`, file `001.maze`,
 * key `day:001`, so the collection sorts and reads as the calendar it
 * is.
 */

/** The collection's size: every ordinal day-of-year, leap years included. */
export const DAY_COUNT = 366

/** Every day number of the collection, 1…366. */
export const DAY_NUMBERS: readonly number[] = Array.from({ length: DAY_COUNT }, (_, index) => index + 1)

/**
 * Whether a number names a day the collection answers: a whole number
 * in 1…366 (ADR 0025). The one validation of the range — the registry's
 * day lookups, the progress store's day readers and the generator's
 * --from/--to all refuse through it, so the collection answers the same
 * days everywhere.
 */
export const isDayNumber = (day: number): boolean => Number.isInteger(day) && day >= 1 && day <= DAY_COUNT

/** A day number padded to the collection's three-digit form. */
export const dayPad = (number: number): string => String(number).padStart(3, '0')

/** The deterministic named seed a Day Maze is generated once from. */
export const daySeed = (number: number): string => `daily-${dayPad(number)}`

/** The Maze-file name of a day: `001.maze` … `366.maze`. */
export const dayFileName = (number: number): string => `${dayPad(number)}.maze`

/**
 * The Day Maze's storage/registry key (ADR 0025: `day:NNN`), the key
 * the checked-in pars and Routes are transcribed under and the key the
 * session layer persists day progress with.
 */
export const dayKey = (number: number): string => `day:${dayPad(number)}`

/** The day number a `day:NNN` key carries; undefined for any other key. */
export const dayOfKey = (key: string): number | undefined => {
  const match = key.match(/^day:(\d{3})$/)
  return match === null ? undefined : Number(match[1])
}

/** The file header's provenance line: the seed and generator that made the file. */
export const dayProvenanceLine = (number: number, generatorVersion: number): string =>
  `# Day Maze ${number} · Puzzle of the Day · transcribed from seed "${daySeed(number)}" (generator v${generatorVersion})`

/** The collection word a Day file declares itself with. */
export const DAY_COLLECTION: MazeCollection = 'day'

/**
 * The Puzzle of the Day's label (ADR 0025): the game screen's title
 * while a Day Maze is open, the Gallery card's name, and the Share
 * text's name for the Maze. One constant, so the surfaces can never
 * disagree.
 */
export const DAY_MAZE_LABEL = 'Puzzle of the Day'
