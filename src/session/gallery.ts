import type { MazeModel } from '../content/maze'
import { formatDayDateUtc } from '../content/day-calendar'
import { DAY_MAZE_LABEL } from '../content/day-identity'
import type { DayMaze } from '../content/day-registry'
import { TIER_RULES, TIERS, type Tier } from '../content/tiers'
import type { CuratedMaze } from '../content/verify'
import { loadTierMazeFile } from '../content/maze-file'
import { isUnverified, mazeStorageKey, type ProgressStore } from './progress'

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
 * denominator is the loaded count's. Day Stars are excluded by
 * construction: the total reads only the loaded played set's `tier:number`
 * keys, and day bests persist under the collection's `day:NNN` keys
 * (ADR 0025) — so the header stays the story's X/180, however many day
 * Stars a device earns. tests/gallery.test.ts pins the exclusion.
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
  /** The section's kind: a Tier of the played set. */
  readonly kind: 'tier'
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
    kind: 'tier' as const,
    tier,
    label: TIER_RULES[tier].label,
    cards: cards.filter((card) => card.curated.tier === tier),
  }))
}

/** One template the New Custom Maze card offers (spec stories 2–3): any
 * played Maze or stored Custom Maze, cloneable in the editor (ticket
 * T9). `id` is the storage key of a played Maze (`tier:number`) or a
 * stored custom's id — the app resolves either to file text. */
export interface TemplateOption {
  readonly id: string
  readonly kind: 'played' | 'custom'
  /** The template's Maze label — "Warm-Up 3", or the Custom's name. */
  readonly label: string
  /** The Tier whose rules a clone of this template inherits (ADR 0022:
   * rules come from the Template's Tier, fixed at creation). */
  readonly tier: Tier
}

/** The New Custom Maze card's data (spec story 1): the one obvious
 * entry point into authoring, carrying the Template picker's contents
 * (spec story 3 — all sixty played Mazes and the stored Customs). The
 * picker itself is the editor flow's to render (ticket T9). */
export interface NewCustomCard {
  readonly label: string
  readonly templates: readonly TemplateOption[]
}

/** The gallery's Custom section (spec story 33, ADR 0022): the player's
 * own Mazes, below every Tier section. A Custom Card is always
 * unlocked — the locked-card idiom never applies to the player's own
 * work (spec story 27). */
export interface CustomSection {
  readonly kind: 'custom'
  readonly label: string
  /** One card per stored Custom Maze, in stored order. */
  readonly cards: readonly CustomCard[]
  readonly newCard: NewCustomCard
  /** The Import entry (spec story 38): the label the gallery screen
   * renders for the control that opens the import dialog. The dialog
   * is the screen's to render; the flow it drives is the app's
   * {@link ImportFlow}. */
  readonly importEntry: ImportEntry
}

/** The gallery's Import affordance (spec story 38): its label only —
 * one obvious paste path, identical on iOS and Android (ADR 0022:
 * no file handlers, no Web Share Target). */
export interface ImportEntry {
  readonly label: string
}

/** One stored Custom Maze's card: a small workbench (spec story 34).
 * The name comes from its Maze file's `name` line; its Stars and Best
 * from the store, keyed by its custom id like any Maze's. */
export interface CustomCard {
  /** The file's `custom` id — the identity its results are keyed by. */
  readonly customId: string
  /** The Maze's name, from its file (GLOSSARY: Maze label). */
  readonly name: string
  /** The inherited Tier — the accent its card wears and the rules it
   * plays under (ADR 0022). */
  readonly tier: Tier
  /** The Maze model its Preview renders from (GLOSSARY: Preview). */
  readonly maze: MazeModel
  /** Always true: a Custom Maze never gates the player behind
   * progression (spec story 27) — the rule lives here, not in the DOM. */
  readonly unlocked: true
  readonly bestStars: number | null
  readonly bestSolveTimeMs: number | null
  /** False while the stored Custom is Unverified (GLOSSARY): its
   * first-open verification has not succeeded — no Route and Pars yet,
   * so it cannot play. The card says so, and its Verify action is how
   * the gate gets another go (ticket #55). */
  readonly verified: boolean
  /** The card's actions, in render order: Verify (only while
   * Unverified — it gates Play), then Play, Edit, Share, Delete. */
  readonly actions: readonly CustomCardAction[]
}

