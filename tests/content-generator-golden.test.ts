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
  ['quiet-harbour', 'warm-up', 'b006a77484b5eef52463f4c5fd50ad58e4e23675f667f7f1110acd24a1b2a78c'],
  ['bramble', 'warm-up', 'fc0211f09f8ccb28cb831e602f8ccf80fb7c75d2f2e167c9c669c25a7adeb04b'],
  ['aldford', 'traps', '590fbfda68701f6b24545ca4cee9d1ca0759c7ccc28d6bfbdd331d069e0b7e01'],
  ['sassafras', 'traps', '362d1b0998734ffc9517f5b83fb3b1353f8ef51b67a4d07f5c25ff4554b4c945'],
  ['9-volt', 'against-the-clock', 'bdd3b2633ad8534144dc6f94e5575204599732f3ad6eab8d32d6d20f04b89044'],
  ['zephyr-42', 'against-the-clock', 'bbe2a0cb106ecc429adc9989e7314cb12c02f6756f93373e420db1e7c895ae91'],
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
      expect(generateMaze(seed, tier, VERSION).contentVersion).toBe(VERSION)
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
  ['quiet-harbour', 'warm-up', '587827bfcc1a08babfa2d0b09926a9b8cf33f72321797cee52c84e200c058ef2'],
  ['bramble', 'warm-up', 'c2d45047e017a39f2197e2f2adf105164e2817988d46aa63b29988b41829d31c'],
  ['aldford', 'traps', '8bba75c339720b02dd68622e6503ee4f2f23ba9ba5a3aa3b542f25fbfb9bdf89'],
  ['sassafras', 'traps', '4bc410d2e63e0a14f7678c61ba3a84285840d2ef41b250bd84c9b33265eb7c00'],
  ['9-volt', 'against-the-clock', '37efb53a71a9fc2526fddf018af4ac9db9b63f71fbddceb559591b3c4c710091'],
  ['zephyr-42', 'against-the-clock', '3d40577cce94ddd3e38805adb17f29d603f1c00d48d829bcc4782784e14c385a'],
]

describe('generator version 2, pinned', () => {
  it('regenerates six Mazes byte for byte', () => {
    for (const [seed, tier, sha256] of PINS_V2) {
      expect(digest(seed, tier, VERSION_2), `${tier} ${seed}`).toBe(sha256)
    }
  })

  it('names the pinned version on every Maze it pins', () => {
    for (const [seed, tier] of PINS_V2) {
      expect(generateMaze(seed, tier, VERSION_2).contentVersion).toBe(VERSION_2)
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
  ['quiet-harbour', 'warm-up', 'ae2d8d7e091fa37820d3455244f53e782b4074dca9ed4a018bca9a55745f2cef'],
  ['bramble', 'warm-up', 'dbab42dae1620726ef042cdfe153fb10ef2b9026e0d84ae6c9746a11527e2d49'],
  ['aldford', 'traps', 'f4a1ef8fb1b028eb43c74145fd7d347b09f5fd3cd81e0bc175ad077d4b1d1381'],
  ['sassafras', 'traps', '890b189d79d0388282b44ca94b625ff3cd7236bae759068367b885e69181f4e0'],
  ['9-volt', 'against-the-clock', 'a242b45c078171cfe3d66019e2cbe3eadcb892762d81f3641d7de1dce0354095'],
  ['zephyr-42', 'against-the-clock', 'cc4b6f100b6efc428b4af62aa310063bb799586981ae59850c77af02988b7ab9'],
]

describe('generator version 3, pinned', () => {
  it('regenerates six Mazes byte for byte', () => {
    for (const [seed, tier, sha256] of PINS_V3) {
      expect(digest(seed, tier, VERSION_3), `${tier} ${seed}`).toBe(sha256)
    }
  })

  it('names the pinned version on every Maze it pins', () => {
    for (const [seed, tier] of PINS_V3) {
      expect(generateMaze(seed, tier, VERSION_3).contentVersion).toBe(VERSION_3)
    }
  })
})
