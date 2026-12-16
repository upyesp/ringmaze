import { describe, expect, it } from 'vitest'
import { dayMazes, mazeFileFor, playedMazes } from '../src/content/played-mazes'
import type { DayMaze } from '../src/content/day-registry'
import { serializeMazeFile } from '../src/content/maze-file'
import { cloneCustomText } from '../src/session/custom-mazes'
import { InMemoryProgressAdapter, mazeStorageKey, PROGRESS_STORAGE_KEY, ProgressStore } from '../src/session/progress'
import { formatLifetime, galleryCards, gallerySections, isUnlocked, lifetimeStars, tierSections, type CustomSection, type DaySection, type GallerySection } from '../src/session/gallery'
import { TIERS } from '../src/content/tiers'
import { progressionFixture } from './helpers/progression'

/** The real played set, built from its Maze files (deterministic content). */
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
    const key = mazeStorageKey(first.curated.tier, first.curated.number)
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
    const key = mazeStorageKey(tenth.curated.tier, tenth.curated.number)
    const progress = store([{ key, stars: 1 }])
    expect(isUnlocked(progress, mazes, 10)).toBe(true)
    expect(isUnlocked(progress, mazes, 11)).toBe(false)
  })

  it('survives a reload: unlock state is read back from the store', () => {
    const adapter = new InMemoryProgressAdapter()
    const first = mazes[0]!
    new ProgressStore(adapter).recordSolve(mazeStorageKey(first.curated.tier, first.curated.number), 2, 900)
    // A brand-new store over the same device adapter — a reload.
    const reloaded = new ProgressStore(adapter)
    expect(isUnlocked(reloaded, mazes, 1)).toBe(true)
    expect(isUnlocked(reloaded, mazes, 2)).toBe(false)
  })

  it('resets when the stored data is gone: a cleared Maze locks again', () => {
    const adapter = new InMemoryProgressAdapter()
    const first = mazes[0]!
    new ProgressStore(adapter).recordSolve(mazeStorageKey(first.curated.tier, first.curated.number), 2, 900)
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
    const progress = store([{ key: mazeStorageKey('warm-up', 1), stars: 2 }])
    progress.recordSolve(mazeStorageKey('warm-up', 2), 3, 4321)
    const cards = galleryCards(progress, mazes)
    expect(cards).toHaveLength(mazes.length)
    expect(cards.map((card) => card.curated.number)).toEqual(mazes.map((played) => played.curated.number))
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
      { key: mazeStorageKey('warm-up', 1), stars: 2 },
      { key: mazeStorageKey('warm-up', 2), stars: 1 },
    ])
    expect(lifetimeStars(progress, mazes)).toEqual({ earned: 3, total: mazes.length * 3 })
  })

  it('reads "0 / 180" on a fresh device with the sixty Mazes loaded', () => {
    expect(formatLifetime(lifetimeStars(store(), mazes))).toBe('0 / 180')
  })

  it('reads "n / 180" with some Stars earned across the sixty Mazes', () => {
    const progress = store([
      { key: mazeStorageKey('warm-up', 1), stars: 3 },
      { key: mazeStorageKey('warm-up', 2), stars: 2 },
    ])
    expect(formatLifetime(lifetimeStars(progress, mazes))).toBe('5 / 180')
  })

  it('stays the story’s X/180 however many day Stars are earned (ADR 0025)', () => {
    // Day Attempts score normally, but their Stars live under `day:NNN`
    // keys — outside the Tier keys the total reads — so the header's
    // denominator stays the story's sixty × three, never 1278.
    const progress = new ProgressStore(new InMemoryProgressAdapter())
    for (const day of [1, 60, 166, 365, 366]) {
      progress.recordDaySolve(day, 3, 4000)
    }
    expect(formatLifetime(lifetimeStars(progress, mazes))).toBe('0 / 180')
    // The same with story Stars earned alongside: the day Stars add
    // nothing to either number.
    progress.recordSolve(mazeStorageKey('warm-up', 1), 2, 3000)
    expect(formatLifetime(lifetimeStars(progress, mazes))).toBe('2 / 180')
  })

  it('stays deaf to day solves when computing unlocks', () => {
    // Unlock is the previous played Maze's best Stars (spec: sequential
    // unlock); a day solve names no Tier Maze, so it unlocks nothing.
    const progress = new ProgressStore(new InMemoryProgressAdapter())
    progress.recordDaySolve(166, 3, 4000)
    expect(isUnlocked(progress, mazes, 0)).toBe(true)
    expect(isUnlocked(progress, mazes, 1)).toBe(false)
    expect(isUnlocked(progress, mazes, 2)).toBe(false)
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

/** Narrow a section to the Puzzle of the Day one (tests address it by kind). */
const dayOf = (section: GallerySection | undefined): DaySection => {
  if (section === undefined || section.kind !== 'day') {
    throw new Error(`expected the day section, got ${String(section?.kind)}`)
  }
  return section
}

/** The ADR's example date: 15 June 2026 is ordinal day 166 (ADR 0025
 * shares it — “Puzzle of the Day #166 (15 June)”), and 31 December 2028,
 * a leap year's last day, is day 366. Two independent {date → day,
 * label} pairs no implementation gets to recompute. */
const JUNE_15_2026 = new Date(Date.UTC(2026, 5, 15))
const DEC_31_2028 = new Date(Date.UTC(2028, 11, 31))

/** The stored Custom Maze with this id, cloned from a played Maze's
 * file (the store demands a real file: it parses, and demands its name
 * and its own custom id). Route and pars ride from the same played
 * Maze, as a real save's verification products would. */
const saveCustom = (progress: ProgressStore, customId: string, name: string, source: (typeof mazes)[number]): void => {
  const template = serializeMazeFile(mazeFileFor(source.curated))
  progress.saveCustomMaze(customId, {
    fileText: cloneCustomText(template, customId, name),
    route: source.route,
    pars: source.curated.pars,
  })
  return
}

/** Narrow a section to the Custom one (tests address it by kind). */
const customOf = (section: GallerySection | undefined): CustomSection => {
  if (section === undefined || section.kind !== 'custom') {
    throw new Error(`expected the Custom section, got ${String(section?.kind)}`)
  }
  return section
}

describe('the Custom section', () => {
  it('sits after every Tier section — the last section, named', () => {
    const sections = gallerySections(store(), mazes)
    expect(sections).toHaveLength(TIERS.length + 1)
    expect(sections.slice(0, TIERS.length).map((section) => section.kind)).toEqual(Array<string>(TIERS.length).fill('tier'))
    const custom = customOf(sections[sections.length - 1])
    expect(custom.label).toBe('Custom Mazes')
    expect(custom.cards).toEqual([])
  })

  it('always appears, with the New Custom Maze card listing every played Maze as a template', () => {
    const custom = customOf(gallerySections(store(), mazes).at(-1))
    const templates = custom.newCard.templates
    expect(templates).toHaveLength(mazes.length)
    expect(templates[0]).toEqual({ id: 'warm-up:1', kind: 'played', label: 'Warm-Up 1', tier: 'warm-up' })
    expect(templates[mazes.length - 1]).toEqual({
      id: 'black-hole:10',
      kind: 'played',
      label: 'Black Hole 10',
      tier: 'black-hole',
    })
  })

  it('lists stored Customs after the played set as templates, named and with their inherited Tier', () => {
    const progress = store()
    saveCustom(progress, 'abc12345', 'Spiral', mazes[0]!)
    const templates = customOf(gallerySections(progress, mazes).at(-1)).newCard.templates
    expect(templates).toHaveLength(mazes.length + 1)
    expect(templates.at(-1)).toEqual({ id: 'abc12345', kind: 'custom', label: 'Spiral', tier: 'warm-up' })
  })

  it('holds one always-unlocked card per stored Custom, named from its file', () => {
    const progress = store()
    saveCustom(progress, 'abc12345', 'Spiral', mazes[0]!)
    saveCustom(progress, 'zz9876zy', 'Cruel Traps', mazes[10]!)
    const custom = customOf(gallerySections(progress, mazes).at(-1))
    expect(custom.cards.map((card) => card.customId)).toEqual(['abc12345', 'zz9876zy'])
    expect(custom.cards[0]).toMatchObject({ name: 'Spiral', tier: 'warm-up', unlocked: true })
    expect(custom.cards[1]).toMatchObject({ name: 'Cruel Traps', tier: 'traps', unlocked: true })
  })

  it("reads its cards' Stars and Best from the store, keyed by the custom id", () => {
    const progress = store()
    saveCustom(progress, 'abc12345', 'Spiral', mazes[0]!)
    const before = customOf(gallerySections(progress, mazes).at(-1))
    expect(before.cards[0]).toMatchObject({ bestStars: null, bestSolveTimeMs: null })
    // A solve on the Custom Maze, as the store records it: its own key.
    progress.recordSolve('abc12345', 2, 4321)
    const after = customOf(gallerySections(progress, mazes).at(-1))
    expect(after.cards[0]).toMatchObject({ bestStars: 2, bestSolveTimeMs: 4321 })
  })

  it('offers the Import entry beside the New card (spec story 38) — the label the screen renders', () => {
    const custom = customOf(gallerySections(store(), mazes).at(-1))
    expect(custom.importEntry.label).toBe('Import Custom Maze')
  })

  it("carries the Maze model each card's Preview renders from", () => {
    const progress = store()
    saveCustom(progress, 'abc12345', 'Spiral', mazes[0]!)
    const card = customOf(gallerySections(progress, mazes).at(-1)).cards[0]!
    expect(card.maze).toEqual(mazeFileFor(mazes[0]!.curated).maze)
  })

  it('offers Play, Edit, Share and Delete on each card, in order', () => {
    const progress = store()
    saveCustom(progress, 'abc12345', 'Spiral', mazes[0]!)
    const actions = customOf(gallerySections(progress, mazes).at(-1)).cards[0]!.actions
    expect(actions.map((action) => action.kind)).toEqual(['play', 'edit', 'share', 'delete'])
    expect(actions.map((action) => action.label)).toEqual(['Play', 'Edit', 'Share', 'Delete'])
  })

  it('offers Verify ahead of Play only while the Custom is Unverified (ticket #55)', () => {
    const progress = store()
    // An imported, never-verified Custom: stored whole, no Route yet.
    progress.importCustomMaze(cloneCustomText(serializeMazeFile(mazeFileFor(mazes[0]!.curated)), 'unver123', 'Pending'))
    const unverified = customOf(gallerySections(progress, mazes).at(-1)).cards[0]!
    expect(unverified.verified).toBe(false)
    expect(unverified.actions.map((action) => action.kind)).toEqual(['verify', 'play', 'edit', 'share', 'delete'])
    expect(unverified.actions.map((action) => action.label)).toEqual(['Verify', 'Play', 'Edit', 'Share', 'Delete'])

    // Verified (the gate's Route and Pars saved): the affordance is gone.
    saveCustom(progress, 'unver123', 'Pending', mazes[0]!)
    const verified = customOf(gallerySections(progress, mazes).at(-1)).cards[0]!
    expect(verified.verified).toBe(true)
    expect(verified.actions.map((action) => action.kind)).toEqual(['play', 'edit', 'share', 'delete'])
  })

  it("makes Delete carry its confirmation's decision data: the id and the Maze name", () => {
    const progress = store()
    saveCustom(progress, 'abc12345', 'Spiral', mazes[0]!)
    const actions = customOf(gallerySections(progress, mazes).at(-1)).cards[0]!.actions
    const del = actions.find((action) => action.kind === 'delete')
    if (del === undefined || del.kind !== 'delete') {
      throw new Error('no Delete action')
    }
    expect(del.confirm).toEqual({ customId: 'abc12345', mazeName: 'Spiral' })
  })

  it('adds nothing to the lifetime total: it stays the played set\u2019s (spec story 31)', () => {
    const progress = store([{ key: mazeStorageKey('warm-up', 1), stars: 3 }])
    saveCustom(progress, 'abc12345', 'Spiral', mazes[0]!)
    progress.recordSolve('abc12345', 3, 100)
    expect(formatLifetime(lifetimeStars(progress, mazes))).toBe('3 / 180')
  })
})

describe('the Puzzle of the Day section', () => {
  /** Day Maze 166 — the Maze 15 June 2026 offers (the ADR's example date). */
  const today = dayMazes()[165]!
  const sectionsWithDay = (progress = store()): readonly GallerySection[] =>
    gallerySections(progress, mazes, { today, date: JUNE_15_2026 })

  it('leads the gallery: named, dated in the fixed “15 June” style, carrying today’s Day Maze', () => {
    const day = dayOf(sectionsWithDay()[0])
    expect(day.label).toBe('Puzzle of the Day')
    expect(day.dateLabel).toBe('15 June')
    expect(day.card.day).toBe(166)
    // The Preview renders from the model, as on every card (GLOSSARY:
    // Preview) — the same object the registry built from the file.
    expect(day.card.maze).toBe(today.maze)
  })

  it('sits between the header and the progression Cards: before every Tier, Custom still last', () => {
    const sections = sectionsWithDay()
    expect(sections.map((section) => section.kind)).toEqual(['day', ...Array<string>(TIERS.length).fill('tier'), 'custom'])
    // The progression Cards are untouched: ten per Tier still, the day
    // Maze in none of them — it is no progression Card.
    const tiers = sections.slice(1, TIERS.length + 1)
    expect(tiers.map((section) => (section as { cards: unknown[] }).cards.length)).toEqual([10, 10, 10, 10, 10, 10])
    expect(galleryCards(store(), mazes)).toHaveLength(mazes.length)
  })

  it('is always unlocked, whatever the progression says', () => {
    // A fresh device (nothing solved) sees it beside locked Tier cards.
    expect(dayOf(sectionsWithDay()[0]).card.unlocked).toBe(true)
    expect(dayOf(sectionsWithDay(store([{ key: mazeStorageKey('warm-up', 1), stars: 3 }]))[0]).card.unlocked).toBe(true)
  })

  it('shows the Stars earned on today’s Maze once solved; before a solve none', () => {
    expect(dayOf(sectionsWithDay()[0]).card.bestStars).toBeNull()
    // A solve of the offered day Maze lights its card — through the
    // store's day reader, keyed by the day the section carries.
    const solved = store()
    solved.recordDaySolve(166, 2, 4000)
    expect(dayOf(sectionsWithDay(solved)[0]).card.bestStars).toBe(2)
    // Another day's solve is another Maze: this card stays dark.
    const otherDay = store()
    otherDay.recordDaySolve(60, 3, 4000)
    expect(dayOf(sectionsWithDay(otherDay)[0]).card.bestStars).toBeNull()
  })

  it('answers the clock’s date with the day it names — both change together', () => {
    // 31 December 2028, a leap year: day 366 — “31 December”. Literal
    // expected values, not the calendar's functions re-run.
    const leapEve = gallerySections(store(), mazes, { today: dayMazes()[365]!, date: DEC_31_2028 })
    const newYearsEve = dayOf(leapEve[0])
    expect(newYearsEve.card.day).toBe(366)
    expect(newYearsEve.dateLabel).toBe('31 December')
  })

  it('appears only when the day bundle is given, and demands Maze and date together', () => {
    expect(gallerySections(store(), mazes).map((section) => section.kind)).not.toContain('day')
    // A half bundle is a caller bug the type cannot see (a JS caller, a
    // bad cast): the runtime refuses it either way — all or nothing.
    expect(() => gallerySections(store(), mazes, { today } as unknown as { today: DayMaze; date: Date })).toThrow(/together/)
    expect(() => gallerySections(store(), mazes, { date: JUNE_15_2026 } as unknown as { today: DayMaze; date: Date })).toThrow(/together/)
  })
})
