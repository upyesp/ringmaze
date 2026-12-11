import { describe, expect, it } from 'vitest'
import { TIERS, TIER_RULES, type CountRange } from '../src/content/tiers'
import { createHandmadeMaze } from '../src/content/maze'

describe('the six Tiers', () => {
  it('are Warm-Up, Traps, Against the Clock, Dense, Ramps and Black Hole, in order', () => {
    expect(TIERS).toEqual(['warm-up', 'traps', 'against-the-clock', 'dense', 'ramps', 'black-hole'])
  })

  it('introduces the mechanics in order: none, Traps, Timer, density, Jumps, the radial pull', () => {
    expect(TIER_RULES['warm-up'].traps.min).toBe(0)
    expect(TIER_RULES['warm-up'].traps.max).toBe(0)
    expect(TIER_RULES['warm-up'].timer).toBe(false)
    expect(TIER_RULES.traps.timer).toBe(false)
    expect(TIER_RULES.traps.traps.min).toBeGreaterThan(0)
    expect(TIER_RULES['against-the-clock'].timer).toBe(true)
    expect(TIER_RULES['against-the-clock'].traps.min).toBeGreaterThan(0)
    // Dense: the counts' Tier — no new mechanic, no Timer.
    expect(TIER_RULES.dense.timer).toBe(false)
    expect(TIER_RULES.dense.jumps.min).toBe(0)
    expect(TIER_RULES.dense.pockets.max).toBeGreaterThan(TIER_RULES['against-the-clock'].pockets.max)
    // Ramps: a Jump pair on each carry side.
    expect(TIER_RULES.ramps.jumps).toEqual({ min: 2, max: 2 })
    expect(TIER_RULES.ramps.gravity).toBe('down')
    // Black Hole: the radial pull, no Jumps of its own.
    expect(TIER_RULES['black-hole'].gravity).toBe('radial')
    expect(TIER_RULES['black-hole'].jumps.min).toBe(0)
    expect(TIER_RULES['black-hole'].timer).toBe(false)
  })

  it('raises every Gate and Pocket count range as the Tier rises', () => {
    const features = ['rimGates', 'moatGates', 'transferGates', 'homeGates', 'pockets'] as const
    for (const feature of features) {
      // Black Hole trades its Transfer and home Gate counts for its
      // single-passage design (the home Gate's placement and the one
      // aligned drop line); Ramps and Black Hole hold the two Pockets.
      // Every other count holds or rises through the run warm-up → Dense.
      const tiers =
        feature === 'transferGates' || feature === 'homeGates' || feature === 'pockets'
          ? TIERS.slice(0, 4)
          : TIERS
      for (let t = 1; t < tiers.length; t++) {
        const lower: CountRange = TIER_RULES[tiers[t - 1]!][feature]
        const higher: CountRange = TIER_RULES[tiers[t]!][feature]
        expect(higher.min, `${feature} min at ${tiers[t]}`).toBeGreaterThanOrEqual(lower.min)
        expect(higher.max, `${feature} max at ${tiers[t]}`).toBeGreaterThanOrEqual(lower.max)
      }
    }
    expect(TIER_RULES['black-hole'].transferGates).toEqual({ min: 1, max: 1 })
    expect(TIER_RULES.ramps.homeGates).toEqual({ min: 1, max: 1 })
    expect(TIER_RULES['black-hole'].homeGates).toEqual({ min: 1, max: 1 })
    expect(TIER_RULES.ramps.pockets).toEqual({ min: 3, max: 3 })
    expect(TIER_RULES['black-hole'].pockets).toEqual({ min: 3, max: 3 })
    // The headline counts strictly rise across the launch Tiers; from
    // Dense on, the mechanics carry the difficulty and the counts hold.
    for (const feature of ['rimGates', 'moatGates', 'traps'] as const) {
      for (let t = 1; t < 3; t++) {
        expect(
          TIER_RULES[TIERS[t]!][feature].max,
          `${feature} max rises at ${TIERS[t]}`,
        ).toBeGreaterThan(TIER_RULES[TIERS[t - 1]!][feature].max)
      }
    }
  })

  it('keeps Warm-Up the plainest: fewest Gates and Pockets', () => {
    const warmUp = TIER_RULES['warm-up']
    expect(warmUp.rimGates.min).toBe(2)
    expect(warmUp.pockets.max).toBe(2)
    expect(warmUp.homeGates.min).toBe(1)
  })
})

describe('the hand-made Maze\'s provenance fields', () => {
  it('carries a generator version of 0 (it predates the generator)', () => {
    expect(createHandmadeMaze().generatorVersion).toBe(0)
  })

  it('has no Timer', () => {
    expect(createHandmadeMaze().hasTimer).toBe(false)
  })
})
