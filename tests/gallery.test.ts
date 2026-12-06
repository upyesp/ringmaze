import { describe, expect, it } from 'vitest'
import type { Tier } from '../src/content/tiers'
import { playedMazes } from '../src/content/played-mazes'
import { InMemoryProgressAdapter, mazeStorageKey, ProgressStore } from '../src/session/progress'
import { isUnlocked } from '../src/session/gallery'

/**
 * A synthetic progression (10 Warm-Up, then 2 Traps) for the rules that
 * must hold across a Tier boundary regardless of how many Mazes are
 * loaded. Maze models repeat — the unlock rule reads only curated keys —
 * but the Seeds are distinct so each Maze keys its own bests.
 */
const progressionFixture = (): { curated: PlayedMaze['curated']; maze: PlayedMaze['maze'] }[] => {
  const base = playedMazes()[0]!
  const traps = playedMazes().find((played) => played.curated.tier === 'traps')!
  const entries: { tier: Tier; count: number }[] = [
    { tier: 'warm-up', count: 10 },
    { tier: 'traps', count: 2 },
  ]
  return entries.flatMap(({ tier, count }, tierIndex) =>
    Array.from({ length: count }, (_, n) => ({
      curated: { ...(tierIndex === 0 ? base.curated : traps.curated), tier, number: n + 1, seed: `${tier}-synthetic-${n}` },
      maze: tierIndex === 0 ? base.maze : traps.maze,
    })),
  )
}
type PlayedMaze = ReturnType<typeof playedMazes>[number]

/** The real played set, regenerated from its seeds (deterministic content). */
const mazes = playedMazes()

const store = (record: { key: string; stars: number }[] = []): ProgressStore => {
  const progress = new ProgressStore(new InMemoryProgressAdapter())
  for (const { key, stars } of record) {
    progress.recordSolve(key, stars, 1000)
  }
  return progress
}

describe('the sequential unlock rule', () => {
  it('unlocks the first Maze always, with nothing recorded', () => {
    expect(isUnlocked(store(), mazes, 0)).toBe(true)
  })

  it('keeps every later Maze locked while nothing has been solved', () => {
    expect(isUnlocked(store(), mazes, 1)).toBe(false)
    expect(isUnlocked(store(), mazes, 2)).toBe(false)
  })

  it('unlocks Maze n+1 only when Maze n has at least one Star', () => {
    const first = mazes[0]!
    const key = mazeStorageKey(first.curated.tier, first.curated.seed)
    // One Star for the first Maze: the second unlocks, the third does not.
    const oneStar = store([{ key, stars: 1 }])
    expect(isUnlocked(oneStar, mazes, 1)).toBe(true)
    expect(isUnlocked(oneStar, mazes, 2)).toBe(false)
    // More Stars never unlock further ahead: the rule is sequential.
    const threeStars = store([{ key, stars: 3 }])
    expect(isUnlocked(threeStars, mazes, 1)).toBe(true)
    expect(isUnlocked(threeStars, mazes, 3)).toBe(false)
  })

  it('unlocks across a Tier boundary by the same rule', () => {
    // The last Warm-Up Maze solved unlocks the first Traps Maze.
    const mazes = progressionFixture()
    const tenth = mazes[9]!
    const key = mazeStorageKey(tenth.curated.tier, tenth.curated.seed)
    const progress = store([{ key, stars: 1 }])
    expect(isUnlocked(progress, mazes, 10)).toBe(true)
    expect(isUnlocked(progress, mazes, 11)).toBe(false)
  })

  it('survives a reload: unlock state is read back from the store', () => {
    const adapter = new InMemoryProgressAdapter()
    const first = mazes[0]!
    new ProgressStore(adapter).recordSolve(mazeStorageKey(first.curated.tier, first.curated.seed), 2, 900)
    // A brand-new store over the same device adapter — a reload.
    const reloaded = new ProgressStore(adapter)
    expect(isUnlocked(reloaded, mazes, 1)).toBe(true)
    expect(isUnlocked(reloaded, mazes, 2)).toBe(false)
  })

  it('resets when the stored data is gone: a cleared Maze locks again', () => {
    const adapter = new InMemoryProgressAdapter()
    const first = mazes[0]!
    new ProgressStore(adapter).recordSolve(mazeStorageKey(first.curated.tier, first.curated.seed), 2, 900)
    adapter.write('ringmaze.progress.v1', '{"version":99,"bestStars":{}}')
    const reset = new ProgressStore(adapter)
    expect(isUnlocked(reset, mazes, 1)).toBe(false)
  })

  it('answers false outside the played set', () => {
    expect(isUnlocked(store(), mazes, -1)).toBe(false)
    expect(isUnlocked(store(), mazes, mazes.length)).toBe(false)
  })
})
