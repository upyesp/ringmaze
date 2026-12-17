import { expect } from 'vitest'
import type { Pars } from '../../src/content/pars'
import type { Route } from '../../src/content/solver'
import { PAR_PIN_DIGITS, TIME_PIN_TICKS } from './platform'
import { TICK_MS } from './drive'

/**
 * The pins a fresh solve must satisfy against a Maze's checked-in
 * transcription data. Shared by the PR canary (content-day.test.ts)
 * and the scheduled full-Day replay (day-replay.test.ts) so there is
 * one definition of "reproduces the checked-in data".
 */

/**
 * A fresh solve must reproduce the checked-in Route: structure exactly,
 * rotations at the game's display precision (the same pin the played
 * sixty carry — tests/helpers/platform.ts).
 */
export const expectRouteMatches = (label: string, checkedIn: Route, fresh: Route): void => {
  expect(fresh.steps, `${label} step count`).toHaveLength(checkedIn.steps.length)
  checkedIn.steps.forEach((step, index) => {
    const replayed = fresh.steps[index]!
    expect(replayed.ring, `${label} step ${index} ring`).toBe(step.ring)
    expect(replayed.wall, `${label} step ${index} wall`).toBe(step.wall)
    expect(replayed.gateIndex, `${label} step ${index} gateIndex`).toBe(step.gateIndex)
    expect(replayed.role, `${label} step ${index} role`).toBe(step.role)
    expect(replayed.rotation, `${label} step ${index} rotation`).toBeCloseTo(step.rotation, PAR_PIN_DIGITS)
  })
  expect(fresh.rotation, `${label} route rotation`).toBeCloseTo(checkedIn.rotation, PAR_PIN_DIGITS)
}

/**
 * A fresh solve must reproduce the checked-in pars: the Rotation par at
 * the display precision, the Solve Time par within the tick window the
 * platform noise was measured over (tests/helpers/platform.ts).
 */
export const expectParsMatch = (label: string, checkedIn: Pars, fresh: Pars): void => {
  expect(fresh.rotationPar, `${label} rotation par`).toBeCloseTo(checkedIn.rotationPar, PAR_PIN_DIGITS)
  expect(
    Math.abs(fresh.solveTimeParMs - checkedIn.solveTimeParMs),
    `${label} solve time par`,
  ).toBeLessThanOrEqual(TIME_PIN_TICKS * TICK_MS)
}
