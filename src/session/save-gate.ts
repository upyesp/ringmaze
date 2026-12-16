import type { SolveAttempt, SolveClock } from '../content/solver'
import { loadTierMazeFile } from '../content/maze-file'
import type { CustomMazeDraft } from './custom-mazes'
import type { ProgressStore } from './progress'
import { VerificationRunner, inlineVerifyExecutor, type VerifyExecutor } from './verify-runner'

/**
 * The save gate — solve-to-save (ADR 0022: "No Route means no Pars, no
 * Stars, no Hints — so saving runs the Solver"; spec #41 stories 22–26;
 * ticket #46). A draft becomes a stored Custom Maze only through a
 * verified solve: the gate runs the editor's draft through the session
 * verification runner's budget ladder and, on the verified verdict,
 * persists the file text with the Route and Pars the verification
 * produced (story 26 — playing it is instant, no solve at open). Every
 * other verdict is a refusal that stores nothing: no-route with the
 * stuck hint the editor points at (story 24), the budget ladder's
 * messages (stories 25 and 41), or a cancellation (story 23).
 *
 * The gate decides; the presentation renders. Its states are what the
 * editor screen (ticket T9) builds its "Verifying…", Try-again and
 * refusal dialogs from, announced through {@link SaveGate.onChange} —
 * the app's onChange idiom.
 */
export type SaveGateState =
  /** No save attempt in this context yet. */
  | { phase: 'idle' }
  /** A run is in flight; `rung` is the ladder position (1: first budget, 2: the explicit retry). */
  | { phase: 'verifying'; rung: 1 | 2; customId: string; name: string }
  /** The first rung spent its budget; the explicit "Try again" (story 40) is offered. Nothing is stored. */
  | { phase: 'awaiting-retry'; customId: string; name: string }
  /** Verified and persisted (stories 22, 26): the store now holds the Custom Maze under its id. */
  | { phase: 'saved'; customId: string; name: string }
  /** No Route exists (story 24): the save is refused, nothing is stored,
   * and `stuck` carries the solver's last failed candidate for the editor
   * to point at (null when no candidate ever ran). */
  | { phase: 'refused'; customId: string; name: string; stuck: SolveAttempt | null }
  /** Both rungs spent their budgets (stories 25, 41): final, nothing stored. */
  | { phase: 'too-complex'; customId: string; name: string }
  /** Cancelled (story 23): nothing was stored, and the draft is still the editor's. */
  | { phase: 'cancelled'; customId: string; name: string }

/** The gate's options: everything a test or composition injects. */
export interface SaveGateOptions {
  /** The clock forwarded to every rung's budget check. Tests inject a
   * fake so no test ever waits 30 seconds (spec #41, Testing
   * Decisions "Budget knob"). */
  readonly clock?: SolveClock
}

/**
 * The session layer's save flow: one Custom Maze draft taken through
 * verification to persistence (or refused). One verification at a time
 * — a {@link SaveGate.save} while a run is in flight abandons it and
 * begins a fresh ladder for the new draft.
 */
export class SaveGate {
  readonly #store: ProgressStore
  readonly #runner: VerificationRunner
  /** The draft the active verification context is for; the persist
   * step's source of file text and identity. */
  #draft: CustomMazeDraft | null = null
  #state: SaveGateState = { phase: 'idle' }
  /** Fired on every state change (the app's onChange idiom). */
  onChange: (() => void) | null = null

  constructor(
    store: ProgressStore,
    executor: VerifyExecutor = inlineVerifyExecutor,
    options: SaveGateOptions = {},
  ) {
    this.#store = store
    this.#runner = new VerificationRunner(executor, { clock: options.clock })
    this.#runner.onChange = () => this.#runnerChanged()
  }

  /** The save attempt's current state. */
  get state(): SaveGateState {
    return this.#state
  }

  /**
   * Take a draft through the gate: its file text is parsed (the editor
   * keeps its state parser-valid — a MazeFileError here is a caller
   * bug, and a loud one beats a stored lie), then verified at the
   * ladder's first rung. Nothing is stored until the verified verdict.
   */
  save(draft: CustomMazeDraft): void {
    const file = loadTierMazeFile(draft.fileText)
    this.#draft = draft
    this.#runner.start(file.maze, draft.customId, file.meta.tier)
  }

  /**
   * Run the explicit retry (story 40): the same draft again, at the
   * retry budget. Only the retry offer makes this valid.
   */
  retry(): void {
    this.#runner.retry()
  }

  /**
   * Abandon the save attempt (story 23): nothing was stored, and the
   * draft is still the editor's. Cancelling an idle or already-ended
   * attempt does nothing.
   */
  cancel(): void {
    this.#runner.cancel()
  }

  /**
   * End the whole verification context: back to idle, any run in flight
   * abandoned, nothing stored or unstored (ticket #50). The editor flow
   * calls it when a fresh authoring context opens — a previous save's
   * "saved" or "refused" verdict must never leak into a new draft's
   * screen as a stale dialog. Silent, unlike the verdicts: the reset is
   * plumbing, and the caller announces its own transition right after.
   */
  reset(): void {
    this.#runner.cancel()
    this.#draft = null
    this.#state = { phase: 'idle' }
  }

  /** Map the runner's state onto the gate's, persisting on the verified verdict. */
  #runnerChanged(): void {
    const draft = this.#draft
    if (draft === null) {
      return
    }
    switch (this.#runner.state.phase) {
      case 'verifying':
        this.#set({ phase: 'verifying', rung: this.#runner.state.rung, customId: draft.customId, name: draft.name })
        break
      case 'awaiting-retry':
        this.#set({ phase: 'awaiting-retry', customId: draft.customId, name: draft.name })
        break
      case 'verified': {
        const { route, pars } = this.#runner.state.verified
        this.#store.saveCustomMaze(draft.customId, { fileText: draft.fileText, route, pars })
        this.#set({ phase: 'saved', customId: draft.customId, name: draft.name })
        break
      }
      case 'no-route':
        this.#set({ phase: 'refused', customId: draft.customId, name: draft.name, stuck: this.#runner.state.stuck })
        break
      case 'too-complex':
        this.#set({ phase: 'too-complex', customId: draft.customId, name: draft.name })
        break
      case 'cancelled':
        this.#set({ phase: 'cancelled', customId: draft.customId, name: draft.name })
        break
      case 'idle':
        break
    }
  }

  #set(state: SaveGateState): void {
    this.#state = state
    this.onChange?.()
  }
}
