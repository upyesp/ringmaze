import { describe, expect, it } from 'vitest'
import { starsFor } from '../src/session/scoring'
import { dayMazeOfKey } from '../src/content/played-mazes'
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

/**
 * The Puzzle of the Day scores with the same rule (ADR 0025: day
 * Attempts are scored normally). The pars are the checked-in
 * transcription data, reached the way the session reaches them — by the
 * `day:NNN` key through the Day registry — so this pins the whole chain
 * the play path will use, and the type-level fact that a Day Maze's
 * pars ARE Pars.
 */
describe('the Puzzle of the Day’s Stars', () => {
  // A shipped Day Maze, by its progress key: the lookup the Results path
  // and later tickets share.
  const pars = dayMazeOfKey('day:166').pars
  it('uses the day Maze’s checked-in pars under the same 1–3 rule', () => {
    // Both pars met: three. Exactly one: two. Neither: one.
    expect(starsFor(pars, pars.solveTimeParMs / 2, pars.rotationPar / 2, 0)).toBe(3)
    expect(starsFor(pars, pars.solveTimeParMs * 1.01, pars.rotationPar / 2, 0)).toBe(2)
    expect(starsFor(pars, pars.solveTimeParMs * 1.01, pars.rotationPar * 1.01, 0)).toBe(1)
  })
  it('lose a Star per Hint, never below one, like any Maze’s', () => {
    expect(starsFor(pars, pars.solveTimeParMs / 2, pars.rotationPar / 2, 2)).toBe(1)
    expect(starsFor(pars, pars.solveTimeParMs * 1.01, pars.rotationPar * 1.01, 5)).toBe(1)
  })
})
