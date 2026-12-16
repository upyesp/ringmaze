import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildDayRegistry, type DayRegistry } from '../src/content/day-registry'
import { buildPlayedSet, type PlayedSet } from '../src/content/played-set'

/**
 * The played content as the end-to-end tests see it.
 *
 * The game bundles its Maze files through Vite (`maze-texts.ts`,
 * import.meta.glob with ?raw); the Playwright test files are executed by
 * Node, which knows nothing of that transform. So the tests read the
 * very same files from disk and hand the texts to the same builder the
 * app uses (`buildPlayedSet`) — one assembly, two ways of finding the
 * bytes, so the tests can never drift from what the app ships.
 */
const MAZES_DIR = fileURLToPath(new URL('../src/content/mazes', import.meta.url))

/**
 * The texts keyed exactly as the bundle keys them (`./mazes/<group>/<file>`).
 * The Day collection (ADR 0025) is read apart by path, mirroring
 * `maze-texts.ts` — this file must not import that module, because it
 * would drag `import.meta.glob` into a plain Node process.
 */
const readMazeTexts = (group: 'tier' | 'day'): Record<string, string> => {
  const texts: Record<string, string> = {}
  for (const tier of readdirSync(MAZES_DIR, { withFileTypes: true })) {
    if (!tier.isDirectory()) {
      continue
    }
    const isDay = tier.name === 'day'
    if ((group === 'day') !== isDay) {
      continue
    }
    for (const entry of readdirSync(join(MAZES_DIR, tier.name))) {
      if (entry.endsWith('.maze')) {
        texts[`./mazes/${tier.name}/${entry}`] = readFileSync(join(MAZES_DIR, tier.name, entry), 'utf8')
      }
    }
  }
  return texts
}

let cached: PlayedSet | undefined

/** The played set, assembled once per test process. */
export const playedContent = (): PlayedSet => {
  cached ??= buildPlayedSet(readMazeTexts('tier'))
  return cached
}

let cachedDays: DayRegistry | undefined

/**
 * The Day collection (ADR 0025), assembled once per test process — the
 * same registry builder the app composes, over the same files read from
 * disk. The day e2e needs a Day Maze's checked-in Route to drive a real
 * solve (play-maze.ts replays content, never solves), and the app's
 * copy ships through Vite's `?raw` bundle, which Node cannot execute.
 */
export const dayContent = (): DayRegistry => {
  cachedDays ??= buildDayRegistry(readMazeTexts('day'))
  return cachedDays
}
