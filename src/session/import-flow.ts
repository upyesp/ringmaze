import type { SolveAttempt, SolveClock } from '../content/solver'
import { loadMazeFile, loadTierMazeFile, MazeFileError } from '../content/maze-file'
import { cloneCustomText, customIdOfText, mintCustomId, nextDefaultCustomName, renamedCustomText } from './custom-mazes'
import { isUnverified, type ProgressStore } from './progress'
import { VerificationRunner, inlineVerifyExecutor, type VerifyExecutor } from './verify-runner'

/**
 * The import flow (ADR 0022 "Sharing"; spec #41 stories 38–43; ticket
 * #46): a friend pastes a Custom Maze file, and the flow takes it to a
 * stored, verified Maze — or refuses honestly along the way.
 *
 * The order is the ADR's: parse pasted text (a grammar mistake is a
 * parse error — garbage and hostile pastes fail safely at parse, story
 * 42); a text with no `custom` line is not player-authored and is
 * refused; a duplicate id produces the Replace / Keep-both decision
 * data (story 43) and stores nothing until the choice; the file itself
 * is stored *unverified* the moment it parses, so a cancelled or failed
 * verification leaves the received Maze stored and whole — awaiting
 * another first-open verification, never half-broken; then the
 * first-open verification (story 39) runs the budget ladder (30 s, the
 * explicit "Try again" at 2 minutes, then the final "too complex for
 * this device", story 41), and the verified verdict saves the Route and
 * Pars that make the Maze playable with no solve at open (story 26).
 *
 * The gate decides; the presentation renders. Its states are what the
 * import dialog (ticket T7) builds its parse-error, Replace /
 * Keep-both, "Verifying…", Try-again and too-complex views from,
 * announced through {@link ImportFlow.onChange} — the app's onChange
 * idiom.
 */
export type ImportFlowState =
  /** No import attempt in this context yet. */
  | { phase: 'idle' }
  /** The paste does not parse (story 42): the file's own error, line and message. The store is untouched. */
  | { phase: 'parse-error'; error: MazeFileError }
  /** The paste parses but carries no `custom` line: a played Maze's file, not player-authored. The store is untouched. */
  | { phase: 'refused-not-custom' }
  /** The paste's id is already stored (story 43): the Replace / Keep-both
   * decision data. Nothing is stored until the choice is made. */
  | { phase: 'decision'; customId: string; duplicateOf: string; storedName: string; incomingName: string | null }
  /** The first-open verification is in flight (story 39); `rung` is the ladder position. */
  | { phase: 'verifying'; rung: 1 | 2; customId: string; name: string }
  /** The first rung spent its budget; the explicit "Try again" (story 40) is offered. The Maze stays stored unverified. */
  | { phase: 'awaiting-retry'; customId: string; name: string }
  /** Verified (story 39): the Route and Pars are saved — the Custom Maze is playable now. */
  | { phase: 'verified'; customId: string; name: string }
  /** No Route exists (story 24's verdict, on a received file): refused
   * with where the Ball got stuck; the Maze stays stored unverified. */
  | { phase: 'refused-no-route'; customId: string; name: string; stuck: SolveAttempt | null }
  /** Both rungs spent their budgets (story 41): final. The Maze stays stored unverified. */
  | { phase: 'too-complex'; customId: string; name: string }
  /** Cancelled: `kept` names the Maze this flow stored, if it had —
   * stored unverified and whole. Nothing else remains. */
  | { phase: 'cancelled'; kept: { customId: string; name: string } | null }

/** The import flow's options: everything a test or composition injects. */
export interface ImportFlowOptions {
  /** The clock forwarded to every rung's budget check. Tests inject a
   * fake so no test ever waits 30 seconds (spec #41, Testing
   * Decisions "Budget knob"). */
  readonly clock?: SolveClock
}

/** Which stored Custom an accepted duplicate displaces. */
export type ImportChoice = 'replace' | 'keep-both'

/**
 * The session layer's import flow: pasted text taken through parse,
 * duplicate decision, unverified storage and first-open verification.
 * One verification at a time — a {@link ImportFlow.present} while a run
 * is in flight abandons it (the stored maze it was for remains) and
 * parses the newest paste.
 */
export class ImportFlow {
  readonly #store: ProgressStore
  readonly #runner: VerificationRunner
  #state: ImportFlowState = { phase: 'idle' }
  /** The duplicate decision's pending input, held until the choice. */
  #pendingText: string | null = null
  /** The Maze this flow last stored, while it is still unverified — the
   * cancelled state's `kept`, and the guard on re-verification. */
  #kept: { customId: string; name: string } | null = null
  /** Fired on every state change (the app's onChange idiom). */
  onChange: (() => void) | null = null

  constructor(
    store: ProgressStore,
    executor: VerifyExecutor = inlineVerifyExecutor,
    options: ImportFlowOptions = {},
  ) {
    this.#store = store
    this.#runner = new VerificationRunner(executor, { clock: options.clock })
    this.#runner.onChange = () => this.#runnerChanged()
  }

  /** The import attempt's current state. */
  get state(): ImportFlowState {
    return this.#state
  }

