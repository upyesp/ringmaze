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
 */
export const MAZE_TEXTS: Readonly<Record<string, string>> = import.meta.glob(
  './mazes/**/*.maze',
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>
