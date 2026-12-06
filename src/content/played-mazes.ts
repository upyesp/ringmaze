import { generateMaze, GENERATOR_VERSION } from './generator'
import type { MazeModel } from './maze'
import { timerFor } from './pars'
import type { Route } from './solver'
import type { CuratedMaze } from './verify'
import type { Tier } from './tiers'

/**
 * The played content (spec: "Content pipeline — Curation"): the curated
 * list, checked in as content data, regenerated at runtime from its
 * seeds. This ticket ships the first three curated Mazes of each Tier
 * (nine in all) — enough real Mazes to play end to end ahead of the full
 * thirty; extending the list is a data change produced by
 * `pnpm curation`, never a hand edit.
 *
 * The pars below are the pipeline's verified output for generator
 * version {@link GENERATOR_VERSION} (a content test pins each entry
 * against a fresh solve, so the data cannot silently drift from the
 * generator). The routes are checked in for the same reason: the solver
 * takes seconds of simulation per Maze — far too slow for game start-up
 * or a first Hint — so its verified output travels with the seed, and a
 * content test pins every step against a fresh solve. The hand-made
 * Maze stays out of the played set: it is the physics spike's dev
 * fixture.
 */

/** One played Maze: its checked-in curated entry, its generated model and its solver route. */
export interface PlayedMaze {
  readonly curated: CuratedMaze
  readonly maze: MazeModel
  /** The checked-in Route (ADR 0002: the solver's route supplies the Maze's Pars and its Hints). */
  readonly route: Route
}

/** The played seeds per Tier, in order (Maze numbering is positional). */
const PLAYED_SEEDS: readonly { readonly tier: Tier; readonly seeds: readonly string[] }[] = [
  { tier: 'warm-up', seeds: ['quiet-harbour', 'bramble', 'aldford'] },
  { tier: 'traps', seeds: ['bramble', 'aldford', 't-1000'] },
  { tier: 'against-the-clock', seeds: ['bramble', 'paprika', 'zephyr-42'] },
]

/** The checked-in pars for a seed, as produced by `pnpm curation --count 3`. */
const CURATED_PARS: ReadonlyMap<string, { rotationPar: number; solveTimeParMs: number }> = new Map([
  ['warm-up:quiet-harbour', { rotationPar: 4.376578540111044, solveTimeParMs: 4331.666666666667 }],
  ['warm-up:bramble', { rotationPar: 5.6637490986850345, solveTimeParMs: 5405 }],
  ['warm-up:aldford', { rotationPar: 5.01839084401755, solveTimeParMs: 5002.5 }],
  ['traps:bramble', { rotationPar: 5.032391847893321, solveTimeParMs: 5309.166666666667 }],
  ['traps:aldford', { rotationPar: 1.516356957397761, solveTimeParMs: 2127.5 }],
  ['traps:t-1000', { rotationPar: 2.0206597677743936, solveTimeParMs: 2951.666666666667 }],
  ['against-the-clock:bramble', { rotationPar: 5.1835108207882294, solveTimeParMs: 4197.5 }],
  ['against-the-clock:paprika', { rotationPar: 4.504232124179069, solveTimeParMs: 4887.5 }],
  ['against-the-clock:zephyr-42', { rotationPar: 4.51386124345235, solveTimeParMs: 3545.833333333333 }],
])

/**
 * The played Mazes in progression order: Warm-Up 1–3, Traps 1–3,
 * Against the Clock 1–3. Each Timer is derived from its entry's pars by
 * the pipeline's own rule (`timerFor`), never restated.
 */
export const PLAYED_MAZES: readonly CuratedMaze[] = PLAYED_SEEDS.flatMap(({ tier, seeds }) =>
  seeds.map((seed, index) => {
    const pars = CURATED_PARS.get(`${tier}:${seed}`)
    if (pars === undefined) {
      throw new Error(`no checked-in pars for ${tier}:${seed}`)
    }
    return {
      tier,
      number: index + 1,
      seed,
      generatorVersion: GENERATOR_VERSION,
      pars,
      timerMs: timerFor(tier, pars),
    }
  }),
)

/**
 * The checked-in Routes for the played seeds, as produced by the same
 * pipeline run as {@link CURATED_PARS} (the solver is deterministic, so
 * a fresh solve of the same seed reproduces every step bit for bit).
 * The Route is content (GLOSSARY: it "supplies a Maze's Pars and its
 * Hints"); the Hints ticket consumes it, never re-solves.
 */
const CURATED_ROUTES: ReadonlyMap<string, Route> = new Map([
  ['warm-up:quiet-harbour', {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.624594817317969, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.3242560564636987, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.40572046966177666, role: 'align' },
    ],
    rotation: 3.805720469661778,
  }],
  ['warm-up:bramble', {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 0.37321596066281537, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.020839210512497, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.8427801007648144, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.800000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.28221911548304046, role: 'align' },
    ],
    rotation: 4.924999216247857,
  }],
  ['warm-up:aldford', {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.3890488281449178, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9227112226238918, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.6700104279630323, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.2938076972696191, role: 'align' },
    ],
    rotation: 4.363818125232653,
  }],
  ['traps:bramble', {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.6658392105124964, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.419834072810039, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.44984314908486644, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.7000000000000015, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.22614976212671722, role: 'align' },
    ],
    rotation: 4.3759929112115845,
  }],
  ['traps:aldford', {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.3890488281449178, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: 1.8827406859489195, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0.4936918578040017, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.8248794094983993, role: 'align' },
    ],
    rotation: 1.318571267302401,
  }],
  ['traps:t-1000', {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 2.2621728491050277, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9375328912515974, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.7125279714649677, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: -1.0445674787736356, role: 'align' },
    ],
    rotation: 1.7570954502386034,
  }],
  ['against-the-clock:bramble', {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 0.37321596066281537, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.5695948169531744, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0.8618559073715855, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.3000000000000016, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.34554480635730833, role: 'align' },
    ],
    rotation: 4.507400713728895,
  }],
  ['against-the-clock:paprika', {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: 2.4128077638367182, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1412431878031226, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.6000000000000023, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3167235862426665, role: 'align' },
    ],
    rotation: 3.916723586242669,
  }],
  ['against-the-clock:zephyr-42', {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: -2.3168955776234657, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1111133395854345, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.5610866216791637, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.364010111757663, role: 'align' },
    ],
    rotation: 3.9250967334368267,
  }],
])

/** The checked-in Route of a played Maze; a missing entry is a content bug. */
function routeFor(curated: CuratedMaze): Route {
  const route = CURATED_ROUTES.get(`${curated.tier}:${curated.seed}`)
  if (route === undefined) {
    throw new Error(`no checked-in route for ${curated.tier}:${curated.seed}`)
  }
  return route
}

/**
 * The played Mazes, each regenerated at runtime from its seed
 * (spec: "Mazes [are] regenerated from seeds at runtime, so content is
 * tiny and reproducible"). Deterministic: the same list every call.
 */
export function playedMazes(): PlayedMaze[] {
  return PLAYED_MAZES.map((curated) => ({
    curated,
    maze: generateMaze(curated.seed, curated.tier, curated.generatorVersion),
    route: routeFor(curated),
  }))
}

/** The first played Maze: where a fresh install begins. */
export function firstPlayedMaze(): PlayedMaze {
  const first = playedMazes()[0]
  if (first === undefined) {
    throw new Error('the played set is empty')
  }
  return first
}
