# 0020. Maze files are the definitive content

Date: 2026-12-12

## Status

Accepted (decided in a design interview with the owner, 2026-12-12)

## Context

Every shipped Maze is produced at runtime by the seeded generator
(ADR 0002): content is a seed list, and `generateMaze(seed, tier, 4)`
rebuilds each Maze on every load. The generator is the only authoring
path, and its output is radians with full float precision — no human can
read, audit, or hand-edit a Maze. The next planned capability — players
creating, playing and sharing their own Mazes — needs Mazes that exist
as portable text. And the owner wants the shipped Mazes themselves to be
readable, checkable artefacts: the layout of a Maze should be something
a player (aged 10–90, non-technical) can open and understand.

The generator's output cannot simply be printed and re-read as the
definitive definition, because its angles are continuous samples:
re-parsing a rounded printout would produce a different Maze. A
transcription therefore has to commit to a placement grid, and the
pipeline must re-verify what lands on it.

## Decision

Each shipped Maze is defined by a checked-in **Maze file** — a short
text file in a purpose-built language (spec: `docs/maze-language.md`):

- One element per line, English words, whole degrees only:
  `gate rim at 93, span 21`, `paddle outer at 129`, `trap at 157, span 22`,
  `blocker at 20`, `pocket at 0`, `jump from 140 to 164`.
- Positions are degrees clockwise from 12 o'clock; clock-face hour
  words (`at 3 o'clock` = `at 90`) are accepted aliases.
- Files carry **placement**; the **shapes** (wall radii, Pocket lips,
  paddle spans, the Jump's ramp and rise) live once in the language's
  shared recipe. File + recipe together are definitive.
- Files are bundled into the app at build time; the site builds every
  Maze only by parsing its file (loader-only runtime — no runtime
  fetch, no runtime generation).
- The 60 shipped files were **transcribed** from the generator's Mazes:
  each element placed at the nearest whole degree (measured worst-case
  move 0.5°, against a 14-unit Ball and 36–88-unit gaps), with the
  Ramps' Jump pairs re-derived on the degree grid (cliff and landing
  rounded; ramp shape from the recipe; chasm width derived from the
  two file degrees). If the Solver rejects a transcription, the repair
  ladder is: nudge the offending elements by ±1° first; replace the
  Maze with a newly curated one only if nudging cannot save it.
- Pars and Routes stay **beside** the files as checked-in data, keyed
  `tier:number`, re-pinned by content tests that re-solve every file.
- The generator stays as the **authoring tool** that emits this
  language (`scripts/mazes-transcribe.ts` runs it — generator v4
  → quantise → verify → write files); it leaves the shipping path.
  The hand-made dev Maze (generator version 0) is untouched and stays
  out of the played set.
- Progress keys change from `tier:seed` to `tier:number` and the
  storage key bumps (`ringmaze.progress.v4`): bests earned on the old
  geometry must not masquerade as the new Mazes' (ADR 0006's rule).
  Stored progress resets by design.
- The model field `generatorVersion` becomes `contentVersion`: file
  Mazes carry the Maze-file language version (1); generator-produced
  Mazes (the authoring path) carry their generator version. Nothing
  keys physics or storage off it.
- A Trap is the Outer Ring's: the language has one trap form
  (`trap at D, span S`), because every Trap the recipe places sits on
  the Outer Ring's floor and turns with it. The inner walls carry none.
- Whole degrees move the *bands' edges* with them. The ADR-0015 bands
  and the rim's wall-piece ladder are the generator's continuous rules;
  a file's band is that band's whole-degree image, half a degree past
  each edge (the rim Gate band's ceiling is 23° = 88.31 units against
  the continuous 88; moat and Transfer bands likewise). The rim's
  wall-piece floor becomes that ladder's first rung minus one degree of
  arc at the rim's radius — 12.84 units, three times the ladder's last
  rung — and one file (Black Hole 1) uses it at 15.36 units. These
  images are one constant in `maze-file.ts`, not per-test tolerances.
- The loader is one function (`loadMazeFile(text)`) that believes the
  file's own `tier` and `maze` lines; serialization is a fixed point of
  parsing, pinned byte for byte across all 60 files. The resolver never
  receives a Tier it has to trust from outside the text.
- Assembly is split so the browser and the end-to-end tests build the
  played set through the same code: `played-set.ts` is pure (texts in,
  set out), `maze-texts.ts` is the only Vite-specific piece
  (`import.meta.glob` with `?raw`), and `e2e/played-content.ts` feeds
  the same builder the same files read from disk.

## Consequences

- A Maze's layout is reviewable in a text editor and diffable in a PR;
  content reviews read files, not seed lists.
- Every shipped Maze moves by at most ~1° per element (nudges excepted,
  each recorded in its file's header). Visually identical play; the
  Solver re-solved all 60 and the checked-in Pars and Routes are the
  files' own.
- The generator can no longer regenerate the shipped 60 — that is what
  "definitive" means. Seed names survive as header comments (provenance
  only). A future Maze is authored by generating, transcribing, solving
  and checking the file in.
- All players' stored progress resets when this ships (accepted; the
  alternative — keeping old bests against changed geometry — judges
  stars the geometry no longer matches).
- The format is deliberately ready for user-made Mazes: a pure
  text→model loader, a strict validator with plain-English errors, and
  a documented language. Sharing, editing and uploads are future work
  and out of scope here.
- The game's bundle no longer contains the generator: the runtime
  imports only frame constants from `generator.ts` (the Ball's radius,
  the fixed angles), and the build tree-shakes the rest — verified by
  grepping the built bundle for generator code when this shipped. The
  generator runs in the authoring CLIs only.
- Transcribing a Maze is also curating it: `pnpm mazes:transcribe`
  solves each file it writes and emits that run's Pars and Routes as
  content data, so "re-curation against the files" needs no separate
  pass. `scripts/curation.ts` stays as the seed-choosing authoring aid
  for a Tier that needs new candidates.

## Alternatives considered

- **Keep seeds as the runtime definition** (status quo): unreadable,
  unauditable, and it precludes the sharing feature.
- **JSON/YAML content**: machine-shaped, hostile to the audience; no
  comments; degrees would still need the recipe split decided here.
- **Decimal degrees everywhere**: fully exact transcription, but the
  files stop being whole-number readable — rejected for ~10⁻² rad of
  invisible precision.
- **Fetch files at runtime**: enables user sharing sooner, but adds a
  network failure mode to the offline PWA for zero benefit today.
- **Round the generator's sampled jumps directly**: drifts every tuned
  Ramp/Chasm span in all 10 Ramps Mazes — jumps are re-derived on the
  degree grid instead.
