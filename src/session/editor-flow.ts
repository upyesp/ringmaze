import type { PlayedMaze } from '../content/played-mazes'
import { degreeToRadians, loadMazeFile, MazeFileError, serializeMazeFile } from '../content/maze-file'
import {
  addBlocker,
  addGate,
  addJump,
  addTrap,
  beginEditorDraft,
  moveBlocker,
  moveGate,
  moveJump,
  movePaddle,
  movePocket,
  moveTrap,
  partEntry,
  removeBlocker,
  removeGate,
  removeJump,
  removeTrap,
  renameDraft,
  type AddablePartKind,
  type EditorDraft,
  type EditorMutation,
  type PartRef,
} from './editor'
import { customSection, type TemplateOption } from './gallery'
import type { ProgressStore } from './progress'
import type { SaveGate } from './save-gate'

/**
 * The editor flow (ADR 0022 "Editor"; spec #41 stories 1–5, 7–24;
 * ticket #50): the Session layer's Custom Maze authoring lifecycle.
 * Authoring is clone-and-tweak: the flow opens the Template picker (the
 * gallery's own data — the played set plus the stored Customs), clones
 * the chosen Template through the store's minter (a fresh `custom` id,
 * the next default "Custom N" — a clone never inherits its Template's
 * name), and hands the draft to the T8 editor model for part edits.
 * Edit on a stored Custom reopens that very identity in place (story
 * 21 — results follow the Maze), and the naming field rewrites the
 * draft's `name` line through the model's refusals.
 *
 * Saving is the T5 save gate's job: the flow hands the gate the
 * draft's CURRENT file text — the file is always the truth (ADR 0020)
 * — and a verified verdict closes the editor (back to the Gallery);
 * every other verdict leaves the draft open for fixing, the gate's
 * state carrying what the screen renders ("Verifying…" with cancel,
 * the once-only Try-again, the no-route stuck hint, "too complex").
 * Entering a fresh context resets the gate, so a previous save's
 * verdict never leaks in as a stale dialog.
 *
 * The flow decides; the presentation renders. Its states are what the
 * editor screen builds the picker and the editor from, announced
 * through {@link EditorFlow.onChange} — the app's onChange idiom.
 */
export type EditorFlowState =
  /** No authoring context open — the Gallery is showing. */
  | { phase: 'closed' }
  /** The Template picker is showing (the New Custom Maze card's click). */
  | { phase: 'picking'; readonly templates: readonly TemplateOption[] }
  /** The editor is showing: a draft under part edits, under its
   * minted-or-stored `custom` id, with the part a gesture or marker
   * has selected (the Remove button's target). */
  | { phase: 'editing'; readonly customId: string; readonly draft: EditorDraft; readonly selected: PartRef | null }

/** Where a Template's file text comes from: the app composes it from
 * the played set and the store, so the flow never reaches into either's
 * internals. A resolver that cannot find its Template throws — an id
 * the gallery did not offer is a bug, and a loud one. */
export type TemplateResolver = (template: TemplateOption) => string

/** The flow's dependencies: everything a test or composition injects. */
export interface EditorFlowDeps {
  /** The save gate this flow saves through (the app owns it too). */
  readonly gate: SaveGate
  /** The device's progress store: the id and default-name minter, and
   * the stored Customs an Edit opens. */
  readonly progress: ProgressStore
  /** The played set, for the picker's template data (the gallery's own
   * builder, so the picker can never drift from the gallery). */
  readonly mazes: readonly PlayedMaze[]
  /** Resolves a picker option to its Maze file text. */
  readonly resolveTemplate: TemplateResolver
}

export class EditorFlow {
  readonly #gate: SaveGate
  readonly #progress: ProgressStore
  readonly #mazes: readonly PlayedMaze[]
  readonly #resolveTemplate: TemplateResolver
  #state: EditorFlowState = { phase: 'closed' }
  /** Fired on every state change, including the gate's (the app's
   * onChange idiom — the screen re-renders from the flow alone). */
  onChange: (() => void) | null = null

