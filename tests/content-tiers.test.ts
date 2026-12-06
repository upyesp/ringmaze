import { describe, expect, it } from 'vitest'
import { TIERS, TIER_RULES, type CountRange } from '../src/content/tiers'
import { createHandmadeMaze } from '../src/content/maze'

describe('the three Tiers', () => {
  it('are Warm-Up, Traps and Against the Clock, in order', () => {
    expect(TIERS).toEqual(['warm-up', 'traps', 'against-the-clock'])
  })

  it('introduces the mechanics in order: none, then Traps, then the Timer', () => {
    expect(TIER_RULES['warm-up'].traps.min).toBe(0)
    expect(TIER_RULES['warm-up'].traps.max).toBe(0)
    expect(TIER_RULES['warm-up'].timer).toBe(false)
    expect(TIER_RULES.traps.timer).toBe(false)
    expect(TIER_RULES.traps.traps.min).toBeGreaterThan(0)
    expect(TIER_RULES['against-the-clock'].timer).toBe(true)
    expect(TIER_RULES['against-the-clock'].traps.min).toBeGreaterThan(0)
  })

  it('raises every Gate and Pocket count range as the Tier rises', () => {
    const features = ['rimGates', 'moatGates', 'transferGates', 'homeGates', 'pockets'] as const
    for (const feature of features) {
      for (let t = 1; t < TIERS.length; t++) {
        const lower: CountRange = TIER_RULES[TIERS[t - 1]!][feature]
        const higher: CountRange = TIER_RULES[TIERS[t]!][feature]
        expect(higher.min, `${feature} min at ${TIERS[t]}`).toBeGreaterThanOrEqual(lower.min)
        expect(higher.max, `${feature} max at ${TIERS[t]}`).toBeGreaterThanOrEqual(lower.max)
      }
    }
    // The headline counts strictly rise: Entry Gates, moat Gates, Traps.
    for (const feature of ['rimGates', 'moatGates', 'traps'] as const) {
      for (let t = 1; t < TIERS.length; t++) {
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
