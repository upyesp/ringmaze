# Unlocks are the stored Bests, not a second copy of them

A Maze unlocks when the previous one has at least one Star, and the first Maze is always unlocked. The gallery derives unlock state, on every render, from the same stored Bests that ADR 0006 already persists: Maze n + 1 is unlocked exactly when Maze n's best Stars in the `ProgressStore` are at least one. Nothing about unlocks is written, versioned or migrated separately — the rule is a pure function in the Session layer (`src/session/gallery.ts`), and the only writable state behind it remains the versioned bests payload. Resetting progress (which clears the payload) therefore re-locks the gallery coherently in the same stroke.

## Considered Options

- A stored `unlocked: string[]` (or boolean map) next to the Bests: one more field to version, migrate and keep consistent. Every way it can drift from the Bests is a bug the spec has already ruled out ("Maze n + 1 unlocks when Maze n has at least one Star") — the unlock set is always computable from data that is already stored. Rejected.
- Storing only a high-water mark (the highest Maze index reached): replays are unlimited and Tiers interleave in storage keys; the mark would need the same corruption handling as the Bests while answering a question the Bests already answer. Rejected.
- Computing unlock state in the gallery's DOM screen: presentation would decide a rule, and headless tests could not pin it. Adopted instead: the rule lives with the other progression rules in the Session layer, and the screen renders it (spec: "The Session is the single place rules live").

## Consequences

- The v1 payload needs no extension for unlocks, so `PROGRESS_STORAGE_VERSION` and the key stay as ADR 0006 fixed them; a shape-incompatible future extension is what would bump them.
- "Solved state and unlocks persist across reloads" is one mechanism, not two: the payload read at boot yields both the cards' Bests and their lock states.
- Tickets that read the same store (the Timer ticket's data, the Hints ticket) keep the adapter seam unchanged; unlocks add nothing to read.
- If progression ever gains a rule that is *not* a function of Bests (time-limited events, purchases), this ADR is the one to revisit: such state cannot stay derived and would need its own versioned storage.
