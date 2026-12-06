# The generator's randomness: xmur3 and mulberry32

Mazes are generated from named seeds (ADR 0002), so the generator needs a random source that yields the same sequence for the same seed on every machine, engine and run. We hash the seed string with xmur3 and feed the hash into mulberry32, both re-implemented in full in `src/content/rng.ts`: about forty lines of arithmetic on values JavaScript specifies exactly (32-bit integer operations through `Math.imul`, IEEE-754 doubles), with no dependency and no platform variation to hedge against.

## Considered Options

- `Math.random()`: not seedable. Rejected.
- A cryptographic hash of `seed + counter` for every draw: deterministic and portable, but asynchronous in the browser or a dependency, and far slower than a Maze needs. Rejected.
- A library (seedrandom and the like): every Maze ever shipped would depend on a third party's exact output. Rejected; the same algorithms are public domain and small enough to own.

## Consequences

- The algorithm, and the order and number of draws the generator makes, are part of a generator version: changing either changes Mazes players have scored on, so it needs a new version with the old one kept.
- The algorithm's name is recorded as `RNG_ALGORITHM` in code, and golden tests pin version 1's output.
