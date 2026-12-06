import { describe, expect, it } from 'vitest'
import { starsFor } from '../src/session/scoring'
import type { Pars } from '../src/content/pars'

/** A Maze's pars: 4 seconds and 2 radians, both already carrying the
 * content pipeline's human margin (they arrive margined from pars.ts). */
const PARS: Pars = { rotationPar: 2, solveTimeParMs: 4000 }

describe('the Stars of a solved Attempt', () => {
  it('are three when both Pars are met', () => {
    expect(starsFor(PARS, 3500, 1.5, 0)).toBe(3)
  })

  it('are two when exactly one Par is met', () => {
    expect(starsFor(PARS, 3500, 2.5, 0)).toBe(2)
    expect(starsFor(PARS, 4500, 1.5, 0)).toBe(2)
  })

  it('are one when neither Par is met', () => {
    expect(starsFor(PARS, 4500, 2.5, 0)).toBe(1)
  })

  it('count a Par met at exactly the Par value (the margin is the beat allowance)', () => {
    expect(starsFor(PARS, 4000, 2, 0)).toBe(3)
    expect(starsFor(PARS, 4000, 2.001, 0)).toBe(2)
    expect(starsFor(PARS, 4000.001, 2, 0)).toBe(2)
  })

  it('lose one Star per Hint used', () => {
    // Synthetic Hint counts (real spending is ticket #10): three Stars
    // minus one, minus two...
    expect(starsFor(PARS, 3500, 1.5, 1)).toBe(2)
    expect(starsFor(PARS, 3500, 1.5, 2)).toBe(1)
    // ...and a two-Star solve hinted once lands on one.
    expect(starsFor(PARS, 3500, 2.5, 1)).toBe(1)
  })

  it('never drop below one: solving always earns a Star', () => {
    expect(starsFor(PARS, 4500, 2.5, 1)).toBe(1)
    expect(starsFor(PARS, 4500, 2.5, 2)).toBe(1)
    expect(starsFor(PARS, 4500, 2.5, 3)).toBe(1)
    expect(starsFor(PARS, 4500, 2.5, 10)).toBe(1)
  })
})
