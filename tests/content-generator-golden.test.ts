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
  ['aldford', 'traps', 'af2811377a7d10717af49d5e041f8f141a621b91319c7765004889c054c22ac9'],
  ['sassafras', 'traps', '0a2832b50cb6d0a9aee193ba2e2e0e96ff346ab20ec0a9bd96813dfe14b9d232'],
  ['9-volt', 'against-the-clock', 'a40558e9867bd99425d170c2a1fcac9cae8299b7337a266d9572e2328f3cedc6'],
  ['zephyr-42', 'against-the-clock', '3c77e2845dde543c7fa21649d1edff2786548ecd8dd3142f1b74566da51bc0d4'],
]

const digest = (seed: string, tier: Tier, version: number): string =>
  createHash('sha256').update(JSON.stringify(generateMaze(seed, tier, version))).digest('hex')

describe('generator version 1, pinned', () => {
  it('regenerates six Mazes byte for byte', () => {
    for (const [seed, tier, sha256] of PINS) {
      expect(digest(seed, tier, VERSION), `${tier} ${seed}`).toBe(sha256)
    }
  })

  it('names the pinned version on every Maze it pins', () => {
    for (const [seed, tier] of PINS) {
      expect(generateMaze(seed, tier, VERSION).generatorVersion).toBe(VERSION)
    }
  })
})

/**
 * Golden pins for generator version 2 (ADR 0015, amended): the rim
 * Gates cut at the fixed rim size band, everything else version 1's
 * placements. Same six seeds, frozen the moment it shipped.
 */
const VERSION_2 = 2
const PINS_V2: ReadonlyArray<readonly [seed: string, tier: Tier, sha256: string]> = [
  ['quiet-harbour', 'warm-up', '7bf8efec67569027551754d601ee95c602beb06e95f559b156fe2df6cd7ab40b'],
  ['bramble', 'warm-up', '737b3c5692949eade04b037335e25ec7c474d5c8dc6b0f9102ee841c7be81f81'],
  ['aldford', 'traps', 'e54ecd22f839e8cf9fbd845fee6059b9919b21543dc93b950eb2beab98694420'],
  ['sassafras', 'traps', '33a0e9c0d0e3e93e5748ad820df80e54f984816de8e78ab10d8dbb2c5c44dc30'],
  ['9-volt', 'against-the-clock', '24a491b2430be6909a69c0009938ecd9a175cb10c3f71d7c51ed888c3aaed0a8'],
  ['zephyr-42', 'against-the-clock', 'dda3a94343ac675f196284b2d144a2649e6f7432da3fe50a1d745c14f39a293f'],
]

describe('generator version 2, pinned', () => {
  it('regenerates six Mazes byte for byte', () => {
    for (const [seed, tier, sha256] of PINS_V2) {
      expect(digest(seed, tier, VERSION_2), `${tier} ${seed}`).toBe(sha256)
    }
  })

  it('names the pinned version on every Maze it pins', () => {
    for (const [seed, tier] of PINS_V2) {
      expect(generateMaze(seed, tier, VERSION_2).generatorVersion).toBe(VERSION_2)
    }
  })
})
