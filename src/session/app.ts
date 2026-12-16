import type { PlayedMaze } from '../content/played-mazes'
import { mazeFileFor } from '../content/played-mazes'
import { formatDayDateUtc, utcClock, type UtcClock } from '../content/day-calendar'
import type { DayRegistry } from '../content/day-registry'
import { TIER_RULES, TIERS, type Tier } from '../content/tiers'
import { loadTierMazeFile, serializeMazeFile } from '../content/maze-file'
import { timerFor } from '../content/pars'
import { CoachController } from './coach'
import { EditorFlow } from './editor-flow'
import { galleryCards, gallerySections, isUnlocked, lifetimeStars, mazeLabel, type CustomSection, type GalleryCard, type GallerySection, type LifetimeTotal, type TemplateOption } from './gallery'
import { ImportFlow } from './import-flow'
import { GameSession } from './game-session'
import { SaveGate } from './save-gate'
import { mazeStorageKey, type ProgressStore } from './progress'
import { inlineVerifyExecutor, type VerifyExecutor } from './verify-runner'
import type { MazeModel } from '../content/maze'
import type { Phase } from './snapshot'

/** How many Mazes make a Tier in the played set (GLOSSARY: Tier — ten
 * per Tier, numbered positionally): the boundaries the Tier Unlock
 * banner sits on. */
const MAZES_PER_TIER = 10

/** The Puzzle of the Day's label (ADR 0025) — the game screen's title
 * while a day Maze is open, the Gallery card's name, and the Share
 * text's name for the Maze: one constant, so the surfaces can never
 * disagree. */
export const DAY_MAZE_LABEL = 'Puzzle of the Day'

/**
 * The day solve's Share text (ADR 0025 "The Share", ticket #81): the
 * ADR's sentence with the day number, the fixed "15 June" date label,
 * one ⭐ per Star and the Solve Time in the sentence's `6.2s` form (no
 * space before the unit — the ADR fixes the spacing; the HUD's own
 * `6.2 s` is the Results' format, not this text's). The session layer
 * hands the text over and stays DOM-free; what the presentation does
 * with it — the share sheet, the clipboard fallback, the glyph — is
 * its own seam.
 */
export const formatDayShareText = (day: number, dateLabel: string, stars: number, solveTimeMs: number): string =>
  `Ring Maze — ${DAY_MAZE_LABEL} #${day} (${dateLabel}): ${'⭐'.repeat(stars)} in ${(solveTimeMs / 1000).toFixed(1)}s. Can you beat it?`

