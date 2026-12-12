# Device progress lives under one versioned key behind an injected adapter

A player's per-Maze Bests — best Stars (the maximum ever) and best Solve Time (the minimum ever) — are stored on the device as one JSON payload under the single storage key `ringmaze.progress.v1`, read and written through a `ProgressAdapter` (a dumb string-in/string-out seam) injected into the Session layer's `ProgressStore`. All the rules live headless: the payload's version, the shape validation, the max/min merge that never regresses a Best, and the reset on unknown or corrupt data. The browser hands in a localStorage wrapper from the presentation layer; tests use an in-memory adapter.

A Maze's key inside the payload is `<tier>:<number>` (GLOSSARY: Maze numbering is positional within its Tier). **Amended by ADR 0020:** the key was `<tier>:<seed>` while the seed was the Maze's definition; since a Maze file is the definition, a Maze's identity is its Tier and number — its path — and the storage version bumped to 4 for the change. The checked-in pars of the played set live beside the files (`src/content/played-mazes.ts`, assembled from `src/content/played-set.ts`) and a test pins each against a fresh solve of its file, so the stored Bests always compare against the pars the Maze actually ships with.

## Considered Options

- Raw localStorage calls from the screens: every rule (versions, merges, corruption) would leak into the presentation, and the Session could not be tested headlessly. Rejected by the spec ("Storage is accessed through an adapter injected into the Session").
- One storage key per Maze: a version bump would strand per-Maze keys in place, and shape changes would need per-key migrations. One versioned payload resets as a whole instead. Rejected.
- Keying Bests by curated list position (Tier and number): under the seeded pipeline, re-curation shifts numbers, so a Best earned on one Maze would silently attach to another. Rejected then; **reversed by ADR 0020**, where the number is the Maze file's own line and its path, not a list position.
- Sanitising partially corrupt payloads entry by entry: adopted for per-entry values (an implausible entry is dropped, its Maze simply has no Best yet), while a payload with the wrong version or wrong shape resets wholly — "unknown or corrupt data resets to defaults rather than crashing".

## Consequences

- A change to the payload's shape must bump `PROGRESS_STORAGE_VERSION` **and** the key's version segment; old data is then ignored wholesale rather than misread. In particular, a generator change that alters versioned output is such a change: Bests earned on the old Maze must never masquerade as the new Maze's (ADR 0002).
- A persistence failure (quota, private mode) is swallowed: the running session keeps its Bests in memory; the next successful write persists them.
- Later screens (the gallery, settings' reset-progress) reuse the same `ProgressStore` over the same adapter, so there is exactly one owner of the stored shape.
