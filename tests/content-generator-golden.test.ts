import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { generateMaze } from '../src/content/generator'
import type { Tier } from '../src/content/tiers'

/**
 * Golden pins for generator version 1. Seeds are content (ADR 0002): a
 * Maze players have scored on must regenerate byte for byte, so version
 * 1's output is frozen here. The digest covers the whole generated Maze,
 * including its solve-derived pars and Route and the recipe-fed paddle
 * spans — those move when the game's physics or RECIPE change
 * deliberately (as with the paddle-reach and squeeze/pop changes of
 * 2026-12); the pin still holds the placements frozen between such
 * deliberate content changes. Changing what version 1 draws — the
 * algorithm in rng.ts, the order or number of draws in generateV1, the
 * frame or the placement rules — fails these pins; that is the signal to
 * add a new version to the generator's version map instead, leaving
 * generateV1 as it is. The pins name version 1 explicitly, so they keep
 * holding once later versions become the default.
 */
const VERSION = 1
const PINS: ReadonlyArray<readonly [seed: string, tier: Tier, sha256: string]> = [
  ['quiet-harbour', 'warm-up', '7f30dba6e0284b3c876593b8ba3172a276c6788a48bb7eb26a6307ef9b3dd366'],
  ['bramble', 'warm-up', '563d842c10872affc0d5232949cb7d34adb7742f570ea45ef520c8c5496876d8'],
  ['aldford', 'traps', 'e2aabcaca0242c07b6e066f0f9b1a0dec9f3daf66272f090eb11b6bac433f973'],
  ['sassafras', 'traps', '10b82c1538fbdb172355bb79b197e85dec718afac337cf8c14224f12632b35b9'],
  ['9-volt', 'against-the-clock', '6dfbe3a51c0e353f829078b1aae120bab5f72a2681acebb065ff3a481e008e9b'],
  ['zephyr-42', 'against-the-clock', '4935f38f782182b30fc574ef30b3b6899879503609818b566ef19dc7ea57352e'],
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
  ['quiet-harbour', 'warm-up', '705c0be0625e9eaad06be715fd2f7938d3d0f265bc4bbdf21196ae0109ab2c25'],
  ['bramble', 'warm-up', '7e6d64149cdd924632d4239374f5a70e8f9ddac18013e6d9f40a251a866151d4'],
  ['aldford', 'traps', 'c815367821f0ce444f63b94cc4d563c25b7fac158105c84fe192a9a1dd8887e7'],
  ['sassafras', 'traps', '963ba45f200b331c84fc3345c88ad8dc9bca6570081280f80b519aaab1d7a73c'],
  ['9-volt', 'against-the-clock', '690e8484946ed0583cfc13ac1327d9fa527ebdf8db24ab074e4036de86677a84'],
  ['zephyr-42', 'against-the-clock', 'cc592f38947127b7c44a2fd883091d1a1bf4bf4b927a2dce6e78e2a828943da6'],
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
  ['quiet-harbour', 'warm-up', '6ea32db9567c43edbbd28c1d1ad33c26c16e1530891fe63c976dcf366cd2f5b7'],
  ['bramble', 'warm-up', '505340ec987a8aca999ffe6f4eb07194fd9a4619c8e1e37da2914d946c943ae7'],
  ['aldford', 'traps', '10079e8141fe09de7daa9c6b1b086c2d566fa9448468438ccebab963a28bcf85'],
  ['sassafras', 'traps', 'e777532477af265268eea7a42b009cadad653ec897ccae06726b296fc2c7dea5'],
  ['9-volt', 'against-the-clock', 'd3c5847b177a88fa1a441baa8b4a0b83a5f51f6d7c9e2aa778476b6987aaf62f'],
  ['zephyr-42', 'against-the-clock', 'c592e78236dbb14c5a82994cd582a99186ce9d82a9c834f90b34b02623121c1e'],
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
