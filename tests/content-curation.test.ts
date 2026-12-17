import { describe, expect, it } from 'vitest'
import { generateMaze, GENERATOR_VERSION } from '../src/content/generator'
import {
  PAR_MARGIN,
  STRAIGHT_DROP_ROTATION_PAR,
  TIER_PAR_BANDS,
  TIMER_PAR_MULTIPLE,
  timerFor,
  withinTierBand,
  type Pars,
} from '../src/content/pars'
import { createHandmadeMaze, MIN_GAP_UNITS, minOpeningUnits, type MazeModel } from '../src/content/maze'
import { playedMazes } from '../src/content/played-mazes'
import { curateSeed, judgeMaze, toCuratedList, type Rejection, type VerifiedMaze } from '../src/content/verify'
import { TIERS, type Tier } from '../src/content/tiers'

const pars = (rotationPar: number, solveTimeParMs = 4000): Pars => ({ rotationPar, solveTimeParMs })

/** A verified Maze carrying a given model, with in-band Pars. */
const verifiedOnMaze = (maze: MazeModel, key: string, tier: Tier): VerifiedMaze => ({
  ...verifiedWith(key, tier, 5),
  maze,
})

/** A verified Maze with given Pars, for judging without solving. */
const verifiedWith = (key: string, tier: Tier, routeRotation: number, solveTimeMs = 4000): VerifiedMaze => ({
  key,
  tier,
  contentVersion: GENERATOR_VERSION,
  maze: generateMaze(key, tier),
  route: { steps: [], rotation: routeRotation },
  pars: pars(routeRotation * (1 + PAR_MARGIN), solveTimeMs * (1 + PAR_MARGIN)),
  timer: tier === 'against-the-clock',
  validations: 1,
})

describe('Pars bands and the Timer', () => {
  it('rise with the launch Tiers, and never admit a straight drop', () => {
    // The launch Tiers' floors rise. The expansion Tiers' bands are set
    // per their mechanics (pars.ts: Dense's extra passages shorten
    // routes; the Jump and the pull carry their Tiers' difficulty), so
    // they hold their own floors and ceilings instead of rising on.
    for (let i = 1; i < 3; i++) {
      const lower = TIER_PAR_BANDS[TIERS[i - 1]!]
      const higher = TIER_PAR_BANDS[TIERS[i]!]
      expect(higher.rotationPar[0]).toBeGreaterThanOrEqual(lower.rotationPar[0])
      expect(higher.rotationPar[1]).toBeGreaterThanOrEqual(lower.rotationPar[1])
      expect(higher.solveTimeParMs[0]).toBeGreaterThanOrEqual(lower.solveTimeParMs[0])
      expect(higher.solveTimeParMs[1]).toBeGreaterThanOrEqual(lower.solveTimeParMs[1])
    }
    expect(TIER_PAR_BANDS.dense).toEqual({ rotationPar: [1, 10], solveTimeParMs: [1500, 10_000] })
    expect(TIER_PAR_BANDS.ramps).toEqual({ rotationPar: [1.5, 12], solveTimeParMs: [1500, 12_000] })
    expect(TIER_PAR_BANDS['black-hole']).toEqual({ rotationPar: [1.5, 12], solveTimeParMs: [1500, 12_000] })
    for (const tier of TIERS) {
      expect(TIER_PAR_BANDS[tier].rotationPar[0]).toBeGreaterThanOrEqual(STRAIGHT_DROP_ROTATION_PAR)
    }
  })

  it('are inclusive at both ends', () => {
    const band = TIER_PAR_BANDS.traps
    expect(withinTierBand('traps', pars(band.rotationPar[0], band.solveTimeParMs[0]))).toBe(true)
    expect(withinTierBand('traps', pars(band.rotationPar[1], band.solveTimeParMs[1]))).toBe(true)
    expect(withinTierBand('traps', pars(band.rotationPar[1] + 0.01, band.solveTimeParMs[1]))).toBe(false)
    expect(withinTierBand('traps', pars(band.rotationPar[0], band.solveTimeParMs[0] - 1))).toBe(false)
  })

  it('set the Timer at a multiple of the Solve Time par, only where the Tier has one', () => {
    expect(timerFor('against-the-clock', pars(5, 4000))).toBe(4000 * TIMER_PAR_MULTIPLE)
    expect(timerFor('warm-up', pars(5, 4000))).toBeNull()
    expect(timerFor('traps', pars(5, 4000))).toBeNull()
  })
})

