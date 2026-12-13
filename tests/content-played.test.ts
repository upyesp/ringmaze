import { describe, expect, it } from 'vitest'
import { GENERATOR_VERSION } from '../src/content/generator'
import { TIMER_PAR_MULTIPLE, timerFor, withinTierBand } from '../src/content/pars'
import { playedMazes, PLAYED_MAZES } from '../src/content/played-mazes'
import { PAR_PIN_DIGITS, TIME_PIN_TICKS } from './helpers/platform'
import { TICK_MS } from './helpers/drive'
import type { Route } from '../src/content/solver'
import { verifySeed, type CuratedMaze } from '../src/content/verify'
import { TIERS, TIER_RULES, type Tier } from '../src/content/tiers'

/**
 * Solving simulates physics for real (a replay per Maze), so the
 * verification pins below allow for it — thirty seeded solves.
 */
const SOLVING_MS = 420_000

/**
 * A fresh solve must reproduce the checked-in Route: its structure
 * exactly (step count, Ring, Wall, Gate and role are content
 * identities), its rotations at the game's display precision (computed
 * physics — see tests/helpers/platform.ts).
 */
const expectRouteMatches = (entry: CuratedMaze, checkedIn: Route, fresh: Route): void => {
  const label = `${entry.tier} ${entry.seed}`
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

describe('the played set of Mazes', () => {
  it('is the full sixty Mazes, ten per Tier, in progression order', () => {
    expect(PLAYED_MAZES).toHaveLength(60)
    const perTier = {
      'warm-up': 10,
      traps: 10,
      'against-the-clock': 10,
      dense: 10,
      ramps: 10,
      'black-hole': 10,
    } as const
    let index = 0
    for (const tier of TIERS) {
      const ofTier = PLAYED_MAZES.filter((maze) => maze.tier === tier)
      expect(ofTier, tier).toHaveLength(perTier[tier])
      ofTier.forEach((maze, position) => {
        expect(maze.number, `${tier} #${position + 1}`).toBe(position + 1)
        expect(PLAYED_MAZES[index++]?.tier, `entry ${index - 1} follows its Tier's block`).toBe(tier)
      })
    }
  })

  it('carries real generated content, never the hand-made dev fixture', () => {
    for (const entry of PLAYED_MAZES) {
      expect(entry.generatorVersion).toBe(GENERATOR_VERSION)
      expect(entry.generatorVersion).toBeGreaterThan(0)
      expect(TIER_RULES[entry.tier].timer).toBe(entry.timerMs !== null)
    }
  })

  it('derives each Timer from the same pars — three times the Solve Time par', () => {
    for (const entry of PLAYED_MAZES) {
      expect(entry.timerMs).toBe(timerFor(entry.tier, entry.pars))
      if (entry.timerMs !== null) {
        expect(entry.timerMs).toBe(entry.pars.solveTimeParMs * TIMER_PAR_MULTIPLE)
      }
    }
  })

  it('keeps every par within its Tier band', () => {
    for (const entry of PLAYED_MAZES) {
      expect(withinTierBand(entry.tier, entry.pars), `${entry.tier} ${entry.seed}`).toBe(true)
    }
  })

  it('regenerates each Maze from its Seed at runtime, deterministically', () => {
    const mazes = playedMazes()
    expect(mazes).toHaveLength(PLAYED_MAZES.length)
    for (let i = 0; i < mazes.length; i++) {
      const played = mazes[i]!
      const entry = PLAYED_MAZES[i]!
      expect(played.curated).toBe(entry)
      expect(played.maze.generatorVersion).toBe(entry.generatorVersion)
      expect(played.maze.hasTimer).toBe(TIER_RULES[entry.tier].timer)
    }
    // The same seeds always make the same Mazes (ADR 0002).
    const again = playedMazes()
    expect(JSON.stringify(again)).toBe(JSON.stringify(mazes))
  })

  it('matches the pipeline: each entry still curates, with exactly its checked-in pars', { timeout: SOLVING_MS }, () => {
    for (const entry of PLAYED_MAZES) {
      const verdict = verifySeed(entry.seed, entry.tier as Tier)
      expect(verdict, `${entry.tier} ${entry.seed} must still curate`).not.toBeNull()
      // Both pars are computed physics, pinned at the game's display
      // precision: the Rotation par is a libm-sensitive float, the Solve
      // Time par a tick-quantised one (two ticks of cross-platform drift
      // measured). See tests/helpers/platform.ts for the numbers.
      expect(verdict?.pars.rotationPar).toBeCloseTo(entry.pars.rotationPar, PAR_PIN_DIGITS)
      expect(Math.abs(verdict!.pars.solveTimeParMs - entry.pars.solveTimeParMs)).toBeLessThanOrEqual(
        TIME_PIN_TICKS * TICK_MS,
      )
    }
  })

  it("carries each played Maze's checked-in Route exactly as a fresh solve produces it", { timeout: SOLVING_MS }, () => {
    // The Route is content (ADR 0002: the solver's route supplies the
    // Maze's Pars and its Hints); this pin keeps the checked-in steps
    // what the solver verifies, so a Hint can never point at a step the
    // solver did not play. Identities are compared exactly; rotations
    // are computed physics and pinned at display precision, because
    // JSON-string equality of the floats is not a portable invariant:
    // ubuntu solved warm-up:sassafras 1.26×10⁻³ rad off the checked-in
    // rotation (issue #33; see tests/helpers/platform.ts).
    for (const played of playedMazes()) {
      const solved = verifySeed(played.curated.seed, played.curated.tier as Tier)
      expect(solved, `${played.curated.tier} ${played.curated.seed} must still solve`).not.toBeNull()
      expectRouteMatches(played.curated, played.route, solved!.route)
      // A route ends at Home: its last step aligns a home Gate.
      const last = played.route.steps[played.route.steps.length - 1]
      expect(last?.wall).toBe('home')
      expect(last?.role).toBe('align')
    }
  })
})
