import type { MazeModel } from '../content/maze'
import { TIER_RULES, TIERS, type Tier } from '../content/tiers'
import type { CuratedMaze } from '../content/verify'
import { mazeStorageKey, type ProgressStore } from './progress'

/**
 * The gallery's rules (spec: "Progression and persistence — Sequential
 * unlock"; GLOSSARY: Gallery, Unlock). Pure, headless view-model logic:
 * unlock state and lifetime totals are read from the ProgressStore — the
 * same store, adapter seam and versioned payload that keeps bests — so
 * they persist across reloads for free and reset with the bests (a
 * payload change needs no unlock migration: unlocks ARE the bests).
 */

/** The storage key of a played Maze (its Tier and number — GLOSSARY: Maze file). */
const keyOf = (curated: CuratedMaze): string => mazeStorageKey(curated.tier, curated.number)

/**
 * A Maze's name: its Tier's label and its number within it, "Warm-Up 3"
 * (GLOSSARY: Tier — "Mazes are numbered 1 to 10 in each Tier"). One
 * function for every surface that names a Maze — the Gallery's card and
 * the game screen's title — so the two can never disagree.
 */
export function mazeLabel(tier: Tier, number: number): string {
  return `${TIER_RULES[tier].label} ${number}`
}

/**
 * Sequential unlock (spec: "Maze n + 1 unlocks when Maze n has at least
 * one Star; the first Maze is always unlocked. Tier boundaries follow the
 * same rule."). Derived from the stored bests, so it persists and resets
 * with them. Out-of-range indexes are never unlocked.
 */
export function isUnlocked(progress: ProgressStore, mazes: readonly { readonly curated: CuratedMaze }[], index: number): boolean {
  if (index < 0 || index >= mazes.length) {
    return false
  }
  if (index === 0) {
    return true
  }
  const previous = mazes[index - 1]!
  return (progress.bestStars(keyOf(previous.curated)) ?? 0) >= 1
}

/** One card of the gallery, in progression order. */
export interface GalleryCard {
  /** Position in the played set, from 0. */
  readonly index: number
  readonly curated: CuratedMaze
  readonly maze: MazeModel
  readonly unlocked: boolean
  /** The Maze's best Stars ever (null: never solved). */
  readonly bestStars: number | null
  /** The Maze's best Solve Time ever, ms (null: never solved). */
  readonly bestSolveTimeMs: number | null
}

/**
 * The gallery's cards, in progression order (the gallery "lists every
 * loaded Maze in order"), each with its unlock state and bests read from
 * the store.
 */
export function galleryCards(progress: ProgressStore, mazes: readonly { readonly curated: CuratedMaze; readonly maze: MazeModel }[]): GalleryCard[] {
  return mazes.map((played, index) => ({
    index,
    curated: played.curated,
    maze: played.maze,
    unlocked: isUnlocked(progress, mazes, index),
    bestStars: progress.bestStars(keyOf(played.curated)),
    bestSolveTimeMs: progress.bestSolveTimeMs(keyOf(played.curated)),
  }))
}

/** The lifetime Star total: earned out of the loaded set's maximum. */
export interface LifetimeTotal {
  /** The total of best Stars across the loaded Mazes. */
  readonly earned: number
  /** Three Stars per loaded Maze (spec: "a lifetime score of total Stars"; thirty Mazes give 90). */
  readonly total: number
}

/**
 * The header's lifetime total, over the loaded Mazes. Thirty loaded read
 * "n / 90" (spec: 'shown as "n / 90"'); until the full set ships the
 * denominator is the loaded count's.
 */
export function lifetimeStars(progress: ProgressStore, mazes: readonly { readonly curated: CuratedMaze }[]): LifetimeTotal {
  const earned = mazes.reduce((sum, played) => sum + (progress.bestStars(keyOf(played.curated)) ?? 0), 0)
  return { earned, total: mazes.length * 3 }
}

/** The header's "n / m" text. */
export function formatLifetime(total: LifetimeTotal): string {
  return `${total.earned} / ${total.total}`
}

/** One Tier's section of the gallery (spec: "Gallery — Tier sections in
 * order, each with its name", GLOSSARY: Tier). */
export interface TierSection {
  readonly tier: Tier
  /** The Tier's display name (content: the Tier rules' label). */
  readonly label: string
  /** The section's cards, in progression order (possibly empty when
   * fewer Mazes are loaded). */
  readonly cards: GalleryCard[]
}

/**
 * The gallery's Tier sections in progression order (Tier names are
 * content; Maze numbering is positional within its Tier — GLOSSARY).
 * A pure grouping of the cards: every card lands in its curated Tier's
 * section, and the sections always appear, in order, even when a Tier
 * has no loaded Mazes yet.
 */
export function tierSections(cards: readonly GalleryCard[]): TierSection[] {
  return TIERS.map((tier) => ({
    tier,
    label: TIER_RULES[tier].label,
    cards: cards.filter((card) => card.curated.tier === tier),
  }))
}