  /**
   * Receive a paste: parse it, and either refuse (parse error, played
   * file), ask (duplicate id), or store it unverified and begin the
   * first-open verification at the ladder's first rung. A file with no
   * Maze name line is stored under the next default name — every stored
   * Custom carries its name.
   */
  present(text: string): void {
    // A newer paste supersedes whatever was in flight: its run stops,
    // and the maze it was verifying stays stored unverified.
    this.#runner.cancel()
    this.#pendingText = null
    let file: ReturnType<typeof loadMazeFile>
    try {
      file = loadMazeFile(text)
    } catch (error) {
      // The loader's contract is MazeFileError — the parse-error state
      // (story 42). Anything else is a bug and stays loud.
      if (!(error instanceof MazeFileError)) {
        throw error
      }
      this.#set({ phase: 'parse-error', error })
      return
    }
    if (file.meta.customId === undefined) {
      this.#set({ phase: 'refused-not-custom' })
      return
    }
    const incomingName = file.meta.name ?? null
    const duplicate = this.#store.duplicateCustom(text)
    if (duplicate.duplicateOf !== null) {
      const stored = this.#store.customMaze(duplicate.duplicateOf)
      const storedName = stored === null ? null : (loadMazeFile(stored.fileText).meta.name ?? null)
      if (storedName === null) {
        throw new Error(`no Custom Maze “${duplicate.duplicateOf}” is stored`)
      }
      this.#pendingText = text
      this.#set({ phase: 'decision', customId: duplicate.customId!, duplicateOf: duplicate.duplicateOf, storedName, incomingName })
      return
    }
    this.#storeArriving(text, file.meta.customId, incomingName)
  }

  /**
   * Make the duplicate choice (story 43): Replace re-stores the arrival
   * over the stored id (the file is the truth; the results keyed by the
   * id stay), Keep both clones the arrival to a fresh id minted on this
   * device. Either way the stored Maze is unverified and its
   * first-open verification begins.
   */
  accept(choice: ImportChoice): void {
    if (this.#state.phase !== 'decision' || this.#pendingText === null) {
      throw new Error('accept is offered only on a duplicate decision')
    }
    const text = this.#pendingText
    this.#pendingText = null
    const customId = customIdOfText(text)
    if (customId === null) {
      throw new Error('a pending decision\u2019s text carries no custom id')
    }
    const incomingName = loadMazeFile(text).meta.name ?? null
    if (choice === 'replace') {
      this.#storeArriving(text, customId, incomingName)
      return
    }
    const freshId = mintCustomId(new Set(this.#store.customIds()))
    const name = incomingName ?? nextDefaultCustomName(this.#store.customNames())
    this.#storeArriving(cloneCustomText(text, freshId, name), freshId, name)
  }

  /**
   * Run the explicit retry (story 40): the same Maze again, at the
   * retry budget. Only the retry offer makes this valid.
   */
  retry(): void {
    this.#runner.retry()
  }

  /**
   * Abandon the import attempt (story 23's cancel, wherever it is):
   * a pending duplicate decision is declined (nothing was stored), a
   * verification in flight stops, and a Maze this flow already stored
   * stays stored, unverified and whole. Cancelling an idle or
   * already-ended attempt does nothing.
   */
  cancel(): void {
    if (this.#state.phase === 'decision') {
      this.#pendingText = null
      this.#set({ phase: 'cancelled', kept: this.#kept })
      return
    }
    this.#runner.cancel()
  }

  /**
   * Begin the first-open verification for a stored, still-unverified
   * Custom Maze — a fresh ladder at the first rung. This is how a
   * cancelled or failed attempt gets another go, and the only path that
   * makes a stored Maze playable. A verified Custom needs no gate, and
   * an unknown id is a caller bug: both throw.
   */
  verifyStored(customId: string): void {
    const entry = this.#store.customMaze(customId)
    if (entry === null) {
      throw new Error(`no Custom Maze “${customId}” is stored`)
    }
    if (!isUnverified(entry)) {
      throw new Error(`Custom Maze “${customId}” is already verified — it needs no gate`)
    }
    const name = loadMazeFile(entry.fileText).meta.name!
    this.#kept = { customId, name }
    this.#runner.start(loadTierMazeFile(entry.fileText).maze, customId, loadTierMazeFile(entry.fileText).meta.tier)
  }

  /** Name (if needed) and store the arrival unverified, then verify it. */
  #storeArriving(text: string, customId: string, incomingName: string | null): void {
    const name = incomingName ?? nextDefaultCustomName(this.#store.customNames())
    const fileText = incomingName === null ? renamedCustomText(text, name) : text
    this.#store.importCustomMaze(fileText)
    this.#kept = { customId, name }
    this.#runner.start(loadTierMazeFile(fileText).maze, customId, loadTierMazeFile(fileText).meta.tier)
  }

  /** Map the runner's state onto the flow's, persisting on the verified verdict. */
  #runnerChanged(): void {
    const kept = this.#kept
    if (kept === null) {
      return
    }
    switch (this.#runner.state.phase) {
      case 'verifying':
        this.#set({ phase: 'verifying', rung: this.#runner.state.rung, customId: kept.customId, name: kept.name })
        break
      case 'awaiting-retry':
        this.#set({ phase: 'awaiting-retry', customId: kept.customId, name: kept.name })
        break
      case 'verified': {
        // The gate opened: Route and Pars saved, the Maze playable —
        // nothing is kept pending any more.
        const { route, pars } = this.#runner.state.verified
        const entry = this.#store.customMaze(kept.customId)
        if (entry === null) {
          throw new Error(`no Custom Maze “${kept.customId}” is stored`)
        }
        this.#store.saveCustomMaze(kept.customId, { fileText: entry.fileText, route, pars })
        this.#kept = null
        this.#set({ phase: 'verified', customId: kept.customId, name: kept.name })
        break
      }
      case 'no-route':
        this.#set({ phase: 'refused-no-route', customId: kept.customId, name: kept.name, stuck: this.#runner.state.stuck })
        break
      case 'too-complex':
        this.#set({ phase: 'too-complex', customId: kept.customId, name: kept.name })
        break
      case 'cancelled':
        this.#set({ phase: 'cancelled', kept })
        break
      case 'idle':
        break
    }
  }

  #set(state: ImportFlowState): void {
    this.#state = state
    this.onChange?.()
  }
}
