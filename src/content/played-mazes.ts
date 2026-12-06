import { generateMaze, GENERATOR_VERSION } from './generator'
import type { MazeModel } from './maze'
import { timerFor } from './pars'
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
 * generator). The hand-made Maze stays out of the played set: it is the
 * physics spike's dev fixture.
 */

/** One played Maze: its checked-in curated entry and its generated model. */
export interface PlayedMaze {
  readonly curated: CuratedMaze
  readonly maze: MazeModel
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
 * The played Mazes, each regenerated at runtime from its seed
 * (spec: "Mazes [are] regenerated from seeds at runtime, so content is
 * tiny and reproducible"). Deterministic: the same list every call.
 */
export function playedMazes(): PlayedMaze[] {
  return PLAYED_MAZES.map((curated) => ({
    curated,
    maze: generateMaze(curated.seed, curated.tier, curated.generatorVersion),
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
