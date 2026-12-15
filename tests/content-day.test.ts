import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DAY_PARS, DAY_ROUTES } from '../src/content/day-set'
import {
  DAY_COLLECTION,
  DAY_COUNT,
  DAY_NUMBERS,
  dayFileName,
  dayKey,
  dayOfKey,
  dayProvenanceLine,
  daySeed,
} from '../src/content/day-identity'
import { GENERATOR_VERSION, generateMaze } from '../src/content/generator'
import { loadMazeFile, MAZE_FILE_VERSION, serializeMazeFile, toMazeFileContent, type MazeFile } from '../src/content/maze-file'
import { MIN_GAP_UNITS, minOpeningUnits } from '../src/content/maze'
import { PAR_MARGIN, STRAIGHT_DROP_ROTATION_PAR } from '../src/content/pars'
import { TIER_RULES } from '../src/content/tiers'
import { verifyMaze } from '../src/content/verify'
import { PAR_PIN_DIGITS, TIME_PIN_TICKS } from './helpers/platform'
import { TICK_MS } from './helpers/drive'
import type { Route } from '../src/content/solver'

/**
 * The Day collection (ADR 0025): 366 Maze files under
 * `src/content/mazes/day/`, generated once from the named seeds
 * `daily-001`…`daily-366` at the Warm-Up Tier's generator ranges —
 * belonging to no Tier — with their Pars and Routes checked in as
 * transcription data under `day:NNN` keys, exactly like the story
 * sixty's. These tests are the collection's standing guard: identity,
 * the Warm-Up curation criteria, uniqueness across the set, the
 * checked-in data's completeness and band, the ADR's PR canary (every
 * 20th, plus boundaries 1, 60, 366), and byte-exact regeneration from
 * the seeds. The scheduled full-Day replay (ADR 0025) re-solves all
 * 366; this file pins only the canary.
 */

const DAY_DIR = new URL('../src/content/mazes/day/', import.meta.url)

/** Every day file, parsed once: keyed by its day number. */
const files: ReadonlyMap<number, MazeFile> = new Map(
  readdirSync(DAY_DIR).map((name) => {
    const file = loadMazeFile(readFileSync(new URL(name, DAY_DIR), 'utf8'))
    return [file.meta.number, file]
  }),
)

/** The canary the ADR pins in PR tests: every 20th, plus boundaries 1, 60, 366. */
const CANARY_DAYS: readonly number[] = [...new Set([...DAY_NUMBERS.filter((day) => day % 20 === 0), 1, 60, 366])].sort(
  (a, b) => a - b,
)

/**
 * A fresh solve must reproduce the checked-in Route: structure exactly,
 * rotations at the game's display precision (the same pin the played
 * sixty carry — tests/helpers/platform.ts).
 */
