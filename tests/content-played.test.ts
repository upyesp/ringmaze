import { describe, expect, it } from 'vitest'
import { GENERATOR_VERSION } from '../src/content/generator'
import { TIMER_PAR_MULTIPLE, timerFor, withinTierBand } from '../src/content/pars'
import { playedMazes, PLAYED_MAZES } from '../src/content/played-mazes'
import { verifySeed } from '../src/content/verify'
import { TIERS, TIER_RULES, type Tier } from '../src/content/tiers'

/**
 * Solving simulates physics for real (a replay per Maze), so the
 * verification pin below allows for it — sixteen seeded solves.
 */
const SOLVING_MS = 420_000

describe('the played set of Mazes', () => {
  it('is the full ten Warm-Up Mazes, then the first three of each other Tier, in progression order', () => {
    expect(PLAYED_MAZES).toHaveLength(16)
    const perTier = { 'warm-up': 10, traps: 3, 'against-the-clock': 3 } as const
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
      expect(verdict?.pars.rotationPar).toBe(entry.pars.rotationPar)
      expect(verdict?.pars.solveTimeParMs).toBe(entry.pars.solveTimeParMs)
    }
  })

  it("carries each played Maze's checked-in Route exactly as a fresh solve produces it", { timeout: SOLVING_MS }, () => {
    // The Route is content (ADR 0002: the solver's route supplies the
    // Maze's Pars and its Hints); this pin keeps the checked-in steps
    // bit-for-bit what the solver verifies, so a Hint can never point at
    // a step the solver did not play. The solver is deterministic, so
    // the same seed reproduces the same floats.
    for (const played of playedMazes()) {
      const solved = verifySeed(played.curated.seed, played.curated.tier as Tier)
      expect(solved, `${played.curated.tier} ${played.curated.seed} must still solve`).not.toBeNull()
      expect(JSON.stringify(played.route)).toBe(JSON.stringify(solved?.route))
      // A route ends at Home: its last step aligns a home Gate.
      const last = played.route.steps[played.route.steps.length - 1]
      expect(last?.wall).toBe('home')
      expect(last?.role).toBe('align')
    }
  })
})
