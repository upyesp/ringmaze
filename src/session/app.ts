import type { PlayedMaze } from '../content/played-mazes'
import { TIER_RULES, TIERS, type Tier } from '../content/tiers'
import { CoachController } from './coach'
import { galleryCards, gallerySections, isUnlocked, lifetimeStars, mazeLabel, type CustomSection, type GalleryCard, type GallerySection, type LifetimeTotal } from './gallery'
import { GameSession } from './game-session'
import { mazeStorageKey, type ProgressStore } from './progress'
import type { Phase } from './snapshot'

/** How many Mazes make a Tier in the played set (GLOSSARY: Tier — ten
 * per Tier, numbered positionally): the boundaries the Tier Unlock
 * banner sits on. */
const MAZES_PER_TIER = 10

/**
 * The headless app around the Gallery (spec: "Attempt rules — Phases:
 * Gallery, Ready, Running, Results"): the Session layer's home screen and
 * progression flow. It owns which Maze is open and hands Attempts out as
 * scored {@link GameSession}s; the gallery's DOM screen, the results
 * buttons and the maze screens render its state and never decide a rule.
 *
 * Navigation rules live here so every surface gets them: a locked Maze
 * cannot be opened; Next is the following Maze (across Tier boundaries);
 * returning to the Gallery abandons the Attempt, saving nothing (the
 * spec's back-button rule). The Phase union's 'gallery' literal is this
 * state: {@link RingMazeApp.phase} reads 'gallery' while no Attempt is
 * open, and the open Attempt's phase otherwise.
 */
export class RingMazeApp {
  readonly #mazes: readonly PlayedMaze[]
  readonly #progress: ProgressStore
  #session: GameSession | null = null
  #openIndex: number | null = null
  /** The first-run coach for the open Attempt, when it is the first Maze
   * and the device has not completed it yet (ticket #15). Null at the
   * Gallery, on every other Maze, and once the flag is recorded. */
  #coach: CoachController | null = null
  /** Fired after every navigation so the presentation can sync its screens. */
  onChange: (() => void) | null = null

  /**
   * @param mazes the played set in progression order (content data)
   * @param progress the device's progress store — the same store the
   * opened Attempts record bests into, and the one the unlock rule reads
   */
  constructor(mazes: readonly PlayedMaze[], progress: ProgressStore) {
    this.#mazes = mazes
    this.#progress = progress
  }

  /** 'gallery' while no Attempt is open; the open Attempt's phase otherwise. */
  get phase(): Phase {
    return this.#session === null ? 'gallery' : this.#session.snapshot.phase
  }

  /** The open Attempt, or null at the Gallery. */
  get session(): GameSession | null {
    return this.#session
  }

  /** The open Maze's position in the played set, or null at the Gallery. */
  get openIndex(): number | null {
    return this.#openIndex
  }

  /** The open Maze's Tier, or null at the Gallery — the accent a scene
   * draws the Attempt with (spec: the Tier's accent applies on top). */
  get openTier(): Tier | null {
    return this.#openIndex === null ? null : this.#mazes[this.#openIndex]!.curated.tier
  }

  /** The open Attempt's coach, when the first-run prompts are due, or null. */
  get coach(): CoachController | null {
    return this.#coach
  }

  /** The open Maze's name — "Warm-Up 3", exactly as its Gallery card is
   * labelled — or null at the Gallery. */
  get openLabel(): string | null {
    if (this.#openIndex === null) {
      return null
    }
    const curated = this.#mazes[this.#openIndex]!.curated
    return mazeLabel(curated.tier, curated.number)
  }

