import { buildDayRegistry } from './day-registry'
import { DAY_MAZE_TEXTS, TIER_MAZE_TEXTS } from './maze-texts'
import { buildPlayedSet } from './played-set'

/**
 * The played content as the game sees it: the Maze files bundled into
 * the app, assembled by the shared, bundler-free builders — the curated
 * sixty in `played-set.ts` and the Day collection in `day-registry.ts`
 * (ADR 0025). The two never mix: the played set refuses a Day file and
 * the registry refuses a Tier file, so a wiring mistake is a launch
 * error, not a Day Maze in a Tier.
 */
const played = buildPlayedSet(TIER_MAZE_TEXTS)
const days = buildDayRegistry(DAY_MAZE_TEXTS)

/** The curated entries, in progression order: Warm-Up 1–10, Traps … */
export const PLAYED_MAZES = played.PLAYED_MAZES
/** The Route checked in for a Maze. */
export const routeFor = played.routeFor
/** The file for a Maze; every played Maze ships as one. */
export const mazeFileFor = played.mazeFileFor
/** The played Mazes, each built from its Maze file. */
export const playedMazes = played.playedMazes
/** The first played Maze: where a fresh install begins. */
export const firstPlayedMaze = played.firstPlayedMaze
export type { PlayedMaze } from './played-set'

/** Today's Puzzle of the Day: the Day Maze the UTC calendar offers (ADR 0025). */
export const puzzleOfDay = days.puzzleOfDay
/** The Day Maze for an ordinal day number; throws outside 1…366. */
export const dayMazeFor = days.dayMazeFor
/** The file for a Day Maze; every Day Maze ships as one. */
export const dayFileFor = days.dayFileFor
/** The Day Maze a `day:NNN` key names; throws on any other key. */
export const dayMazeOfKey = days.dayMazeOfKey
/** All 366 Day Mazes, in day order. */
export const dayMazes = days.dayMazes
/** The Day registry as built: the content seam the session layer takes —
 * today's Maze by the clock's instant (ADR 0025). */
export const dayRegistry = days
export type { DayMaze } from './day-registry'