/** The decision data a Delete action carries to the confirmation
 * dialog (spec story 35): which Custom would go, under the name the
 * player knows it by. The dialog is the gallery screen's to render;
 * the deletion itself goes through the app. */
export interface DeleteConfirmation {
  readonly customId: string
  readonly mazeName: string
}

/** One Custom Card's actions (spec story 34 — "a Card is a small
 * workbench"). Verify (ticket #55) is the Unverified card's path back
 * to its first-open verification — the gate Play waits behind — so it
 * leads the row while it is offered. Delete is the destructive one: it
 * carries the confirm data, and the screen must render its confirmation
 * before any delete happens. */
export type CustomCardAction =
  | { readonly kind: 'verify'; readonly label: string }
  | { readonly kind: 'play'; readonly label: string }
  | { readonly kind: 'edit'; readonly label: string }
  | { readonly kind: 'share'; readonly label: string }
  | { readonly kind: 'delete'; readonly label: string; readonly confirm: DeleteConfirmation }

/** The Custom Card's actions in render order, Delete carrying its
 * confirmation's decision data. An Unverified Custom (no Route yet)
 * leads with Verify — the same first-open ladder an import starts
 * (ticket #55); a verified one has no gate, so no Verify. */
const customCardActions = (customId: string, mazeName: string, verified: boolean): readonly CustomCardAction[] => [
  ...(verified ? [] : [{ kind: 'verify', label: 'Verify' } as const]),
  { kind: 'play', label: 'Play' },
  { kind: 'edit', label: 'Edit' },
  { kind: 'share', label: 'Share' },
  { kind: 'delete', label: 'Delete', confirm: { customId, mazeName } },
]

/** One Custom Maze's card, read from the store: its file is the truth
 * (ADR 0020), so the name, inherited Tier and Preview model are parsed
 * from the stored file text, and the Bests from the same best maps the
 * played set uses, keyed by the custom id. */
const customCard = (progress: ProgressStore, customId: string): CustomCard => {
  const entry = progress.customMaze(customId)
  if (entry === null) {
    throw new Error(`no Custom Maze “${customId}” is stored`)
  }
  const file = loadTierMazeFile(entry.fileText)
  const verified = !isUnverified(entry)
  return {
    customId,
    name: file.meta.name!,
    tier: file.meta.tier,
    maze: file.maze,
    unlocked: true,
    bestStars: progress.bestStars(customId),
    bestSolveTimeMs: progress.bestSolveTimeMs(customId),
    verified,
    actions: customCardActions(customId, file.meta.name!, verified),
  }
}

/** The Custom section's New card: the played set first (progression
 * order), then the stored Customs — everything the player can see is
 * buildable-on (spec story 3). */
const newCustomCard = (progress: ProgressStore, mazes: readonly { readonly curated: CuratedMaze }[]): NewCustomCard => ({
  label: 'New Custom Maze',
  templates: [
    ...mazes.map((played) => ({
      id: mazeStorageKey(played.curated.tier, played.curated.number),
      kind: 'played' as const,
      label: mazeLabel(played.curated.tier, played.curated.number),
      tier: played.curated.tier,
    })),
    ...progress.customIds().map((customId) => {
      const card = customCard(progress, customId)
      return { id: customId, kind: 'custom' as const, label: card.name, tier: card.tier }
    }),
  ],
})

