import type { Pars } from '../content/pars'

/**
 * The Stars of an Attempt (spec: "Scoring and Hints — Stars"): three if
 * both Pars are met, two if exactly one, one for solving; each Hint used
 * lowers the result by one Star, to a minimum of one.
 *
 * The par margins themselves live in the content pipeline
 * (`PAR_MARGIN` in content/pars.ts): the pars arrive already margined, so
 * this rule compares against the same numbers the live star-pace, the
 * results screen and the Timer read — they are never restated here.
 *
 * The live star-pace is this same function applied to the Attempt's
 * clocks at any instant (the Session calls it for the snapshot), which is
 * why the pace equals the final Stars when an Attempt ends at that
 * moment.
 *
 * @param pars the Maze's margined pars
 * @param solveTimeMs the Solve Time so far (frozen once the Attempt ends)
 * @param rotation the Rotation so far (frozen once the Attempt ends)
 * @param hintsUsed how many Hints the Attempt spent (synthetic counts
 *   allowed; real spending is ticket #10)
 * @returns 1–3
 */
export function starsFor(pars: Pars, solveTimeMs: number, rotation: number, hintsUsed: number): number {
  // Met includes equality: the margin built into each par is the
  // allowance a careful human beats the solver's raw route by.
  const parsMet =
    (solveTimeMs <= pars.solveTimeParMs ? 1 : 0) + (rotation <= pars.rotationPar ? 1 : 0)
  return Math.max(1, parsMet + 1 - hintsUsed)
}
