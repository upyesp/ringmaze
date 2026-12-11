import { describe, expect, it } from 'vitest'
import { GENERATOR_VERSION } from '../src/content/generator'
import { TIMER_PAR_MULTIPLE, timerFor, withinTierBand } from '../src/content/pars'
import { playedMazes, PLAYED_MAZES } from '../src/content/played-mazes'
import type { Route } from '../src/content/solver'
import { verifySeed, type CuratedMaze } from '../src/content/verify'
import { TIERS, TIER_RULES, type Tier } from '../src/content/tiers'

/**
 * Solving simulates physics for real (a replay per Maze), so the
 * verification pins below allow for it — thirty seeded solves.
 */
const SOLVING_MS = 420_000

/**
 * Decimal places for pins on computed physics floats (libm-sensitive:
 * Math.atan2/sin/cos/exp/hypot rounding legitimately differs per
 * platform). Five places — a 5×10⁻⁶ window — sits comfortably above
 * the worst cross-platform drift the pipeline has produced while
 * staying orders of magnitude below real content drift.
 *
 * Observed drift (ubuntu/node 22 vs macOS/node 26, byte-identical
 * solver code): CI run 47717410960 failed the old 12-decimals pin on
 * warm-up:sassafras — rotationPar solved to 6.2052790510715745 against
 * the checked-in 6.205279020602305, a 3.05×10⁻⁸ difference — and its
 * route step 4 rotation at 2.65×10⁻⁸. The earlier run 47715130070 had
 * failed exact equality on warm-up:t-1000 at only 2 ULPs (≈4×10⁻¹⁵).
 * The route rotations are simulation-derived: the solver's validated
 * driver turns Rings until the simulated Ball crosses each target on a
 * tick boundary, so the driver's feedback suppresses libm noise rather
 * than integrating it freely — but how much residual survives at those
 * crossings is chaotic and seed-dependent (observed deltas span seven
 * orders of magnitude), and 22 of the 30 Mazes have never been
 * pin-checked on CI (both failing loops stopped at warm-up:sassafras,
 * the eighth entry). Five decimals clears the observed worst ≈164×,
 * leaving headroom for a seed that amplifies worse than any seen.
 *
 * What the pin must still catch — real content drift, orders of
 * magnitude above the window: any human edit to a checked-in par or
 * route rotation is ≥10⁻³ (200× the window); a solver change that
 * turns one tick more moves a rotation ≈0.033 rad (2 rad/s × one
 * 1/60 s tick); route restructuring (step count, Ring, Wall, Gate,
 * role) is caught by exact pins; a generator change bumps
 * GENERATOR_VERSION, pinned exactly. Negative proof: perturbing one
 * checked-in rotationPar by +0.001 and by +10⁻⁴ both still fail the
 * pin below (ticket #19).
 *
 * The ms pins share this constant safely: solveTimeParMs is
 * tick-quantised — (ticks − releaseTick) × (1000/60) × (1+PAR_MARGIN)
 * — so two platforms either produce a bit-identical float (same tick
 * counts, IEEE-754 multiply is exactly rounded) or differ by a whole
 * tick ≈19.2 ms, which would blow the rotation pin up by ≈0.038 rad
 * at the same time. No ms pin has ever failed on CI (run 47715130070
 * checked entries 1–4 and run 47717410960 entries 1–8, all exact —
 * both failures were rotation-only); the 5×10⁻⁶ window is ~4 million×
 * tighter than one tick of ms drift, so it stays an exact-ticks pin.
 */
const FLOAT_PIN_DIGITS = 5

/**
 * A fresh solve must reproduce the checked-in Route: its structure
 * exactly (step count, Ring, Wall, Gate and role are content
 * identities), its rotations to {@link FLOAT_PIN_DIGITS} decimals
 * (computed physics — see the constant above).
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
    expect(replayed.rotation, `${label} step ${index} rotation`).toBeCloseTo(step.rotation, FLOAT_PIN_DIGITS)
  })
  expect(fresh.rotation, `${label} route rotation`).toBeCloseTo(checkedIn.rotation, FLOAT_PIN_DIGITS)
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
      // Both pars are computed physics: the Rotation par is a
      // libm-sensitive float, the Solve Time par a tick-quantised one
      // (cross-platform it is either bit-identical or a whole ≈19.2 ms
      // tick apart — never ULPs of drift). Both are pinned to
      // FLOAT_PIN_DIGITS decimals — wide enough for platform drift,
      // narrow enough that a real content edit fails (see the constant).
      expect(verdict?.pars.rotationPar).toBeCloseTo(entry.pars.rotationPar, FLOAT_PIN_DIGITS)
      expect(verdict?.pars.solveTimeParMs).toBeCloseTo(entry.pars.solveTimeParMs, FLOAT_PIN_DIGITS)
    }
  })

  it("carries each played Maze's checked-in Route exactly as a fresh solve produces it", { timeout: SOLVING_MS }, () => {
    // The Route is content (ADR 0002: the solver's route supplies the
    // Maze's Pars and its Hints); this pin keeps the checked-in steps
    // what the solver verifies, so a Hint can never point at a step the
    // solver did not play. Identities are compared exactly; rotations
    // are computed physics and pinned to FLOAT_PIN_DIGITS decimals,
    // because JSON-string equality of the floats is not a portable
    // invariant: ubuntu solved warm-up:sassafras step 4 to 2.65×10⁻⁸
    // off the checked-in rotation, and its par to 3.05×10⁻⁸ (CI run
    // 47717410960; see the constant for the full drift history).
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
