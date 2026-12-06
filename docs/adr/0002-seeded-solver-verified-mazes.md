# Seeded, solver-verified generated Mazes

We want many Mazes with stable previews, Pars and best times without hand-building each one. Mazes are generated from named seeds; a curated list of thirty seeds (three Tiers of ten) is verified by a solver, whose optimal route also supplies each Maze's Pars and its Hints. The same seed always yields the same Maze, so content is reproducible and scores stay comparable.

## Considered Options

- Hand-designed Mazes: highest quality per Maze, but far too slow to produce thirty. May return later as an additional source.
- Random Mazes, different every time: previews, Pars and best times could not be stable. Rejected.

## Consequences

- Seeds are content. A change to the generator must come with a generator version, so existing seeds keep producing the Mazes players have already scored on.
- A Maze that the solver cannot solve is discarded at generation time, never shipped.