describe('curation', () => {
  const rejectionOf = (tier: Tier, routeRotation: number, solveTimeMs = 4000): Rejection | null =>
    judgeMaze(verifiedWith('aldford', tier, routeRotation, solveTimeMs), 'aldford', tier).rejection

  it('rejects an unsolvable Maze', () => {
    expect(judgeMaze(null, 'aldford', 'warm-up').rejection).toBe('unsolvable')
  })

  it('rejects a straight drop: a route that turns almost nothing after release', () => {
    expect(rejectionOf('warm-up', 0)).toBe('straight-drop')
    expect(rejectionOf('warm-up', STRAIGHT_DROP_ROTATION_PAR / (1 + PAR_MARGIN) - 0.01)).toBe('straight-drop')
  })

  it('rejects a Maze whose narrowest opening is below the minimum gap', () => {
    // A hand-cut hairline: the home wall's only Gate at 0.1 rad spans
    // 0.1 × 2 × 70 = 14 units — Traps 6's rendering hairline, below ADR
    // 0015's 16.68-unit floor. Version 1's generator cannot produce such
    // an opening, so the test judges a hand-made Maze: the floor must
    // bind every future generator version, not just today's output.
    const handmade = createHandmadeMaze()
    const hairline: MazeModel = {
      ...handmade,
      inner: { ...handmade.inner, innerWall: { ...handmade.inner.innerWall, gates: [{ angle: 0, halfAngle: 0.1 }] } },
    }
    expect(judgeMaze(verifiedOnMaze(hairline, 'aldford', 'traps'), 'aldford', 'traps').rejection).toBe('below-min-gap')
  })

  it('passes every played Maze through the minimum-gap check', () => {
    // The shipped thirty were curated before the floor joined the
    // pipeline; the check must accept every one of them, measured on
    // the generated model, not assumed from the gap-size tests.
    for (const { curated, maze, route } of playedMazes()) {
      const key = `${curated.tier}:${curated.number}`
      expect(minOpeningUnits(maze), `${key} narrowest opening`).toBeGreaterThanOrEqual(MIN_GAP_UNITS)
      const verified: VerifiedMaze = {
        key,
        tier: curated.tier,
        contentVersion: curated.contentVersion,
        maze,
        route,
        pars: curated.pars,
        timer: curated.timerMs !== null,
        validations: 1,
      }
      expect(judgeMaze(verified, key, curated.tier).rejection, key).toBeNull()
    }
  })

  it('rejects Pars outside the Tier\'s band, above the floor or beyond the ceiling', () => {
    // Above a straight drop but below Against the Clock's floor.
    expect(rejectionOf('against-the-clock', 1.2)).toBe('par-outside-band')
    expect(rejectionOf('traps', 12)).toBe('par-outside-band')
    expect(rejectionOf('warm-up', 5, 60_000)).toBe('par-outside-band')
    expect(rejectionOf('warm-up', 5)).toBeNull()
    expect(rejectionOf('traps', 5)).toBeNull()
    expect(rejectionOf('against-the-clock', 5)).toBeNull()
  })

  it('keeps a real seed whose best route is a straight drop out of content', () => {
    // quiet-harbour in Against the Clock: a moat Gate sits under the rim
    // Pocket at an Entry alignment and the Ball runs Home with no
    // counted turn.
    const verdict = curateSeed('quiet-harbour', 'against-the-clock')
    expect(verdict.verified).not.toBeNull()
    expect(verdict.verified!.route.rotation).toBeLessThan(STRAIGHT_DROP_ROTATION_PAR / (1 + PAR_MARGIN))
    expect(verdict.rejection).toBe('straight-drop')
  }, 60_000)

  it('accepts real seeds of every Tier', () => {
    // Representatives re-picked when the Inner Paddle's reach moved
    // (ADR 0023): under the longer face the solver's raw routes grow
    // (more alignment sweep), and several former seeds — bramble and
    // aldford warm-up, bramble against-the-clock — now land outside the
    // Tier bands, correctly rejected. The played files re-transcribed
    // within their bands; these raw seeds still clear curation whole.
    for (const [seed, tier] of [['quiet-harbour', 'warm-up'], ['spindle', 'traps'], ['zephyr-42', 'against-the-clock']] as const) {
      const verdict = curateSeed(seed, tier)
      expect(verdict.rejection, `${tier} ${seed}`).toBeNull()
    }
  }, 60_000)

  it('numbers the curated list per Tier and carries each Timer', () => {
    const verdicts = [
      judgeMaze(verifiedWith('rye', 'against-the-clock', 5), 'rye', 'against-the-clock'),
      judgeMaze(verifiedWith('aldford', 'warm-up', 5), 'aldford', 'warm-up'),
      judgeMaze(null, 'mistral', 'against-the-clock'),
      judgeMaze(verifiedWith('solstice', 'warm-up', 5), 'solstice', 'warm-up'),
      judgeMaze(verifiedWith('kiln', 'traps', 5), 'kiln', 'traps'),
    ]
    const list = toCuratedList(verdicts)
    expect(list.map((maze) => [maze.tier, maze.number])).toEqual([
      ['warm-up', 1],
      ['warm-up', 2],
      ['traps', 1],
      ['against-the-clock', 1],
    ])
    for (const maze of list) {
      expect(maze.contentVersion).toBe(GENERATOR_VERSION)
      expect(maze.timerMs).toBe(maze.tier === 'against-the-clock' ? maze.pars.solveTimeParMs * TIMER_PAR_MULTIPLE : null)
    }
  })
})