/** The gallery's Custom section (ADR 0022): below the Tier sections,
 * one always-unlocked card per stored Custom, and the New Custom Maze
 * card. The section always appears — like the Tier sections, so the
 * entry point into authoring is always visible. */
export function customSection(progress: ProgressStore, mazes: readonly { readonly curated: CuratedMaze }[]): CustomSection {
  return {
    kind: 'custom',
    label: 'Custom Mazes',
    cards: progress.customIds().map((customId) => customCard(progress, customId)),
    newCard: newCustomCard(progress, mazes),
    importEntry: { label: 'Import Custom Maze' },
  }
}

/** The gallery's Puzzle of the Day card (ADR 0025, "On the Gallery"):
 * today's Day Maze, as the one button between the header and the
 * progression Cards renders it. It is not a progression Card — no Tier,
 * no number, no lock — so it carries none of that identity. */
export interface DayCard {
  /** The ordinal day this Maze answers (1…366, ADR 0025) — the key its
   * bests live under and the identity a click opens. */
  readonly day: number
  /** The Maze model its Preview renders from (GLOSSARY: Preview). */
  readonly maze: MazeModel
  /** The Stars earned on this Maze (null: never solved — the card
   * shows no Stars before the first solve). */
  readonly bestStars: number | null
  /** Always true: the Puzzle of the Day is always unlocked — playable
   * from a fresh install, independent of progression (ADR 0025) — the
   * rule lives here, not in the DOM. */
  readonly unlocked: true
}

/** The gallery's Puzzle of the Day section (ADR 0025): between the
 * header and the progression Cards. One card, and the fixed "15 June"
 * date label the section's instant answers with. */
export interface DaySection {
  readonly kind: 'day'
  /** The section's — and the card's — name (ADR 0025). */
  readonly label: string
  /** Today's date in the fixed "15 June" style (never the locale). */
  readonly dateLabel: string
  readonly card: DayCard
}

/** The Puzzle of the Day section for one instant: the registry's Maze
 * for that date's ordinal day, the date label from the same date, and
 * the card's Stars from the store's day reader. Callers read the clock
 * once and hand the Date in, so one instant answers both the Maze and
 * the label (the registry's own rule). */
const daySection = (progress: ProgressStore, today: DayMaze, date: Date): DaySection => ({
  kind: 'day',
  label: DAY_MAZE_LABEL,
  dateLabel: formatDayDateUtc(date),
  card: {
    day: today.day,
    maze: today.maze,
    bestStars: progress.bestDayStars(today.day),
    unlocked: true,
  },
})

/** Every gallery section in display order (spec story 33 — the Custom
 * section at the bottom): the Puzzle of the Day between the header and
 * the progression Cards (ADR 0025) — when the day bundle is given —, then
 * the Tier sections in progression order, then the Custom section last.
 * Campaign progression stays the headline; the day Maze leads it
 * without being part of it; the player's Mazes live below it.
 *
 * The day bundle is all or nothing: today's Day Maze and the Date that
 * answered it (the registry's one-instant rule) travel together or not
 * at all — a half bundle is a caller bug and throws. */
export function gallerySections(
  progress: ProgressStore,
  mazes: readonly { readonly curated: CuratedMaze; readonly maze: MazeModel }[],
  day?: { readonly today: DayMaze; readonly date: Date },
): readonly GallerySection[] {
  if ((day?.today === undefined) !== (day?.date === undefined)) {
    throw new Error('the Puzzle of the Day needs the Day Maze and the clock\u2019s date together')
  }
  const sections = day !== undefined ? [daySection(progress, day.today, day.date)] : []
  return [...sections, ...tierSections(galleryCards(progress, mazes)), customSection(progress, mazes)]
}

/** A gallery section: the Puzzle of the Day, a Tier's group of played
 * cards, or the Custom section. The DOM switches on `kind`; the order
 * is the view-model's rule, not its. */
export type GallerySection = DaySection | TierSection | CustomSection
