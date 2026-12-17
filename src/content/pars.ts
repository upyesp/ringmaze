import { TIER_RULES, type Tier } from './tiers'

/**
 * Pars and the tunables they are derived from (spec: "Scoring and Hints —
 * Pars", "Content pipeline — Curation"). The margin, the Timer multiple
 * and the Pars bands live here, in one place, and are identical for the
 * live star-pace, the results screen, the Timer and curation; every
 * other module imports them instead of restating them.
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

/**
 * The Timer of an Attempt, as a multiple of its Maze's Solve Time par
 * (spec: "Timer: three times the Solve Time par of the Maze").
 */
export const TIMER_PAR_MULTIPLE = 3

/** An inclusive band a Par must fall in for its Maze to ship. */
export interface ParBand {
  /** [minimum, maximum] Rotation par, radians. */
  readonly rotationPar: readonly [number, number]
  /** [minimum, maximum] Solve Time par, milliseconds. */
  readonly solveTimeParMs: readonly [number, number]
}

/**
 * A route whose Rotation par is below this is a straight drop (spec: "No
 * Maze may allow a straight drop from the Spout to Home"): a release with
 * less than about a quarter-turn of nudging after it, however the Rings
 * were lined up before it. Such a Par could never be beaten.
 */
export const STRAIGHT_DROP_ROTATION_PAR = 0.5

/**
 * Each Tier's Pars band (spec: curation keeps a seed only when its
 * "Pars [are] within the Tier's band").
 *
 * The floors rise with the Tier so that difficulty does: more Gates give
 * the solver more ways to skip the carry, so an Against the Clock Maze
 * can otherwise verify with an easier route than a Warm-Up one. The
 * ceilings keep a Maze whose route owes more to layout luck (a second
 * Transfer Gate forcing a long carry) out of its Tier. The numbers are a
 * first proposal from the solver's measured distributions — accepted
 * routes fell in 4.2–6.3 rad for Warm-Up and 1.5–5.3 for the other two,
 * with outliers at 10.1 and 16.3 rad — and are a design decision to
 * confirm or tune here.
 *
 * The three expansion Tiers' bands are set per their mechanics rather
 * than by a rising floor. Dense's extra Transfer passages give the
 * solver more drop lines, so its routes come out shorter than Against
 * the Clock's — its band sits at Traps' level. The Jump is mandatory in
 * every Ramps route by construction (a pair guards each carry side);
 * under the radial pull the Ball lands on the innermost wall a third of
 * a radian from the hub, so its carries are shorter than a vertical
 * carry by construction. In all three the mechanic is the difficulty,
 * not the rotation. Ceilings stay near the older ones — a route well
 * past twelve radians is layout luck, not difficulty (ADR 0017).
 */
export const TIER_PAR_BANDS: Record<Tier, ParBand> = {
  'warm-up': { rotationPar: [0.5, 7], solveTimeParMs: [1500, 9000] },
  traps: { rotationPar: [1, 10], solveTimeParMs: [1500, 10_000] },
  'against-the-clock': { rotationPar: [1.5, 10], solveTimeParMs: [1500, 10_000] },
  dense: { rotationPar: [1, 10], solveTimeParMs: [1500, 10_000] },
  ramps: { rotationPar: [1.5, 12], solveTimeParMs: [1500, 12_000] },
  'black-hole': { rotationPar: [1.5, 12], solveTimeParMs: [1500, 12_000] },
}

/** The Timer of a Maze in a Tier that has one, in milliseconds; null otherwise. */
export function timerFor(tier: Tier, pars: Pars): number | null {
  return TIER_RULES[tier].timer ? pars.solveTimeParMs * TIMER_PAR_MULTIPLE : null
}

/** True when both Pars lie inside their Tier's band. */
export function withinTierBand(tier: Tier, pars: Pars): boolean {
  const band = TIER_PAR_BANDS[tier]
  return (
    pars.rotationPar >= band.rotationPar[0] &&
    pars.rotationPar <= band.rotationPar[1] &&
    pars.solveTimeParMs >= band.solveTimeParMs[0] &&
    pars.solveTimeParMs <= band.solveTimeParMs[1]
  )
}
