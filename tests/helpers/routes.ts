import { playedMazes } from '../../src/content/played-mazes'

/** One played-like entry: a curated key and a (reusable) Maze model. */
export type PlayedLike = ReturnType<typeof playedMazes>[number]

/**
 * The executable form of a verified route lives with the driver that
 * replays it (src/content/simulate.ts); re-exported here for the tests
 * that replay checked-in routes through the Session.
 */
export { planFromRoute } from '../../src/content/simulate'