  /** The stale-refusal both part mutations share: the ref the caller
   * held no longer addresses this draft (a part was removed). */
  static readonly #NOT_PART: EditorMutation = { ok: false, reason: 'that part is not part of this draft' }

  constructor(deps: EditorFlowDeps) {
    this.#gate = deps.gate
    this.#progress = deps.progress
    this.#mazes = deps.mazes
    this.#resolveTemplate = deps.resolveTemplate
    // The gate's verdicts are the flow's outcomes: a verified save
    // closes the editor; every verdict (and every ladder step) must
    // re-render the screen the gate's dialog lives on.
    this.#gate.onChange = () => this.#gateChanged()
  }

  /** The authoring context's current state. */
  get state(): EditorFlowState {
    return this.#state
  }

  /** The editing draft's serialized file text — the file is the truth —
   * or null while no editor is open. The debug hook reads this; the
   * save reads the same bytes. */
  currentFileText(): string | null {
    return this.#state.phase === 'editing' ? serializeMazeFile(this.#state.draft.file) : null
  }

  /** The editing draft's custom id, or null while no editor is open. */
  currentCustomId(): string | null {
    return this.#state.phase === 'editing' ? this.#state.customId : null
  }

  /** Open the Template picker (the New Custom Maze card's click). The
   * picker's data is the gallery's own Custom section — the played set
   * and the stored Customs — so it can never drift from the cards. */
  openPicker(): void {
    if (this.#state.phase !== 'closed') {
      throw new Error('the editor is already open — close it first')
    }
    this.#gate.reset()
    this.#set({
      phase: 'picking',
      templates: customSection(this.#progress, this.#mazes).newCard.templates,
    })
  }

  /**
   * Clone the picked Template into a new draft (spec stories 2–5): the
   * store mints the identity — a fresh `custom` id and the next default
   * "Custom N" name, never the Template's own — and the draft opens on
   * the Template's parts, under the Template Tier's rules (fixed at
   * creation, ADR 0022).
   */
  pick(templateId: string): void {
    if (this.#state.phase !== 'picking') {
      throw new Error('the Template picker is not open — a pick comes from the picker')
    }
    const option = this.#state.templates.find((template) => template.id === templateId)
    if (option === undefined) {
      throw new Error(`no Template “${templateId}” was offered — the picker's data is the gallery's`)
    }
    const text = this.#resolveTemplate(option)
    // The store mints: one id-and-name source (the "Custom N" rule and
    // the uniqueness both live there — never re-derived here).
    const draft = this.#progress.createCustomDraft(text)
    this.#begin(draft.customId, draft.name, draft.fileText)
  }

  /**
   * Edit a stored Custom Maze in place (spec story 21): the SAME custom
   * id and name reopen for editing, so a save keeps its identity and —
   * with it — its results.
   */
  edit(customId: string): void {
    if (this.#state.phase !== 'closed') {
      throw new Error('the editor is already open — close it first')
    }
    const entry = this.#progress.customMaze(customId)
    if (entry === null) {
      throw new Error(`no Custom Maze “${customId}” is stored`)
    }
    const meta = loadMazeFile(entry.fileText).meta
    this.#begin(customId, meta.name ?? '', entry.fileText)
  }

  /**
   * Rename the draft (the naming field): the model's refusals are the
   * field's inline errors — “#” starts a comment, past 60 characters,
   * empty. A refusal keeps the draft; the screen surfaces `reason`.
   */
  rename(name: string): EditorMutation {
    if (this.#state.phase !== 'editing') {
      throw new Error('the editor is not open — naming edits the open draft')
    }
    const renamed = renameDraft(this.#state.draft, name)
    if (renamed.ok) {
      this.#set({ phase: 'editing', customId: this.#state.customId, draft: renamed.draft, selected: this.#state.selected })
    }
    return renamed
  }

  /**
   * Select a part (a tap on its marker, or a drag's pointer-down): the
   * Remove button's target, and the screen's highlight. Null clears.
   */
  select(ref: PartRef | null): void {
    if (this.#state.phase !== 'editing') {
      throw new Error('the editor is not open — selecting selects a part of the open draft')
    }
    this.#set({ phase: 'editing', customId: this.#state.customId, draft: this.#state.draft, selected: ref })
  }

  /**
   * Move the referenced part to the pointer's polar angle (the model
   * snaps to whole degrees). A refusal keeps the draft and hands the
   * loader's reason back — the Pocket pinned at 12 o'clock, the Spout's
   * one Entry Gate — for the screen to surface inline.
   */
  movePart(ref: PartRef, toRadians: number): EditorMutation {
    if (this.#state.phase !== 'editing') {
      throw new Error('the editor is not open — moving moves a part of the open draft')
    }
    const { customId, draft, selected } = this.#state
    let mutation: EditorMutation
    switch (ref.kind) {
      case 'gate': {
        const gate = partEntry(draft, ref)
        mutation = gate === null ? EditorFlow.#NOT_PART : moveGate(draft, gate, toRadians)
        break
      }
      case 'paddle': {
        const paddle = partEntry(draft, ref)
        mutation = paddle === null ? EditorFlow.#NOT_PART : movePaddle(draft, paddle.ring, toRadians)
        break
      }
      case 'blocker': {
        const blocker = partEntry(draft, ref)
        mutation = blocker === null ? EditorFlow.#NOT_PART : moveBlocker(draft, blocker, toRadians)
        break
      }
      case 'trap': {
        const trap = partEntry(draft, ref)
        mutation = trap === null ? EditorFlow.#NOT_PART : moveTrap(draft, trap, toRadians)
        break
      }
      case 'jump': {
        const jump = partEntry(draft, ref)
        mutation = jump === null ? EditorFlow.#NOT_PART : moveJump(draft, jump, toRadians)
        break
      }
      case 'pocket':
        mutation = movePocket(draft, toRadians)
        break
    }
    if (mutation.ok) {
      this.#set({ phase: 'editing', customId, draft: mutation.draft, selected })
    }
    return mutation
  }

  /**
   * Add a part of the given kind at its default spot; the author drags
   * it into place. The added part becomes the selection, so the very
   * next gesture (a drag, or Remove) acts on it. A refusal — the wall
   * already holds a Gate at the default spot, say — keeps the draft
   * and hands the loader's reason back.
   */
  addPart(kind: AddablePartKind): EditorMutation {
    if (this.#state.phase !== 'editing') {
      throw new Error('the editor is not open — adding adds to the open draft')
    }
    const { customId, draft } = this.#state
    let mutation: EditorMutation
    switch (kind) {
      case 'gate':
        mutation = addGate(draft, 'rim', degreeToRadians(90), 20)
        break
      case 'blocker':
        mutation = addBlocker(draft, degreeToRadians(180))
        break
      case 'trap':
        mutation = addTrap(draft, degreeToRadians(270), 20)
        break
      case 'jump':
        mutation = addJump(draft, degreeToRadians(30), degreeToRadians(60))
        break
    }
    if (mutation.ok) {
      const content = mutation.draft.file.content
      const addedIndex =
        kind === 'gate'
          ? content.gates.length - 1
          : kind === 'blocker'
            ? content.blockers.length - 1
            : kind === 'trap'
              ? content.traps.length - 1
              : content.jumps.length - 1
      this.#set({ phase: 'editing', customId, draft: mutation.draft, selected: { kind, index: addedIndex } })
    }
    return mutation
  }

  /**
   * Remove the referenced part. Paddles and the hub Pocket have no
   * remove — the language locks their count and position — so the
   * screen never offers one; a stale call is refused, not guessed.
   */
  removePart(ref: PartRef): EditorMutation {
    if (this.#state.phase !== 'editing') {
      throw new Error('the editor is not open — removing removes a part of the open draft')
    }
    const { customId, draft } = this.#state
    let mutation: EditorMutation
    switch (ref.kind) {
      case 'gate': {
        const gate = partEntry(draft, ref)
        mutation = gate === null ? EditorFlow.#NOT_PART : removeGate(draft, gate)
        break
      }
      case 'blocker': {
        const blocker = partEntry(draft, ref)
        mutation = blocker === null ? EditorFlow.#NOT_PART : removeBlocker(draft, blocker)
        break
      }
      case 'trap': {
        const trap = partEntry(draft, ref)
        mutation = trap === null ? EditorFlow.#NOT_PART : removeTrap(draft, trap)
        break
      }
      case 'jump': {
        const jump = partEntry(draft, ref)
        mutation = jump === null ? EditorFlow.#NOT_PART : removeJump(draft, jump)
        break
      }
      case 'paddle':
        mutation = {
          ok: false,
          reason: 'each Ring turns on exactly one Paddle — its count is the language’s, not the editor’s',
        }
        break
      case 'pocket':
        mutation = {
          ok: false,
          reason: 'the Pocket sits above Home at 12 o’clock — the language pins it, so it cannot be removed',
        }
        break
    }
    if (mutation.ok) {
      this.#set({ phase: 'editing', customId, draft: mutation.draft, selected: null })
    }
    return mutation
  }

  /**
   * Save: hand the gate the draft's current file text and identity. The
   * gate runs the ladder ("Verifying…" → verified / refused / too
   * complex / cancelled); a verified verdict closes this editor from
   * {@link EditorFlow.#gateChanged}. One save at a time — saving again
   * abandons the previous ladder, exactly as the gate promises.
   */
  save(): void {
    if (this.#state.phase !== 'editing') {
      throw new Error('the editor is not open — saving saves the open draft')
    }
    const { customId, draft } = this.#state
    const name = draft.file.meta.name
    if (name === undefined || name === '') {
      // The minted and stored identities always carry a name; a nameless
      // draft is a flow bug, and a loud one beats a stored lie.
      throw new Error('the draft carries no Maze name — name it before saving')
    }
    this.#gate.save({ customId, name, fileText: serializeMazeFile(draft.file) })
  }

  /** The save dialog's Try-again: rerun the ladder's second rung. */
  retry(): void {
    this.#gate.retry()
  }

  /** The save dialog's Cancel (story 23): abandon the run, keep editing. */
  cancelSave(): void {
    this.#gate.cancel()
  }

  /**
   * Leave the editor (the back button): the draft is discarded —
   * nothing was stored (a save persists only on a verified verdict) —
   * and a verification still in flight is abandoned so it cannot land
   * a save the author walked away from. Closing a closed editor does
   * nothing (the back button and a saved verdict may race).
   */
  close(): void {
    if (this.#state.phase === 'closed') {
      return
    }
    this.#gate.cancel()
    this.#set({ phase: 'closed' })
  }

  /** Begin an editing context from a Template's file text under an identity. */
  #begin(customId: string, name: string, templateText: string): void {
    this.#gate.reset()
    try {
      const draft = beginEditorDraft(templateText, { customId, ...(name === '' ? {} : { name }) })
      this.#set({ phase: 'editing', customId, draft, selected: null })
    } catch (error) {
      // The played set's texts always load; stored Customs were
      // validated at save and at every boot. A throw here is a store
      // bug, and a loud one beats an editor that cannot open.
      if (error instanceof MazeFileError) {
        throw new Error(`the Template's file does not load: ${error.message}`)
      }
      throw error
    }
  }

  /** The gate spoke: a verified save closes the editor (back to the
   * Gallery — story 22's payoff); every other verdict keeps editing,
   * with the gate's state on screen. A verdict for some other context
   * (a direct gate save in a test) never closes this editor. */
  #gateChanged(): void {
    if (
      this.#gate.state.phase === 'saved' &&
      this.#state.phase === 'editing' &&
      this.#state.customId === this.#gate.state.customId
    ) {
      this.close()
      return
    }
    this.#emit()
  }

  #set(state: EditorFlowState): void {
    this.#state = state
    this.#emit()
  }

  #emit(): void {
    this.onChange?.()
  }
}
