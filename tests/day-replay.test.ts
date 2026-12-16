import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DAY_PARS, DAY_ROUTES } from '../src/content/day-set'
import { DAY_COUNT, DAY_NUMBERS, dayKey } from '../src/content/day-identity'
import { loadMazeFile, type MazeFile } from '../src/content/maze-file'
import { verifyMaze } from '../src/content/verify'
import { expectParsMatch, expectRouteMatches } from './helpers/day-pins'

/**
 * The scheduled full-Day replay (ADR 0025's nightly guard): every one
 * of the 366 Day Mazes fresh-solved against its checked-in pars and
 * Route, at the same pins the PR canary applies
 * (tests/content-day.test.ts, tests/helpers/day-pins.ts). The whole
 * collection costs ~12 minutes to re-solve — 732 fresh solves, minutes
 * the PR job must not spend — so PR tests run the twenty-day canary
 * only, and this file joins the suite only behind the gate below. The
 * Day replay workflow (.github/workflows/day-replay.yml) sets the gate
 * for its runs, where the sixty story Mazes' replay (played-replay.test.ts) and every
 * other pin ride along in the same `pnpm test`. Locally:
 *
 *   DAY_REPLAY_FULL=1 pnpm exec vitest run tests/day-replay.test.ts
 */

const FULL_REPLAY = process.env.DAY_REPLAY_FULL === '1'
const describeFull = FULL_REPLAY ? describe : describe.skip

const DAY_DIR = new URL('../src/content/mazes/day/', import.meta.url)

/** Every day file, parsed once: keyed by its day number. */
const files: ReadonlyMap<number, MazeFile> = new Map(
  readdirSync(DAY_DIR).map((name) => {
    const file = loadMazeFile(readFileSync(new URL(name, DAY_DIR), 'utf8'))
    return [file.meta.number, file]
  }),
)

/** 366 = 6 × 61: each chunk is one test, so a drift is reported with its range. */
const CHUNK = 61
const CHUNKS: readonly (readonly [number, number])[] = Array.from(
  { length: DAY_COUNT / CHUNK },
  (_, index) => [index * CHUNK + 1, (index + 1) * CHUNK] as const,
)

/**
 * Twenty canary days re-solve in ~30 s (PR budget: 10 min), so a chunk
 * of 61 days gets the same order of headroom: a quarter hour.
 */
const CHUNK_MS = 900_000

describeFull('the full Day replay (ADR 0025: every day, nightly)', () => {
  for (const [first, last] of CHUNKS) {
    const days = DAY_NUMBERS.filter((day) => day >= first && day <= last)

    it(
      `fresh-solves days ${first}–${last} with exactly their checked-in pars`,
      { timeout: CHUNK_MS },
      () => {
        for (const day of days) {
          const key = dayKey(day)
          const verdict = verifyMaze(files.get(day)!.maze, key, 'warm-up')
          expect(verdict, `${key} must still solve`).not.toBeNull()
          expectParsMatch(key, DAY_PARS.get(key)!, verdict!.pars)
        }
      },
    )

    it(
      `reproduces days ${first}–${last}' Routes exactly as a fresh solve produces them`,
      { timeout: CHUNK_MS },
      () => {
        for (const day of days) {
          const key = dayKey(day)
          const verdict = verifyMaze(files.get(day)!.maze, key, 'warm-up')
          expect(verdict, `${key} must still solve`).not.toBeNull()
          expectRouteMatches(key, DAY_ROUTES.get(key)!, verdict!.route)
        }
      },
    )
  }
})
