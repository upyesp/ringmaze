/**
 * The pipeline's seeded deterministic random source (spec: "Generator").
 *
 * Algorithm (recorded per ADR 0002's reproducibility requirement): the
 * seed string is hashed with xmur3 (a 32-bit string hash) and the hash
 * state feeds mulberry32, a small, fast, well-distributed 32-bit PRNG.
 * Both are public-domain (bryc/code/jsf and gist, widely reproduced);
 * they are re-implemented here in full so the pipeline depends on nothing
 * but arithmetic.
 *
 * Determinism contract: every draw is pure arithmetic on IEEE-754 doubles
 * and 32-bit integers, so the same seed yields the same sequence on every
 * engine and every run. The generator consumes draws in a fixed order
 * (see generator.ts); any change to the order or the algorithm is a
 * generator version bump.
 */

/** Human-readable name of the algorithm, recorded here and in ADR 0003. */
export const RNG_ALGORITHM = 'xmur3 seed hash -> mulberry32'

/** One deterministic random source. Draws are in [0, 1). */
export interface Rng {
  /** The next uniform draw in [0, 1). */
  next(): number
  /** The next uniform integer in [min, max], both inclusive. */
  int(min: number, max: number): number
  /** The next uniform float in [min, max). */
  range(min: number, max: number): number
  /** A uniform pick from a non-empty list. */
  pick<T>(items: readonly T[]): T
  /** True with probability p. */
  chance(p: number): boolean
}

/** xmur3: hash a seed string into a 32-bit state generator. */
function xmur3(seed: string): () => number {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    h ^= h >>> 16
    return h >>> 0
  }
}

/** mulberry32: a 32-bit PRNG producing uniform draws in [0, 1). */
function mulberry32(state: number): () => number {
  let a = state >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A seeded deterministic random source (see the module comment). */
export function createRng(seed: string): Rng {
  const next = mulberry32(xmur3(seed)())
  const rng: Rng = {
    next,
    int: (min, max) => min + Math.floor(rng.next() * (max - min + 1)),
    range: (min, max) => min + rng.next() * (max - min),
    pick: (items) => {
      const item = items[rng.int(0, items.length - 1)]
      if (item === undefined) {
        throw new Error('picked from an empty list')
      }
      return item
    },
    chance: (p) => rng.next() < p,
  }
  return rng
}