const expectRouteMatches = (label: string, checkedIn: Route, fresh: Route): void => {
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

describe('the Day collection of Mazes', () => {
  it('is exactly the 366 day Mazes, one file per ordinal day, each declaring itself a Day Maze', () => {
    expect([...files.keys()]).toHaveLength(DAY_COUNT)
    for (const day of DAY_NUMBERS) {
      const file = files.get(day)
      expect(file, `day ${day} (${dayFileName(day)}) exists`).toBeDefined()
      expect(file!.meta.collection, `day ${day}`).toBe(DAY_COLLECTION)
      expect(file!.meta.tier, `day ${day} belongs to no Tier`).toBeUndefined()
      expect(file!.meta.number, `${dayFileName(day)} names its own day`).toBe(day)
      expect(file!.meta.customId, `day ${day} is not player-authored`).toBeUndefined()
      expect(file!.meta.name, `day ${day} carries no name line`).toBeUndefined()
    }
  })

  it('is built to the Warm-Up generator ranges with none of a Tier’s mechanics', () => {
    const warmUp = TIER_RULES['warm-up']
    const inRange = (count: number, range: { readonly min: number; readonly max: number }): boolean =>
      count >= range.min && count <= range.max
    for (const day of DAY_NUMBERS) {
      const maze = files.get(day)!.maze
      const label = `day ${day}`
      expect(maze.contentVersion, label).toBe(MAZE_FILE_VERSION)
      // The mechanics: no Timer, gravity down (the parser enforces both
      // against the Day collection's rules; the model says so too).
      expect(maze.hasTimer, label).toBe(warmUp.timer)
      expect(maze.gravityMode, label).toBeUndefined()
      // Warm-Up's counts: no Traps, no Ramp/Chasm pairs, the fewest
      // Gates, the fixed two Pockets (rim Cove plus hub funnel).
      expect(maze.outer.traps, label).toHaveLength(warmUp.traps.min)
      expect(maze.jumps, label).toBeUndefined()
      expect(inRange(maze.outer.outerWall.gates.length, warmUp.rimGates), label).toBe(true)
      expect(inRange(maze.outer.innerWall.gates.length, warmUp.moatGates), label).toBe(true)
      expect(maze.inner.outerWall.gates.length, label).toBeGreaterThanOrEqual(warmUp.transferGates.min)
      expect(maze.inner.outerWall.gates.length, label).toBeLessThanOrEqual(warmUp.transferGates.max)
      expect(maze.inner.innerWall.gates.length, label).toBeGreaterThanOrEqual(warmUp.homeGates.min)
      expect(maze.inner.innerWall.gates.length, label).toBeLessThanOrEqual(warmUp.homeGates.max)
      expect(maze.pockets, label).toHaveLength(warmUp.pockets.min)
    }
  })

  it('carries its provenance header: the seed and generator it was transcribed from', () => {
    for (const day of DAY_NUMBERS) {
      const provenance = files.get(day)!.meta.provenance
      expect(provenance[0], `day ${day}`).toBe(dayProvenanceLine(day, GENERATOR_VERSION))
      // Any repair the transcription made is recorded after the seed.
      for (const line of provenance.slice(1)) {
        expect(line.startsWith('# nudged:'), `day ${day} records its nudge: ${line}`).toBe(true)
      }
    }
  })

  it('round-trips byte for byte: parsing never rewrites a shipped Day file', () => {
    for (const day of DAY_NUMBERS) {
      const text = readFileSync(new URL(dayFileName(day), DAY_DIR), 'utf8')
      const file = files.get(day)!
      expect(serializeMazeFile(file), `day ${day}`).toBe(text)
    }
  })

  it('keeps every opening at or above the minimum gap', () => {
    for (const day of DAY_NUMBERS) {
      const maze = files.get(day)!.maze
      expect(minOpeningUnits(maze), `day ${day}`).toBeGreaterThanOrEqual(MIN_GAP_UNITS)
    }
  })
})

describe('uniqueness across the Day collection', () => {
  it('never repeats a placement: all 366 Mazes differ', () => {
    // The signature is the file's placement — everything the language
    // carries — in file order. Two Mazes are the same Maze when it
    // matches, whatever their headers say.
    const signature = (file: MazeFile): string =>
      JSON.stringify([
        file.content.gates.map((gate) => [gate.wall, gate.degree, gate.span]),
        file.content.paddles.map((paddle) => [paddle.ring, paddle.degree]),
        file.content.traps.map((trap) => [trap.degree, trap.span]),
        file.content.coves.map((cove) => cove.degree),
        file.content.pocket?.degree,
        file.content.jumps.map((jump) => [jump.from, jump.to]),
      ])
    const seen = new Map<string, number>()
    for (const day of DAY_NUMBERS) {
      const mark = signature(files.get(day)!)
      const first = seen.get(mark)
      expect(first, `day ${day} repeats day ${first}'s placement`).toBeUndefined()
      seen.set(mark, day)
    }
    expect(seen.size).toBe(DAY_COUNT)
  })
})

describe('the Day collection’s checked-in data', () => {
  it('pins pars and a Route for every day under its day:NNN key, and nothing else', () => {
    const keys = DAY_NUMBERS.map(dayKey)
    expect([...DAY_PARS.keys()]).toEqual(keys)
    expect([...DAY_ROUTES.keys()]).toEqual(keys)
    expect(DAY_PARS.size).toBe(DAY_COUNT)
    expect(DAY_ROUTES.size).toBe(DAY_COUNT)
    // The key rule round-trips: a registry key always finds its day.
    for (const day of DAY_NUMBERS) {
      expect(dayOfKey(dayKey(day)), `key of day ${day}`).toBe(day)
    }
    expect(dayOfKey('warm-up:1')).toBeUndefined()
    expect(dayOfKey('day:7')).toBeUndefined()
  })

  it('stores no Timer: the collection is Warm-Up rules, and Warm-Up has none', () => {
    for (const [key, pars] of DAY_PARS) {
      expect(Object.keys(pars).sort(), key).toEqual(['rotationPar', 'solveTimeParMs'])
    }
  })

  it('never lets a Day Maze be a straight drop: the Rotation par clears the spec floor', () => {
    // The Day collection is in no Tier (ADR 0025), so the story
    // curation's Tier band — which orders the six Tiers against one
    // another — is not its criterion; the spec's straight-drop floor is.
    // (Generation logs out-of-band pars as a note: a fixed seed can be
    // nudged by degrees, not re-routed by them, and no seed is skipped.)
    for (const [key, pars] of DAY_PARS) {
      expect(pars.rotationPar, key).toBeGreaterThanOrEqual(STRAIGHT_DROP_ROTATION_PAR)
      expect(pars.solveTimeParMs, key).toBeGreaterThan(0)
    }
  })

  it('carries each Route in the shape the solver produces, priced with the one margin', () => {
    for (const [key, route] of DAY_ROUTES) {
      // Release, drop, then the counted steps, the last of which lands
      // a home Gate (the same route shape the played sixty pin).
      expect(route.steps.length, key).toBeGreaterThanOrEqual(4)
      expect(route.steps[0]?.wall, key).toBe('entry')
      expect(route.steps[1]?.wall, key).toBe('transfer')
      const last = route.steps[route.steps.length - 1]
      expect(last?.wall, key).toBe('home')
      expect(last?.role, key).toBe('align')
      const counted = route.steps.slice(2).reduce((sum, step) => sum + Math.abs(step.rotation), 0)
      expect(route.rotation, `${key} rotation`).toBeCloseTo(counted, 9)
      const pars = DAY_PARS.get(key)!
      expect(pars.rotationPar, `${key} rotation par`).toBeCloseTo(route.rotation * (1 + PAR_MARGIN), 9)
      expect(pars.solveTimeParMs, `${key} time par`).toBeGreaterThan(0)
    }
  })
})

describe(
  'the Day canary (ADR 0025’s PR pin: every 20th, plus boundaries 1, 60, 366)',
  () => {
    /** Twenty fresh solves — the budget is for the runner, not for slower code. */
    const CANARY_MS = 600_000

    it(
      'still solves each canary day, with exactly its checked-in pars',
      { timeout: CANARY_MS },
      () => {
        const solves = new Map<number, ReturnType<typeof verifyMaze>>()
        for (const day of CANARY_DAYS) {
          const file = files.get(day)!
          const key = dayKey(day)
          const verdict = verifyMaze(file.maze, key, 'warm-up')
          expect(verdict, `${key} must still solve`).not.toBeNull()
          solves.set(day, verdict)
          const pars = DAY_PARS.get(key)!
          expect(verdict!.pars.rotationPar, `${key} rotation par`).toBeCloseTo(pars.rotationPar, PAR_PIN_DIGITS)
          expect(
            Math.abs(verdict!.pars.solveTimeParMs - pars.solveTimeParMs),
            `${key} solve time par`,
          ).toBeLessThanOrEqual(TIME_PIN_TICKS * TICK_MS)
        }
        expect(solves.size).toBe(CANARY_DAYS.length)
      },
    )

    it(
      'reproduces each canary Route exactly as a fresh solve produces it',
      { timeout: CANARY_MS },
      () => {
        for (const day of CANARY_DAYS) {
          const file = files.get(day)!
          const key = dayKey(day)
          const verdict = verifyMaze(file.maze, key, 'warm-up')
          expect(verdict, `${key} must still solve`).not.toBeNull()
          expectRouteMatches(key, DAY_ROUTES.get(key)!, verdict!.route)
        }
      },
    )
  },
)

describe('generation determinism', () => {
  it('regenerates each unnudged canary day byte for byte from its seed', () => {
    for (const day of CANARY_DAYS) {
      const text = readFileSync(new URL(dayFileName(day), DAY_DIR), 'utf8')
      if (files.get(day)!.meta.provenance.length > 1) {
        // A nudged file's text is the nudge's, not the seed's alone:
        // its correctness is pinned by the canary solves above and its
        // repair recorded in provenance.
        continue
      }
      const regenerated = serializeMazeFile({
        meta: { collection: DAY_COLLECTION, number: day, provenance: [dayProvenanceLine(day, GENERATOR_VERSION)] },
        content: toMazeFileContent(generateMaze(daySeed(day), 'warm-up', GENERATOR_VERSION)),
      })
      expect(regenerated, `day ${day} regenerates from ${daySeed(day)}`).toBe(text)
    }
  })
})