/**
 * The headless app around the Gallery (spec: "Attempt rules — Phases:
 * Gallery, Ready, Running, Results"): the Session layer's home screen and
 * progression flow. It owns which Maze is open and hands Attempts out as
 * scored {@link GameSession}s; the gallery's DOM screen, the results
 * buttons and the maze screens render its state and never decide a rule.
 *
 * Navigation rules live here so every surface gets them: a locked Maze
 * cannot be opened; the Puzzle of the Day is always unlocked and has no
 * next (ADR 0025); Next is the following Maze (across Tier boundaries);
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
  /** The Custom Mazes' flows (ADR 0022; tickets #45/#46): save
   * (verify → persist) and import (parse → decision → stored unverified
   * → first-open verification). Members, not friends: every screen
   * drives them through the app, and they write through the same store
   * the gallery data reads. */
  readonly #saveGate: SaveGate
  readonly #importFlow: ImportFlow
  readonly #editorFlow: EditorFlow
  /** The open Custom Maze's open-time identity (its file's Maze name and
   * inherited Tier), or null while no Custom Attempt is open. Parsed once
   * at open — the stored entry was validated at save, and re-reading the
   * file on every render would parse per frame. */
  #openCustom: { readonly customId: string; readonly name: string; readonly tier: Tier } | null = null
  /** The open Attempt's Day Maze (ADR 0025): its day number, or null
   * while a played or Custom Maze is open — the day analogue of
   * {@link openIndex}. A day Maze is in no Tier and has no next; its
   * solve records under its `day:NNN` key. */
  #openDay: number | null = null
  /** The clock instant the open day Maze was read at: the same instant
   * that answered Maze and date label (the ADR's one-instant rule),
   * kept so the Results' Share (#81) names the very day being played
   * even if the device clock ticks past UTC midnight mid-Attempt. */
  #openDayDate: Date | null = null
  /** The Day registry (ADR 0025), injected at construction: what
   * {@link openDayMaze} opens from. Null only in compositions that
   * never offer the day Maze (some tests). */
  readonly #days: DayRegistry | null
  /** The clock "today" is read from — the device's by default; tests
   * pin dates by injecting one (ADR 0025: no override ships). */
  readonly #clock: UtcClock
  /** Fired after every navigation so the presentation can sync its screens. */
  onChange: (() => void) | null = null

  /**
   * @param mazes the played set in progression order (content data)
   * @param progress the device's progress store — the same store the
   * opened Attempts record bests into, and the one the unlock rule reads
   * @param options composition knobs; everything defaults for tests.
   * `verifyExecutor` decides where a Custom Maze's verification actually
   * runs — the browser composition passes a Worker executor (the pinned
   * "Verifying… is cancelable and the UI stays responsive"); tests keep
   * the inline default. `days` is the Day registry (ADR 0025): without
   * it the app has no Puzzle of the Day to open, and opening one is a
   * composition bug named loudly; composed, the gallery also leads with
   * today's Puzzle of the Day. `clock` reads "today" — the device's
   * UTC clock by default; tests pin dates by injecting one.
   */
  constructor(mazes: readonly PlayedMaze[], progress: ProgressStore, options: { readonly verifyExecutor?: VerifyExecutor; readonly days?: DayRegistry; readonly clock?: UtcClock } = {}) {
    this.#mazes = mazes
    this.#progress = progress
    this.#days = options.days ?? null
    this.#clock = options.clock ?? utcClock
    this.#saveGate = new SaveGate(progress, options.verifyExecutor ?? inlineVerifyExecutor)
    this.#importFlow = new ImportFlow(progress, options.verifyExecutor ?? inlineVerifyExecutor)
    this.#editorFlow = new EditorFlow({
      gate: this.#saveGate,
      progress,
      mazes,
      resolveTemplate: (option) => this.#templateText(option),
    })
    // The import flow's store changes are the gallery's to show (ticket
    // #48): the arrival is announced when it is stored unverified — a
    // card exists from then on — and again at the verified verdict,
    // when Route and Pars land. The runner's per-candidate ticks stay
    // unannounced: they change nothing the gallery shows, and a full
    // re-render per solver tick would be the solver's cost times the
    // gallery's. The dialog listens to the flow directly (the slot is
    // chained at its mount); this is the app-level announcement.
    let announcedPhase = this.#importFlow.state.phase
    this.#importFlow.onChange = () => {
      const phase = this.#importFlow.state.phase
      if (phase !== announcedPhase && (phase === 'verifying' || phase === 'verified')) {
        this.#emitChange()
      }
      announcedPhase = phase
    }
  }

  /** The Custom Mazes' solve-to-save gate (the editor screen's flow, ticket T9). */
  get saveGate(): SaveGate {
    return this.#saveGate
  }

  /** The Custom Mazes' import flow (the gallery's import dialog's flow, ticket T7). */
  get importFlow(): ImportFlow {
    return this.#importFlow
  }

  /** The Custom Maze authoring flow (the editor screen's, ticket T9):
   * the Template picker, the draft, the naming and the save. Its
   * onChange is the screen's change signal — the app's own onChange
   * stays for navigation. */
  get editor(): EditorFlow {
    return this.#editorFlow
  }

  /**
   * A Template option's file text: a stored Custom's own file, or a
   * played Maze's canonical file (the played set ships as files, ADR
   * 0020). An id the gallery's data never offered is a bug, and a loud
   * one.
   */
  #templateText(option: TemplateOption): string {
    if (option.kind === 'custom') {
      const entry = this.#progress.customMaze(option.id)
      if (entry === null) {
        throw new Error(`no Custom Maze “${option.id}” is stored`)
      }
      return entry.fileText
    }
    const played = this.#mazes.find((maze) => mazeStorageKey(maze.curated.tier, maze.curated.number) === option.id)
    if (played === undefined) {
      throw new Error(`no played Maze “${option.id}” — the picker's data is the gallery's own`)
    }
    return serializeMazeFile(mazeFileFor(played.curated))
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

  /** The open Attempt's custom id, or null at the Gallery and when a
   * played Maze is open — the custom-state analogue of {@link openIndex}. */
  get openCustomId(): string | null {
    return this.#openCustom === null ? null : this.#openCustom.customId
  }

  /** The open Attempt's Day Maze's day number (1…366), or null when a
   * played or Custom Maze is open — the day analogue of
   * {@link openIndex} (ADR 0025). */
  get openDay(): number | null {
    return this.#openDay
  }

  /** The clock instant the open day Maze was read at, or null when no
   * day Maze is open: the one instant that answered both the Maze and
   * its date label — the Results' Share names the day being played
   * from it, never a fresh clock read (ADR 0025). */
  get openDayDate(): Date | null {
    return this.#openDayDate
  }

  /** The open Maze's Tier, or null at the Gallery — the accent a scene
   * draws the Attempt with (spec: the Tier's accent applies on top). A
   * Custom's Tier is its file's `tier` line: the Template's rules, fixed
   * at creation (ADR 0022). A day Maze is in no Tier (ADR 0025): null —
   * the theme's own accent, no Tier colour borrowed. */
  get openTier(): Tier | null {
    if (this.#openCustom !== null) {
      return this.#openCustom.tier
    }
    if (this.#openDay !== null) {
      return null
    }
    return this.#openIndex === null ? null : this.#mazes[this.#openIndex]!.curated.tier
  }

  /** The open Attempt's coach, when the first-run prompts are due, or null. */
  get coach(): CoachController | null {
    return this.#coach
  }

  /** The open Maze's name — "Warm-Up 3", exactly as its Gallery card is
   * labelled, a Custom's stored Maze name, or the Puzzle of the Day's
   * fixed label (ADR 0025) — or null at the Gallery. */
  get openLabel(): string | null {
    if (this.#openCustom !== null) {
      return this.#openCustom.name
    }
    if (this.#openDay !== null) {
      return DAY_MAZE_LABEL
    }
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

  /** Every gallery section in display order: the Puzzle of the Day
   * between the header and the progression Cards (ADR 0025) when the
   * app is composed with the Day registry — the clock read once here,
   * the same instant answering both the Maze and the date label —, then
   * the Tier sections, then the Custom section last (ADR 0022 — the
   * player's Mazes live below the campaign). */
  sections(): readonly GallerySection[] {
    if (this.#days === null) {
      return gallerySections(this.#progress, this.#mazes)
    }
    const date = this.#clock()
    return gallerySections(this.#progress, this.#mazes, this.#days.puzzleOfDay(date), date)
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
   * null when the open Maze is the last loaded. Null too while the
   * Puzzle of the Day is open (ADR 0025): the day Maze is in no Tier
   * and has no next Maze, so its Results hide the Next affordance —
   * this one null is the whole rule, for the scene's button and its
   * tap guard alike.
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
    this.#openCustom = null
    this.#openDay = null
    this.#openDayDate = null
    this.#openCoachFor(played.maze)
    this.#emitChange()
    return true
  }

  /**
   * Open a Custom Maze from its Gallery card (spec stories 27, 30; ADR
   * 0022; ticket T10), through the same session code paths a played Maze
   * takes: the stored file parsed for its Maze — its parts and its
   * inherited Tier rules — and the STORED Route and Pars handed to the
   * Session exactly as a played Maze's checked-in ones are, so Pars,
   * Hints and the Timer derive from them with no solve at open (story
   * 26) and none at launch (story 32). Attempts and results are keyed
   * by the custom id — the same store key its Stars and Bests read back
   * from. Nothing played-set rides along: no completion celebration, no
   * Tier Unlock, no coach — the lifetime total and the Celebration stay
   * the played set's (stories 31, ADR 0022).
   *
   * An unknown id or an entry whose verification has not succeeded
   * refuses: false, and the app stays wherever it was. Returns true
   * with the Attempt open otherwise.
   */
  openCustomMaze(customId: string): boolean {
    const entry = this.#progress.customMaze(customId)
    if (entry === null) {
      return false
    }
    // The play gate (spec story 39; ADR 0022 rejects "open unverified"):
    // a stored entry without a verified Route and Pars — an import
    // awaiting its first-open verification — cannot be played. There is
    // nothing to derive Pars, Timer or Hints from, and Stars earned
    // unverified would be Stars the Solver never vouched for. The store
    // keeps Route and Pars as a pair (both or neither), so checking one
    // gate and narrowing both is the same rule said once.
    const { route, pars } = entry
    if (route === null || pars === null) {
      return false
    }
    // The file is the truth (ADR 0020): parse it for the Maze model and
    // the identity the open state renders from. A stored entry's file
    // always parses — the store validated it at save/import and again at
    // every boot — so a throw here is a store bug, and a loud one beats
    // a Custom that plays a Maze its file does not describe.
    const file = loadTierMazeFile(entry.fileText)
    this.#session = new GameSession(file.maze, {
      // The stored Pars, passed through untouched — the derivation a
      // played Maze gets from its curated entry.
      pars,
      // The Timer, when the inherited Tier has one: `timerFor` from the
      // file's `tier` line and the STORED pars — the same one source of
      // truth the curated entries precompute with at build time, never
      // recomputed or re-solved here.
      timerMs: timerFor(file.meta.tier, pars),
      // The checked-in-Route rule (ADR 0002) applied to the stored one:
      // the Route supplies the Hints, never re-solved here.
      route,
      // Bests record into the shared store under the custom id — the
      // same key its card reads them back with (ADR 0022).
      progress: this.#progress,
      mazeKey: customId,
    })
    this.#openIndex = null
    this.#openCustom = { customId, name: file.meta.name!, tier: file.meta.tier }
    this.#openDay = null
    this.#openDayDate = null
    this.#coach = null
    this.#emitChange()
    return true
  }

  /**
   * Open today's Puzzle of the Day (ADR 0025) from the Gallery's day
   * card (ticket #79 builds the card; this is the play path it calls).
   * Always unlocked — no progression gate exists for it, from a fresh
   * install or after a reset — and replayable: every open is a fresh
   * Ready. The Maze is the registry's answer to "today": the clock is
   * read once, and the same instant that picks the Maze is kept as the
   * open state's date ({@link openDayDate}) so the Results' Share names
   * the day being played. The Attempt is scored by the day Maze's
   * checked-in pars and Route exactly as a played Maze's are — but its
   * identity is its day: the Session derives its `day:NNN` storage key
   * and routes the solve through the store's day path (never the Tier
   * path), while nothing of the progression rides along: no completion
   * celebration, no Tier Unlock, no next Maze.
   *
   * Composing the app without a Day registry and then opening one is a
   * composition bug, and a loud one.
   */
  openDayMaze(): void {
    if (this.#days === null) {
      throw new Error('no Day registry was injected — the app cannot open the Puzzle of the Day')
    }
    const date = this.#clock()
    const today = this.#days.puzzleOfDay(date)
    this.#session = new GameSession(today.maze, {
      // The checked-in pars and Route, passed through untouched — the
      // derivation a played Maze gets from its curated entry. A Day Maze
      // carries no Timer (Warm-Up rules; there is no timerMs to derive).
      pars: today.pars,
      route: today.route,
      timerMs: null,
      // Not progression (ADR 0025): a day solve completes no game and
      // unlocks no Tier — the flags stay off, the events never fire.
      completesGame: false,
      tierUnlock: null,
      // Bests record into the shared store through the day path, keyed
      // by the day the Session derives (`day:NNN`).
      progress: this.#progress,
      day: today.day,
    })
    this.#openIndex = null
    this.#openCustom = null
    this.#openDay = today.day
    this.#openDayDate = date
    // A first-time player can meet the coach here: the day Maze is a
    // valid first Maze (ADR 0025).
    this.#openCoachFor(today.maze)
    this.#emitChange()
  }

  /**
   * The first-run coach (ticket #15): only on a first Maze — the story's
   * first, or the Puzzle of the Day (ADR 0025: a first-time player can
   * meet it there; either is an entry point a new device can open) — and
   * only on a device that has not completed it — the persisted
   * coach-seen flag is the single gate, so the coach never returns,
   * including after a reload. The controller is the Attempt's: a fresh
   * opening of a coach Maze (before completion) starts the prompts over,
   * and completing the second gesture records the flag, which is what
   * ends the coach for good.
   */
  #openCoachFor(maze: MazeModel): void {
    const firstMaze = this.#openIndex === 0 || this.#openDay !== null
    if (!firstMaze || this.#progress.coachSeen()) {
      this.#coach = null
      return
    }
    this.#coach = new CoachController(maze.spout, {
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
    this.#openCustom = null
    this.#openDay = null
    this.#openDayDate = null
    // The coach is the Attempt's: abandoned with it (an uncompleted
    // coach simply shows again next time a coach Maze opens).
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
   * Open a stored Custom Maze for editing (spec story 34's Edit action;
   * ticket T9): the editor flow reopens its very identity in place, so
   * a save keeps its results. See {@link RingMazeApp.editor}.
   */
  editCustom(customId: string): void {
    this.#editorFlow.edit(customId)
  }

  /**
   * The Share action's text (spec story 37; ADR 0022 "Sharing"; ticket
   * #48): the stored Custom Maze's raw Maze file text, exactly as
   * stored — the same human-readable format the played set ships,
   * carrying the `custom` line that re-identifies it on a friend's
   * device. The clipboard is the screen's to write (the session layer
   * stays DOM-free): this hands over exactly what Copy must write, and
   * the screen's copy feedback reports how the write went.
   */
  shareCustomText(customId: string): string {
    return this.#progress.shareCustomText(customId)
  }

  /**
   * The day solve's Share text (ADR 0025 "The Share"; ticket #81): the
   * open day Attempt's score in the ADR's sentence —
   * {@link formatDayShareText} — naming the day Maze's own date
   * ({@link openDayDate}: the open instant, so a clock ticking past
   * UTC midnight mid-Attempt still shares the day being played) and
   * this Attempt's Stars and Solve Time exactly as the Results show
   * them. A Share exists only on a solved day Attempt — a story or
   * Custom Maze has no Share, and an unsolved Attempt has no score to
   * hand over — so calling this anywhere else is a composition bug,
   * and a loud one.
   */
  dayShareText(): string {
    if (this.#openDay === null || this.#openDayDate === null) {
      throw new Error('no day Maze is open — the Share belongs to the day Results alone (ADR 0025)')
    }
    const snapshot = this.#session?.snapshot
    if (snapshot === undefined || snapshot.phase !== 'results' || snapshot.result !== 'solved') {
      throw new Error('the day Attempt is not solved — a Share hands over a solve’s score (ADR 0025)')
    }
    return formatDayShareText(
      this.#openDay,
      formatDayDateUtc(this.#openDayDate),
      snapshot.stars ?? 0,
      snapshot.solveTimeMs,
    )
  }

  /**
   * Open the Template picker for a new Custom Maze (spec story 1's New
   * card; ticket T9): the editor flow shows the gallery's own template
   * data, and the pick clones through the store's minter.
   */
  newCustomMaze(): void {
    this.#editorFlow.openPicker()
  }

  #emitChange(): void {
    this.onChange?.()
  }
}
