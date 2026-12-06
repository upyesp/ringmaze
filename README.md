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
pnpm curation  # find and verify candidate seeds per Tier (curated list output)
```

`pnpm curation` runs the content pipeline's curation flow: it iterates
candidate seeds per Tier in order, keeps the first ten that satisfy the
Tier's rules (solvable, no straight drop, Traps never on the only route,
Pars within the band) and reports the accepted Mazes with their solver
routes — the output is the curated seed list in `src/content/`.

The build is self-contained (relative base path), so it works from the GitHub
Pages sub-path as well as any static host.

## Deployment

On every push to `main` the Pages workflow installs with the frozen lockfile,
builds, smoke-checks the bundle and uploads only `dist/` to GitHub Pages.
Pull requests run the unit tests and the smoke check in CI.

The service worker is generated at build time (Workbox via vite-plugin-pwa):
it precaches the whole build and updates automatically, so the installed app
keeps working fully offline.

## Design record

- [`GLOSSARY.md`](./GLOSSARY.md) — the game's vocabulary.
- [`docs/adr/`](./docs/adr/) — architecture decision records.
