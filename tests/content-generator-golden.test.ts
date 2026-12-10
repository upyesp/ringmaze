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
  ['quiet-harbour', 'warm-up', '702bebf036bdd1fcb2308d490c8c05bc689e9a150a804bf0f1179974a80fdda3'],
  ['bramble', 'warm-up', '6d2af1e21f10ca4f0de1f2779d78fef17f3ad838a5dd4a9bea555ccb0bad7ba8'],
  ['aldford', 'traps', 'f43b15df945867e412f35d3442abf079907a4d83d808b5c97ccb1e9e77eb0d83'],
  ['sassafras', 'traps', '1b7f6f7899b94e0d098a76f5eb4974b43f8a08a6404d2d039414668af3df38f1'],
  ['9-volt', 'against-the-clock', '7dddc1e22bcfcb2b7c6137260ffc33d11ea0827288c87ed95b94d1ee5b119f4d'],
  ['zephyr-42', 'against-the-clock', '5d955056a410f98962fdbc784b1992217b8e9a9d575de9d4e4c5e1edffc88121'],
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

/**
 * Golden pins for generator version 3 (issue #24): version 2's bands and
 * placements with the rim's extra Gates separated from the forced Entry
 * Gate, arc-aware, and kept out of the entry corridor. Same six seeds,
 * frozen the moment it shipped. The RNG draw order is version 2's; seeds
 * whose version 2 rim broke one of the new constraints re-draw from
 * their first rejected placement onward, which is why these hashes differ
 * from version 2's (the divergence is documented in the generator header).
 */
const VERSION_3 = 3
const PINS_V3: ReadonlyArray<readonly [seed: string, tier: Tier, sha256: string]> = [
  ['quiet-harbour', 'warm-up', '761630d42e8171e1e6ef0b9ea97e51612f376b4846eb12974021c47c86b7e70a'],
  ['bramble', 'warm-up', '0a13f0cd0a768a2f41aabd00f9ebfb044b0dbc6a7220aa717e954838c5589aed'],
  ['aldford', 'traps', '502a32fb588d986670413fa985d016f20a6d96fc00d8c7e29a6a300e7c40af1b'],
  ['sassafras', 'traps', 'c7c32b0bf1e5495f3e720936ed8abbea8296d68b045e78f21edbcadac470fb0b'],
  ['9-volt', 'against-the-clock', '73ec5e77bad24688a00c3df193bde78e0ddf824bcc3e1b74c1b700afdcea7ff2'],
  ['zephyr-42', 'against-the-clock', '076eea6ecafb1e9aece73a4e816ba26565ead5d7d1ce1a4db4633bf4f7e21f71'],
]

describe('generator version 3, pinned', () => {
  it('regenerates six Mazes byte for byte', () => {
    for (const [seed, tier, sha256] of PINS_V3) {
      expect(digest(seed, tier, VERSION_3), `${tier} ${seed}`).toBe(sha256)
    }
  })

  it('names the pinned version on every Maze it pins', () => {
    for (const [seed, tier] of PINS_V3) {
      expect(generateMaze(seed, tier, VERSION_3).generatorVersion).toBe(VERSION_3)
    }
  })
})
