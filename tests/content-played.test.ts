import { describe, expect, it } from 'vitest'
import { MAZE_FILE_VERSION } from '../src/content/maze-file'
import { TIMER_PAR_MULTIPLE, timerFor, withinTierBand } from '../src/content/pars'
import { DAY_PARS, DAY_ROUTES } from '../src/content/day-set'
import { dayMazeFor, dayMazes, playedMazes, PLAYED_MAZES, puzzleOfDay } from '../src/content/played-mazes'
import { DAY_MAZE_TEXTS, MAZE_TEXTS, TIER_MAZE_TEXTS } from '../src/content/maze-texts'
import { PAR_PIN_DIGITS, TIME_PIN_TICKS } from './helpers/platform'
import { TICK_MS } from './helpers/drive'
import type { Route } from '../src/content/solver'
import { verifyMaze, type CuratedMaze } from '../src/content/verify'
import { TIERS, TIER_RULES } from '../src/content/tiers'

/**
 * Solving simulates physics for real (a replay per Maze), so the
 * verification pins below allow for it — thirty seeded solves.
 */
const SOLVING_MS = 900_000

/** A Maze's key: its identity inside its Tier (ADR 0020). */
const keyOf = (curated: CuratedMaze): string => `${curated.tier}:${curated.number}`

/**
 * Every Maze's verified solve, computed once: solving simulates the
 * whole Attempt, sixty times over, and the two pipeline tests below ask
 * the same solves different questions.
 */
const solves = new Map<string, ReturnType<typeof verifyMaze>>()
const solve = (played: ReturnType<typeof playedMazes>[number]): ReturnType<typeof verifyMaze> => {
  const key = keyOf(played.curated)
  if (!solves.has(key)) {
    solves.set(key, verifyMaze(played.maze, key, played.curated.tier))
  }
  return solves.get(key)!
}

/**
 * A fresh solve must reproduce the checked-in Route: its structure
 * exactly (step count, Ring, Wall, Gate and role are content
 * identities), its rotations at the game's display precision (computed
 * physics — see tests/helpers/platform.ts).
 */
const expectRouteMatches = (entry: CuratedMaze, checkedIn: Route, fresh: Route): void => {
  const label = `${entry.tier} ${entry.number}`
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

  it('is content from Maze files, never the hand-made dev fixture', () => {
    for (const entry of PLAYED_MAZES) {
      // The hand-made fixture is version 0; a Maze file carries the
      // Maze-file language version that parsed it (ADR 0020).
      expect(entry.contentVersion).toBe(MAZE_FILE_VERSION)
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
      expect(withinTierBand(entry.tier, entry.pars), `${entry.tier} ${entry.number}`).toBe(true)
    }
  })

  it('builds each Maze from its own file, in the file order the list pins', () => {
    const mazes = playedMazes()
    expect(mazes).toHaveLength(PLAYED_MAZES.length)
    for (let i = 0; i < mazes.length; i++) {
      const played = mazes[i]!
      const entry = PLAYED_MAZES[i]!
      expect(played.curated).toBe(entry)
      expect(played.maze.contentVersion).toBe(entry.contentVersion)
      expect(played.maze.hasTimer).toBe(TIER_RULES[entry.tier].timer)
      // The parse on the way in is the one the key names.
      expect(keyOf(played.curated)).toBe(`${entry.tier}:${entry.number}`)
    }
    // Parsing is pure: the same bytes always make the same Mazes.
    const again = playedMazes()
    expect(JSON.stringify(again)).toBe(JSON.stringify(mazes))
  })


  it('matches the pipeline: each file still solves, with exactly its checked-in pars', { timeout: SOLVING_MS }, () => {
    for (const played of playedMazes()) {
      const entry = played.curated
      const verdict = solve(played)
      expect(verdict, `${entry.tier} ${entry.number} must still solve`).not.toBeNull()
      // Both pars are computed physics, pinned at the game's display
      // precision: the Rotation par is a libm-sensitive float, the Solve
      // Time par a tick-quantised one (ticks of cross-platform drift, not
      // ULPs). See tests/helpers/platform.ts for the numbers.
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
      const verdict = solve(played)
      expect(verdict, `${played.curated.tier} ${played.curated.number} must still solve`).not.toBeNull()
      expectRouteMatches(played.curated, played.route, verdict!.route)
      // A route ends at Home: its last step aligns a home Gate.
      const last = played.route.steps[played.route.steps.length - 1]
      expect(last?.wall).toBe('home')
      expect(last?.role).toBe('align')
    }
  })
})

describe('the bundled texts and the Day registry beside the played set', () => {
  it('splits the shipped files into the story sixty and the Day collection', () => {
    // The bundle inlines every Maze file (ADR 0020); the assembly reads
    // the two collections apart by path, and each builder still pins
    // its own completeness. (ADR 0025: the Day collection joins the
    // bundle in ticket #77's flip.)
    expect(Object.keys(MAZE_TEXTS)).toHaveLength(60 + 366)
    expect(Object.keys(TIER_MAZE_TEXTS)).toHaveLength(60)
    expect(Object.keys(DAY_MAZE_TEXTS)).toHaveLength(366)
    for (const key of Object.keys(DAY_MAZE_TEXTS)) {
      expect(key.startsWith('./mazes/day/'), `${key} sits under mazes/day/`).toBe(true)
    }
    for (const key of Object.keys(TIER_MAZE_TEXTS)) {
      expect(key.startsWith('./mazes/day/'), `${key} sits outside mazes/day/`).toBe(false)
    }
  })

  it('wires the Day registry with the same checked-in data the tests read from disk', () => {
    expect(dayMazes()).toHaveLength(366)
    const first = dayMazeFor(1)
    expect(first.day).toBe(1)
    expect(first.pars).toBe(DAY_PARS.get('day:001'))
    expect(first.route).toBe(DAY_ROUTES.get('day:001'))
  })

  it('answers the UTC calendar with the shipped Maze of that day', () => {
    // A fixed date — the pin drives the calendar, never the clock
    // (ADR 0025: tests pin dates by driving the clock; here, the Date).
    const midsummer = new Date(Date.UTC(2026, 5, 15))
    expect(puzzleOfDay(midsummer).day).toBe(166)
    expect(puzzleOfDay(midsummer)).toBe(dayMazeFor(166))
  })
})
