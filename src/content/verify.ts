import { generateMaze, GENERATOR_VERSION } from './generator'
import { MIN_GAP_UNITS, minOpeningUnits, type MazeModel } from './maze'
import { TIERS, type Tier } from './tiers'
import { STRAIGHT_DROP_ROTATION_PAR, timerFor, withinTierBand, type Pars } from './pars'
import { solveMaze, type Route } from './solver'

/**
 * Seed verification (spec: "Content pipeline — Curation"): a seed is only
 * content if its Maze solves — generates, solves, and either verifies with
 * a route and Pars or is discarded. A Maze whose route cannot be simulated
 * to Home is discarded, never shipped (ADR 0002).
 */
export interface VerifiedMaze {
  readonly seed: string
  readonly tier: Tier
  readonly generatorVersion: number
  readonly maze: MazeModel
  readonly route: Route
  readonly pars: Pars
  /** The verified Maze's Timer flag (its Tier's rule). */
  readonly timer: boolean
  /** Candidate routes the solver validated before it found this one. */
  readonly validations: number
}

/**
 * Solve an existing Maze: the verification step, apart from generation.
 * Returns null when the solver finds no route — the Maze is discarded.
 */
export function verifyMaze(maze: MazeModel, seed: string, tier: Tier): VerifiedMaze | null {
  const solution = solveMaze(maze)
  if (solution === null) {
    return null
  }
  return {
    seed,
    tier,
    generatorVersion: maze.generatorVersion,
    maze,
    route: solution.route,
    pars: solution.pars,
    timer: maze.hasTimer,
    validations: solution.validations,
  }
}

/**
 * Generate and solve the Maze for a seed; return null when the solver
 * finds no route (the seed is discarded).
 */
export function verifySeed(seed: string, tier: Tier): VerifiedMaze | null {
  return verifyMaze(generateMaze(seed, tier, GENERATOR_VERSION), seed, tier)
}

/**
 * Why a seed is not content. "Traps never on the only viable route" is
 * not listed: the solver plays with the Traps in place, so a Maze whose
 * only route crossed a Trap has no route and is 'unsolvable'.
 */
export type Rejection = 'unsolvable' | 'below-min-gap' | 'straight-drop' | 'par-outside-band'

/** One entry of the curated list (spec: "Tier, number, seed, generator version, Pars, Timer"). */
export interface CuratedMaze {
  readonly tier: Tier
  /** The Maze's number within its Tier, from 1. */
  readonly number: number
  readonly seed: string
  readonly generatorVersion: number
  readonly pars: Pars
  /** The Attempt's countdown in milliseconds; null in Tiers without a Timer. */
  readonly timerMs: number | null
}

/** A seed judged for curation: its verified Maze when it solved, and why it is not content when it is not. */
export interface CurationVerdict {
  readonly seed: string
  readonly tier: Tier
  readonly verified: VerifiedMaze | null
  readonly rejection: Rejection | null
}

/**
 * Judge a verified Maze against the spec's curation criteria: solvable,
 * no opening below the minimum gap (ADR 0015's floor, checked on the
 * generated model so it binds every generator version), no straight
 * drop, Pars within the Tier's band.
 */
export function judgeMaze(verified: VerifiedMaze | null, seed: string, tier: Tier): CurationVerdict {
  if (verified === null) {
    return { seed, tier, verified: null, rejection: 'unsolvable' }
  }
  let rejection: Rejection | null = null
  if (minOpeningUnits(verified.maze) < MIN_GAP_UNITS) {
    rejection = 'below-min-gap'
  } else if (verified.pars.rotationPar < STRAIGHT_DROP_ROTATION_PAR) {
    rejection = 'straight-drop'
  } else if (!withinTierBand(tier, verified.pars)) {
    rejection = 'par-outside-band'
  }
  return { seed, tier, verified, rejection }
}

/** Generate, solve and judge a seed. */
export function curateSeed(seed: string, tier: Tier): CurationVerdict {
  return judgeMaze(verifySeed(seed, tier), seed, tier)
}

/**
 * The curated list from accepted verdicts: each Tier's accepted seeds in
 * order, numbered from 1, with their Pars and Timer.
 */
export function toCuratedList(verdicts: readonly CurationVerdict[]): CuratedMaze[] {
const counts: Record<Tier, number> = {
  'warm-up': 0,
  traps: 0,
  'against-the-clock': 0,
  dense: 0,
  ramps: 0,
  'black-hole': 0,
}
  const list: CuratedMaze[] = []
  for (const tier of TIERS) {
    for (const verdict of verdicts) {
      if (verdict.tier !== tier || verdict.rejection !== null || verdict.verified === null) {
        continue
      }
      const { generatorVersion, pars } = verdict.verified
      counts[tier] += 1
      list.push({
        tier,
        number: counts[tier],
        seed: verdict.seed,
        generatorVersion,
        pars,
        timerMs: timerFor(tier, pars),
      })
    }
  }
  return list
}
