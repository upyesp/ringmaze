# Seeded, solver-verified generated Mazes

We want many Mazes with stable previews, Pars and best times without hand-building each one. Mazes are generated from named seeds; a curated list of thirty seeds (three Tiers of ten) is verified by a solver, whose optimal route also supplies each Maze's Pars and its Hints. The same seed always yields the same Maze, so content is reproducible and scores stay comparable.

## Considered Options

- Hand-designed Mazes: highest quality per Maze, but far too slow to produce thirty. May return later as an additional source.
- Random Mazes, different every time: previews, Pars and best times could not be stable. Rejected.

## Consequences

- Seeds are content. A change to the generator must come with a generator version, so existing seeds keep producing the Mazes players have already scored on.
- A Maze that the solver cannot solve is discarded at generation time, never shipped.

## Amendment — 2026-12-06: Routes are checked in as content

The solver takes seconds of headless simulation per Maze (validating up
to 48 candidate routes through the physics), so neither the game's
start-up nor a first Hint can afford to re-solve. Following the same
decision that checked the Pars in (#8), the played Mazes' Routes travel
with the seeds as checked-in content data, pinned by a content test
that replays a fresh solve against every checked-in step. The solver
remains the only source of Routes; nothing at runtime re-solves, and a
generator change that shifts seeded output re-runs curation and
re-checks the Routes in, exactly like the Pars.
