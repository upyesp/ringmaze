import { describe, expect, it } from 'vitest'
import { playedMazes } from '../src/content/played-mazes'
import { InMemoryProgressAdapter, mazeStorageKey, PROGRESS_STORAGE_KEY, ProgressStore } from '../src/session/progress'
import { formatLifetime, galleryCards, isUnlocked, lifetimeStars, tierSections } from '../src/session/gallery'
import { TIERS } from '../src/content/tiers'
import { progressionFixture } from './helpers/progression'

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
    adapter.write(PROGRESS_STORAGE_KEY, '{"version":99,"bestStars":{}}')
    const reset = new ProgressStore(adapter)
    expect(isUnlocked(reset, mazes, 1)).toBe(false)
  })

  it('answers false outside the played set', () => {
    expect(isUnlocked(store(), mazes, -1)).toBe(false)
    expect(isUnlocked(store(), mazes, mazes.length)).toBe(false)
  })
})

describe('the gallery cards', () => {
  it('lists every loaded Maze in progression order, with its bests', () => {
    const progress = store([{ key: mazeStorageKey('warm-up', 'quiet-harbour'), stars: 2 }])
    progress.recordSolve(mazeStorageKey('warm-up', 'bramble'), 3, 4321)
    const cards = galleryCards(progress, mazes)
    expect(cards).toHaveLength(mazes.length)
    expect(cards.map((card) => card.curated.seed)).toEqual(mazes.map((played) => played.curated.seed))
    expect(cards[0]).toMatchObject({ index: 0, unlocked: true, bestStars: 2, bestSolveTimeMs: 1000 })
    expect(cards[1]).toMatchObject({ index: 1, unlocked: true, bestStars: 3, bestSolveTimeMs: 4321 })
    expect(cards[2]).toMatchObject({ index: 2, unlocked: true, bestStars: null, bestSolveTimeMs: null })
    // The solve reached two ahead only: the rest stay locked.
    expect(cards[3]).toMatchObject({ index: 3, unlocked: false, bestStars: null, bestSolveTimeMs: null })
  })

  it('carries the Maze model each preview renders from', () => {
    const cards = galleryCards(store(), mazes)
    expect(cards[0]?.maze).toBe(mazes[0]?.maze)
  })
})

describe('the lifetime total', () => {
  it('sums best Stars over the loaded Mazes, three each', () => {
    const progress = store([
      { key: mazeStorageKey('warm-up', 'quiet-harbour'), stars: 2 },
      { key: mazeStorageKey('warm-up', 'bramble'), stars: 1 },
    ])
    expect(lifetimeStars(progress, mazes)).toEqual({ earned: 3, total: mazes.length * 3 })
  })

  it('reads "0 / 180" on a fresh device with the sixty Mazes loaded', () => {
    expect(formatLifetime(lifetimeStars(store(), mazes))).toBe('0 / 180')
  })

  it('reads "n / 180" with some Stars earned across the sixty Mazes', () => {
    const progress = store([
      { key: mazeStorageKey('warm-up', 'quiet-harbour'), stars: 3 },
      { key: mazeStorageKey('warm-up', 'bramble'), stars: 2 },
    ])
    expect(formatLifetime(lifetimeStars(progress, mazes))).toBe('5 / 180')
  })
})

describe('the Tier sections', () => {
  it('group the cards into six sections in Tier order, named as content names them', () => {
    const sections = tierSections(galleryCards(store(), mazes))
    expect(sections).toHaveLength(TIERS.length)
    expect(sections.map((section) => section.tier)).toEqual(TIERS)
    expect(sections.map((section) => section.label)).toEqual([
      'Warm-Up',
      'Traps',
      'Against the Clock',
      'Dense',
      'Ramps',
      'Black Hole',
    ])
  })

  it('hold exactly ten cards each, numbered 1 to 10 within the Tier', () => {
    const sections = tierSections(galleryCards(store(), mazes))
    for (const section of sections) {
      expect(section.cards, section.tier).toHaveLength(10)
      expect(section.cards.map((card) => card.curated.number), section.tier).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
      for (const card of section.cards) {
        expect(card.curated.tier, `${section.tier} card's Tier`).toBe(section.tier)
      }
    }
    // The sections together are the whole progression, in order.
    expect(sections.flatMap((section) => section.cards.map((card) => card.index))).toEqual(
      mazes.map((_, index) => index),
    )
  })

  it("keep their Tier's cards when fewer Mazes are loaded; a section may be empty", () => {
    const sections = tierSections(galleryCards(store(), progressionFixture()))
    expect(sections).toHaveLength(TIERS.length)
    expect(sections.map((section) => section.cards.length)).toEqual([10, 2, 0, 0, 0, 0])
    expect(sections[2]?.cards).toEqual([])
  })
})
