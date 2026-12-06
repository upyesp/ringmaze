import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { generateMaze } from '../src/content/generator'
import type { Tier } from '../src/content/tiers'

/**
 * Golden pins for generator version 1. Seeds are content (ADR 0002): a
 * Maze players have scored on must regenerate byte for byte, so version
 * 1's output is frozen here. Changing what version 1 draws — the
 * algorithm in rng.ts, the order or number of draws in generateV1, the
 * frame or the placement rules — fails these pins; that is the signal to
 * add a new version to the generator's version map instead, leaving
 * generateV1 as it is. The pins name version 1 explicitly, so they keep
 * holding once later versions become the default.
 */
const VERSION = 1
const PINS: ReadonlyArray<readonly [seed: string, tier: Tier, sha256: string]> = [
  ['quiet-harbour', 'warm-up', 'dedae81ad24072dcacfb934576d68b6606963c7435cc5ab5d244debe171930d5'],
  ['bramble', 'warm-up', '9e97282543a3293b3321e14c14c22880600e5326548495d60f3a91239cf0f9b3'],
  ['aldford', 'traps', 'febe943824ab1ea52f36d729b85f9aaf58d8d81ffb50e01155f54d9d17e00790'],
  ['sassafras', 'traps', '0a2832b50cb6d0a9aee193ba2e2e0e96ff346ab20ec0a9bd96813dfe14b9d232'],
  ['9-volt', 'against-the-clock', 'd089e1aae175a475fcfd7870b386084a994dc21dd1904e06bec3b9bea6143fc8'],
  ['zephyr-42', 'against-the-clock', '3c77e2845dde543c7fa21649d1edff2786548ecd8dd3142f1b74566da51bc0d4'],
]

const digest = (seed: string, tier: Tier): string =>
  createHash('sha256').update(JSON.stringify(generateMaze(seed, tier, VERSION))).digest('hex')

describe('generator version 1, pinned', () => {
  it('regenerates six Mazes byte for byte', () => {
    for (const [seed, tier, sha256] of PINS) {
      expect(digest(seed, tier), `${tier} ${seed}`).toBe(sha256)
    }
  })

  it('names the pinned version on every Maze it pins', () => {
    for (const [seed, tier] of PINS) {
      expect(generateMaze(seed, tier, VERSION).generatorVersion).toBe(VERSION)
    }
  })
})
