import { describe, expect, it } from 'vitest'
import { createRng, RNG_ALGORITHM } from '../src/content/rng'

describe('the seeded random source', () => {
  it('produces the same sequence for the same seed', () => {
    const first = createRng('glade')
    const second = createRng('glade')
    const firstDraws = Array.from({ length: 32 }, () => first.next())
    const secondDraws = Array.from({ length: 32 }, () => second.next())
    expect(firstDraws).toEqual(secondDraws)
  })

  it('produces a different sequence for a different seed', () => {
    const first = createRng('glade').next()
    const second = createRng('harbour').next()
    expect(first).not.toBe(second)
  })

  it('keeps every draw in [0, 1) across many seeds', () => {
    for (const seed of ['a', 'bramble', 'zephyr-42', 'Θ']) {
      const rng = createRng(seed)
      for (let i = 0; i < 1000; i++) {
        const draw = rng.next()
        expect(draw).toBeGreaterThanOrEqual(0)
        expect(draw).toBeLessThan(1)
      }
    }
  })

  it('draws integers inclusively within the asked range', () => {
    const rng = createRng('lintel')
    const seen = new Set<number>()
    for (let i = 0; i < 500; i++) {
      const value = rng.int(2, 5)
      expect(value).toBeGreaterThanOrEqual(2)
      expect(value).toBeLessThanOrEqual(5)
      expect(Number.isInteger(value)).toBe(true)
      seen.add(value)
    }
    expect(seen).toEqual(new Set([2, 3, 4, 5]))
  })

  it('names its algorithm so the choice is recorded', () => {
    expect(RNG_ALGORITHM).toBe('xmur3 seed hash -> mulberry32')
  })
})
