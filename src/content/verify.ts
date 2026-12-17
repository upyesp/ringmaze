import { generateMaze, GENERATOR_VERSION } from './generator'
import { MIN_GAP_UNITS, minOpeningUnits, type MazeModel } from './maze'
import { TIERS, type Tier } from './tiers'
import { STRAIGHT_DROP_ROTATION_PAR, timerFor, withinTierBand, type Pars } from './pars'
import { solveMazeBounded, type SolveAttempt, type SolveClock, type Route } from './solver'

/**
 * Verification and curation (spec: "Content pipeline — Curation"). Since
 * ADR 0020 a Maze's file is the definitive content, so the verifier
 * takes any Maze model — the usual case is one built from a Maze file —
 * plus a label (the maze key, `tier:number`). The seed-based helpers
 * remain for the generator, now an authoring tool that emits Maze files
 * for transcription.
 */
export interface VerifiedMaze {
  /** The Maze's key (`tier:number`), or a seed in the authoring flow. */
  readonly key: string
  readonly tier: Tier
  readonly contentVersion: number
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
export function verifyMaze(maze: MazeModel, key: string, tier: Tier): VerifiedMaze | null {
  const outcome = verifyMazeBounded(maze, key, tier)
  return outcome.end === 'verified' ? outcome.verified : null
}

/** Options for a bounded verification: the budget, the clock it is read against, and the solver's diagnostics. */
export interface VerifyOptions {
  /** Wall-clock budget in milliseconds; without one the verification is unbounded. */
  readonly budgetMs?: number
  /** Injected clock; defaults to performance.now(). Tests inject a fake. */
  readonly clock?: SolveClock
  /** Called once per validated candidate, in validation order (the solver's diagnostics idiom). */
  readonly trace?: (attempt: SolveAttempt) => void
}

/**
 * How a verification ended: the three ends the UI builds on (spec #41,
 * story 24 vs stories 25/41/42) — a verified Maze with its Route and
 * Pars, no route (refused with a hint), or a spent budget ("too
 * complex for this device").
 */
export type VerificationOutcome =
  | { readonly end: 'verified'; readonly verified: VerifiedMaze }
  | { readonly end: 'no-route' }
  | { readonly end: 'budget-exceeded' }

/**
 * Verify a Maze under the budget knob: the same verification as
 * verifyMaze, bounded when a budget is passed and reporting which end
 * it reached. Without a budget it only ends verified or no-route —
 * verifyMaze's exact behaviour.
 */
export function verifyMazeBounded(
  maze: MazeModel,
  key: string,
  tier: Tier,
  options: VerifyOptions = {},
): VerificationOutcome {
  const outcome = solveMazeBounded(maze, options)
  if (outcome.end !== 'solved') {
    return outcome
  }
  const solution = outcome.solution
  return {
    end: 'verified',
    verified: {
      key,
      tier,
      contentVersion: maze.contentVersion,
      maze,
      route: solution.route,
      pars: solution.pars,
      timer: maze.hasTimer,
      validations: solution.validations,
    },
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
 * Why a Maze is not content. "Traps never on the only viable route" is
 * not listed: the solver plays with the Traps in place, so a Maze whose
 * only route crossed a Trap has no route and is 'unsolvable'.
 */
export type Rejection = 'unsolvable' | 'below-min-gap' | 'straight-drop' | 'par-outside-band'

/** One entry of the played list (GLOSSARY: Maze file — its file is the definition). */
export interface CuratedMaze {
  readonly tier: Tier
  /** The Maze's number within its Tier, from 1 (its file's maze line). */
  readonly number: number
  readonly contentVersion: number
  readonly pars: Pars
  /** The Attempt's countdown in milliseconds; null in Tiers without a Timer. */
  readonly timerMs: number | null
}

/** A Maze judged for curation: its verified Maze when it solved, and why it is not content when it is not. */
export interface CurationVerdict {
  /** The Maze's key (or seed, in the authoring flow). */
  readonly key: string
  readonly tier: Tier
  readonly verified: VerifiedMaze | null
  readonly rejection: Rejection | null
}

/**
 * Judge a verified Maze against the spec's curation criteria: solvable,
 * no opening below the minimum gap (ADR 0015's floor, checked on the
 * Maze's model so it binds every content source), no straight
 * drop, Pars within the Tier's band.
 */
export function judgeMaze(verified: VerifiedMaze | null, key: string, tier: Tier): CurationVerdict {
  if (verified === null) {
    return { key, tier, verified: null, rejection: 'unsolvable' }
  }
  let rejection: Rejection | null = null
  if (minOpeningUnits(verified.maze) < MIN_GAP_UNITS) {
    rejection = 'below-min-gap'
  } else if (verified.pars.rotationPar < STRAIGHT_DROP_ROTATION_PAR) {
    rejection = 'straight-drop'
  } else if (!withinTierBand(tier, verified.pars)) {
    rejection = 'par-outside-band'
  }
  return { key, tier, verified, rejection }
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
      const { contentVersion, pars } = verdict.verified
      counts[tier] += 1
      list.push({
        tier,
        number: counts[tier],
        contentVersion,
        pars,
        timerMs: timerFor(tier, pars),
      })
    }
  }
  return list
}
