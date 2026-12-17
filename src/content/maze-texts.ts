/**
 * The played content's raw texts, bundled at build time: every Maze file
 * under `mazes/`, read as text (ADR 0020 — a file is the definition of
 * its Maze). `import.meta.glob` with `?raw` inlines the files into the
 * bundle, so the game never fetches content at runtime and plays
 * offline.
 *
 * This is the only Vite-specific piece of the played content; the
 * assemblies it feeds live in `played-set.ts` (the curated sixty) and
 * `day-registry.ts` (the Day collection, ADR 0025), so non-bundler
 * callers (the end-to-end tests) can hand them the same texts read from
 * disk. The two collections are read apart by path — `mazes/day/` is
 * the Day collection's home — and each builder pins its own
 * completeness, so a file in the wrong group is a launch error, not a
 * silent miscount.
 */
export const MAZE_TEXTS: Readonly<Record<string, string>> = import.meta.glob(
  './mazes/**/*.maze',
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

/** The Day collection's path prefix — the seam the two groups split on. */
const isDayText = ([path]: readonly [string, string]): boolean => path.startsWith('./mazes/day/')

/** The story sixty's texts (ADR 0020): what the played set assembles. */
export const TIER_MAZE_TEXTS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(MAZE_TEXTS).filter((entry) => !isDayText(entry)),
)

/** The Day collection's texts (ADR 0025): what the Day registry assembles. */
export const DAY_MAZE_TEXTS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(MAZE_TEXTS).filter(isDayText),
)
