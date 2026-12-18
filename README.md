# Ring Maze

Ring Maze is a portrait puzzle game in which the player rotates two concentric ring
mazes to guide a ball from the top of the screen to the centre. Built with Vite,
TypeScript (strict) and Phaser 4 with Matter.js physics.

Play: **https://upyesp.github.io/ringmaze/** (deployed from `main` by GitHub
Actions).

## Development

Requires [pnpm](https://pnpm.io).

```sh
pnpm install   # install with the committed lockfile
pnpm dev       # dev server
pnpm build     # type-check, then build to dist/
pnpm test      # unit tests (Vitest)
pnpm smoke     # Playwright smoke check against the built app
pnpm mazes:transcribe  # regenerate the Maze files from the generator
pnpm curation  # authoring aid: find and verify candidate seeds per Tier
```

Each shipped Maze is defined by a Maze file under `src/content/mazes/`
(`<tier>/<number>.maze`) — a short, human-readable text placement of
every Gate, Paddle, Trap, Blocker, Pocket and Jump (ADR 0020; the language
is specified in `docs/maze-language.md`). The Day collection lives
alongside them at `day/<001-366>.maze`: one Puzzle of the Day per
day-of-year (ADR 0025). The game bundles those files
and builds each Maze by parsing its own, never by generating content at
runtime.

`pnpm mazes:transcribe` is the authoring command behind that content: it
runs the generator, places every element on the whole-degree grid, asks
the solver to verify each result, nudges a placement by a degree where
needed, and writes the files (idempotent: re-running rewrites nothing).
It also emits the run's Pars and Routes as checked-in data, so
transcribing a Maze is also curating it. `pnpm curation` remains the
seed-choosing aid for a Tier that needs new candidates.

The build is self-contained (relative base path), so it works from the GitHub
Pages sub-path as well as any static host.

## Deployment

On every push to `main` the Pages workflow installs with the frozen lockfile,
builds, smoke-checks the bundle and uploads only `dist/` to GitHub Pages.
Pull requests run the unit tests and the smoke check in CI; content-path
changes additionally re-solve a canary slice of the Day collection, and a
nightly workflow (03:17 UTC) re-solves all 366 on arm64, checking every
checked-in par and Route.

The service worker is generated at build time (Workbox via vite-plugin-pwa):
it precaches the whole build and updates automatically, so the installed app
keeps working fully offline.

## Design record

- [`GLOSSARY.md`](./GLOSSARY.md) — the game's vocabulary.
- [`docs/adr/`](./docs/adr/) — architecture decision records.
