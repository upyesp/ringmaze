import { generateMaze, GENERATOR_VERSION } from './generator'
import type { MazeModel } from './maze'
import { solveMaze, type Route } from './solver'
import type { Pars } from './pars'
import type { Tier } from './tiers'

/**
 * Seed verification (spec: "Curation"): a seed is only content if its
 * Maze solves — generates, solves, and either verifies with a route and
 * Pars or is discarded. A seed whose route cannot be simulated to Home
 * is discarded, never shipped (ADR 0002).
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
}

/**
 * Generate and solve the Maze for a seed; return null when the solver
 * finds no route (the seed is discarded).
 */
export function verifySeed(seed: string, tier: Tier): VerifiedMaze | null {
  const maze = generateMaze(seed, tier, GENERATOR_VERSION)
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
  }
}
