/**
 * The played content's raw texts, bundled at build time: every Maze file
 * under `mazes/`, read as text (ADR 0020 — a file is the definition of
 * its Maze). `import.meta.glob` with `?raw` inlines the files into the
 * bundle, so the game never fetches content at runtime and plays
 * offline.
 *
 * This is the only Vite-specific piece of the played content; the
 * assembly it feeds lives in `played-set.ts`, so non-bundler callers
 * (the end-to-end tests) can hand it the same texts read from disk.
 *
 * The Day collection's files (ADR 0025) live beside the Tiers under
 * `mazes/day/` but do not join the bundle here yet: the played set's
 * assembly is the curated sixty (ticket #77 wires the Day registry and
 * its data into the bundle).
 */
export const MAZE_TEXTS: Readonly<Record<string, string>> = import.meta.glob(
  ['./mazes/**/*.maze', '!./mazes/day/**'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>
