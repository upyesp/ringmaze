import { MAZE_TEXTS } from './maze-texts'
import { buildPlayedSet } from './played-set'

/**
 * The played set as the game sees it (ADR 0020): the Maze files bundled
 * into the app, assembled by the shared, bundler-free builder in
 * `played-set.ts`.
 */
const played = buildPlayedSet(MAZE_TEXTS)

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
