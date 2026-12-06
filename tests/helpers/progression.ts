import type { Tier } from '../../src/content/tiers'
import { playedMazes } from '../../src/content/played-mazes'

/** One played-like entry: a curated key and a (reusable) Maze model. */
export type PlayedLike = ReturnType<typeof playedMazes>[number]

/**
 * A synthetic progression (10 Warm-Up, then 2 Traps) for the rules that
 * must hold across a Tier boundary regardless of how many Mazes are
 * loaded. Maze models repeat — the rules read only curated keys — but the
 * Seeds are distinct so each Maze keys its own bests.
 */
export const progressionFixture = (): PlayedLike[] => {
  const base = playedMazes()[0]!
  const traps = playedMazes().find((played) => played.curated.tier === 'traps')!
  const entries: { tier: Tier; count: number; source: PlayedLike }[] = [
    { tier: 'warm-up', count: 10, source: base },
    { tier: 'traps', count: 2, source: traps },
  ]
  return entries.flatMap(({ tier, count, source }) =>
    Array.from({ length: count }, (_, n) => ({
      curated: { ...source.curated, tier, number: n + 1, seed: `${tier}-synthetic-${n}` },
      maze: source.maze,
      // The progression rules read only curated keys; the Maze's own
      // checked-in Route rides along unused.
      route: source.route,
    })),
  )
}
