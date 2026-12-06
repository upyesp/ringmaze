/**
 * Pars and the tunables they are derived from (spec: "Scoring and Hints —
 * Pars"). The margins live here, in one place, and are identical for the
 * live star-pace, the results screen and the Timer; every other module
 * imports these constants instead of restating them.
 */

/**
 * The single human margin: both pars are multiplied by (1 + PAR_MARGIN)
 * so three Stars is attainable by a careful human player. Defined once
 * and used for both Pars (spec: "Par margins are defined once and used
 * for both Pars").
 */
export const PAR_MARGIN = 0.15

/**
 * The turning speed, in radians per second of simulated time, at which
 * the solver's reference player turns a Ring when replaying a route.
 * The simulated duration at this speed is the raw Solve Time par. It
 * must stay comfortably under the physics ring-chase cap (0.03 rad per
 * substep at 120 substeps/s = 3.6 rad/s) so the bodies track the drag.
 */
export const REFERENCE_TURNING_SPEED_RAD_PER_S = 2

/** The solver-derived pars of a Maze: beat them for three Stars. */
export interface Pars {
  /** Route rotation (post-release radians) plus the human margin. */
  readonly rotationPar: number
  /** Simulated route duration at the reference speed, plus the margin. */
  readonly solveTimeParMs: number
}

/** Derive both pars from a route's rotation and simulated duration. */
export function derivePars(rotation: number, solveTimeMs: number): Pars {
  return {
    rotationPar: rotation * (1 + PAR_MARGIN),
    solveTimeParMs: solveTimeMs * (1 + PAR_MARGIN),
  }
}