  /** The gallery's cards (unlock state and bests included), in order. */
  cards(): GalleryCard[] {
    return galleryCards(this.#progress, this.#mazes)
  }

  /** Every gallery section in display order: the Tier sections, then
   * the Custom section last (ADR 0022 — the player's Mazes live below
   * the campaign). */
  sections(): readonly GallerySection[] {
    return gallerySections(this.#progress, this.#mazes)
  }

  /** The Custom section alone — the editor flow's entry data (the New
   * card's Template picker rides inside it). */
  customSection(): CustomSection {
    const section = this.sections().at(-1)
    if (section === undefined || section.kind !== 'custom') {
      throw new Error('the Custom section is always the last gallery section')
    }
    return section
  }

  /** The header's lifetime total over the loaded set. */
  lifetime(): LifetimeTotal {
    return lifetimeStars(this.#progress, this.#mazes)
  }

  /**
   * The results screen's Next target: the Maze after the open one —
   * across Tier boundaries, the played set being one progression — or
   * null when the open Maze is the last loaded.
   */
  nextIndex(): number | null {
    if (this.#openIndex === null) {
      return null
    }
    const next = this.#openIndex + 1
    return next < this.#mazes.length ? next : null
  }

  /**
   * The Tier Unlock solving the Maze at `index` would celebrate, or null
   * (GLOSSARY: Tier Unlock; ADR 0017): non-null only on a Tier's tenth
   * Maze that is not the set's last, when this device has not seen that
   * boundary's celebration yet (the count lives in the store, with the
   * Bests). The names are content: the cleared Tier's label and the next
   * Tier's.
   */
  tierUnlockFor(index: number): { readonly cleared: string; readonly next: string; readonly boundaryCount: number } | null {
    if (index < 0 || index >= this.#mazes.length || index % MAZES_PER_TIER !== MAZES_PER_TIER - 1) {
      return null
    }
    const boundaryCount = Math.floor(index / MAZES_PER_TIER)
    if (this.#progress.tierUnlocksSeen() > boundaryCount) {
      return null
    }
    const clearedTier = this.#mazes[index]!.curated.tier
    const tierIndex = TIERS.indexOf(clearedTier)
    const nextTier = TIERS[tierIndex + 1]
    if (nextTier === undefined) {
      // The last Tier has no next to name; its solve completes the game.
      return null
    }
    return { cleared: TIER_RULES[clearedTier].label, next: TIER_RULES[nextTier].label, boundaryCount }
  }

  /**
   * Open a Maze from the Gallery (or, via {@link next}, from the results
   * screen). A locked Maze refuses: the sequential unlock rule is the
   * single gate here, so no surface can bypass it. The opened Attempt is
   * scored — the Maze's checked-in pars, bests recorded into the store
   * under its Tier:Seed key.
   */
  openMaze(index: number): boolean {
    if (!isUnlocked(this.#progress, this.#mazes, index)) {
      return false
    }
    const played = this.#mazes[index]!
    const tierUnlock = this.tierUnlockFor(index)
    this.#session = new GameSession(played.maze, {
      pars: played.curated.pars,
      // The Timer, when the Maze's Tier has one: the curated entry's
      // timerMs, derived once by timerFor (one source of truth).
      timerMs: played.curated.timerMs,
      // The Maze's checked-in Route rides with the seed (ADR 0002): the
      // solver's verified steps are content, so Hints never re-solve.
      route: played.route,
      // The played set's last Maze completes the game (spec: "A
      // completion celebration after the thirtieth Maze"): the app owns
      // that fact — it knows the set — and hands it to the Session.
      completesGame: index === this.#mazes.length - 1,
      // An uncelebrated Tier boundary solves into the Tier Unlock
      // banner (GLOSSARY: Tier Unlock): the Session carries the names.
      tierUnlock: tierUnlock === null ? null : { cleared: tierUnlock.cleared, next: tierUnlock.next },
      boundaryCount: tierUnlock?.boundaryCount,
      progress: this.#progress,
      mazeKey: mazeStorageKey(played.curated.tier, played.curated.number),
    })
    this.#openIndex = index
    this.#openCoachFor(played)
    this.#emitChange()
    return true
  }

  /**
   * The first-run coach (ticket #15): only on the first Maze, and only
   * on a device that has not completed it — the persisted coach-seen
   * flag is the single gate, so the coach never returns, including
   * after a reload. The controller is the Attempt's: a fresh opening of
   * the first Maze (before completion) starts the prompts over, and
   * completing the second gesture records the flag, which is what ends
   * the coach for good.
   */
  #openCoachFor(played: PlayedMaze): void {
    if (this.#openIndex !== 0 || this.#progress.coachSeen()) {
      this.#coach = null
      return
    }
    this.#coach = new CoachController(played.maze.spout, {
      onStepChange: (step) => {
        if (step === 'done') {
          this.#progress.recordCoachSeen()
        }
        this.#emitChange()
      },
    })
  }

  /**
   * The results screen's Next: open the following Maze. Refused while it
   * is still locked (the current Attempt has not solved) or past the end
   * of the loaded set.
   */
  next(): boolean {
    const target = this.nextIndex()
    return target !== null && this.openMaze(target)
  }

  /**
   * Back to the Gallery: the Attempt is abandoned — the session is
   * dropped, nothing is saved (spec: "The back button abandons the
   * Attempt and returns to the Gallery; nothing about it is saved"). A
   * solved Attempt's bests are already in the store: they were recorded
   * at the solve, not at the exit.
   */
  toGallery(): void {
    if (this.#session === null) {
      return
    }
    this.#session = null
    this.#openIndex = null
    // The coach is the Attempt's: abandoned with it (an uncompleted
    // coach simply shows again next time the first Maze opens).
    this.#coach = null
    this.#emitChange()
  }

  /**
   * The settings sheet's reset (spec: "Reset progress clears Mazes'
   * results and the coach flag; theme and sound are kept"): the store's
   * rule does the wiping; the announcement refreshes every screen, so
   * the gallery re-locks and the lifetime total falls to zero at once.
   */
  resetProgress(): void {
    this.#progress.resetProgress()
    this.#emitChange()
  }

  /**
   * Delete a Custom Maze from its Gallery card (spec story 34), after
   * the screen's confirmation (story 35 — the ask is the screen's to
   * render, the deletion is the app's to do): the store removes the
   * file, Route, Pars and the results keyed by the custom id in one
   * stroke, and the announcement re-renders the gallery without it.
   */
  deleteCustomMaze(customId: string): void {
    this.#progress.deleteCustomMaze(customId)
    this.#emitChange()
  }

  /**
   * The Custom card actions whose handlers later tickets wire (ADR
   * 0022's build order: gallery view-model first, then the share and
   * editor flows). Until each lands, the app refuses loudly — never
   * silently: a dead button that did nothing would hide the missing
   * wiring. The cards emit these actions; the screens route them here,
   * so each ticket extends the app instead of the DOM.
   */
  playCustom(customId: string): void {
    throw new Error(`playing Custom Maze “${customId}” is wired by ticket #52 — the app refuses until then`)
  }

  editCustom(customId: string): void {
    throw new Error(`editing Custom Maze “${customId}” is wired by ticket #48 (the editor screen) — the app refuses until then`)
  }

  shareCustom(customId: string): void {
    throw new Error(`sharing Custom Maze “${customId}” is wired by ticket #50 (the Share dialog) — the app refuses until then`)
  }

  newCustomMaze(): void {
    throw new Error('authoring a new Custom Maze is wired by ticket #48 (the editor screen, with the Template picker) — the app refuses until then')
  }

  #emitChange(): void {
    this.onChange?.()
  }
}
