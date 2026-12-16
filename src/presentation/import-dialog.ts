import type { ImportFlowState } from '../session/import-flow'
import type { ReplayFailure } from '../content/simulate'
import type { SolveAttempt } from '../content/solver'

/**
 * The gallery's import dialog (spec #41 stories 38–43; ADR 0022
 * "Sharing"; ticket #48): the paste path that treats iOS and Android
 * alike — a real DOM dialog over the app's {@link ImportFlow}, which
 * decides every state; this screen only renders it and feeds it the
 * player's input (ADR 0022's layering: the Session layer owns the
 * lifecycle and stays DOM-free).
 *
 * One dialog, one import attempt. The paste field hands its text to
 * `present`; the flow's state then drives the body: parse errors and
 * refusals stay next to the field for fixing, a duplicate identity
 * asks Replace or Keep both, "Verifying…" shows a Cancel, the budget
 * ladder's first stop offers the once-only "Try again", and the ends —
 * verified, no-route, too complex, cancelled — say so plainly. A
 * refusal that leaves the received Maze stored unverified also offers
 * Delete, so the dead end can be cleaned up in place. Escape (the
 * dialog's native cancel) hands the flow its own cancel — a decision
 * is declined, a run stops, and anything already stored stays stored,
 * unverified and whole (GLOSSARY: **Unverified**).
 *
 * Accessibility (ADR 0011, the settings sheet's idiom): a native
 * <dialog> for focus trapping and Escape; the verdict paragraph is a
 * live region (`role="status"`) so state changes are announced; every
 * action is a real button with visible focus.
 */

/** What the dialog needs of the app (the real RingMazeApp satisfies it). */
export interface ImportDialogApp {
  /** The import flow — the states this dialog renders and drives. */
  readonly importFlow: {
    /** The import attempt's current state. */
    readonly state: ImportFlowState
    /** Fired on every state change (the app's onChange idiom). */
    onChange: (() => void) | null
    present(text: string): void
    accept(choice: 'replace' | 'keep-both'): void
    retry(): void
    cancel(): void
  }
  /** Delete a stored Custom Maze (the refused endings' cleanup). */
  deleteCustomMaze(customId: string): void
}

/** What mounting returns: the gallery opens and closes the dialog. */
export interface ImportDialog {
  /** Open the dialog as a modal. A ended attempt re-opens as the fresh
   * paste form; a state that cannot outlive the dialog never lingers. */
  open(): void
  close(): void
  /** Re-render the body from the flow's current state. */
  refresh(): void
  readonly isOpen: boolean
}

/** The dialog's opening line: what paste is for, in the glossary's words. */
const INTRO =
  'Paste the text a friend\u2019s Share copied — a Custom Maze file. It is checked here before it can play.'

/**
 * Where the solver's last failed candidate says the Ball gets stuck
 * (spec story 24's hint, in the glossary's words). The failure kinds
 * are the replay's diagnostics, not player language — this is where
 * they become one.
 */
const STUCK_PHRASES: Record<ReplayFailure, string> = {
  release: 'at its starting Gate',
  pocket: 'at the rim Pocket',
  drop: 'at the drop into the chute',
  transfer: 'at a transfer between parts',
  carry: 'during the Paddle\u2019s carry',
  home: 'on the way to Home',
}

/** The stuck hint for the no-route refusal: the last failure's place, or the plain fact. */
const stuckHint = (stuck: SolveAttempt | null): string => {
  if (stuck === null || stuck.failure === null) {
    return 'the solver found no way through'
  }
  return `the Ball gets stuck ${STUCK_PHRASES[stuck.failure]}`
}

/** jsdom does not implement <dialog>'s methods; every real browser does. */
const showDialog = (dialog: HTMLDialogElement): void => {
  if (typeof dialog.showModal === 'function') {
    dialog.showModal()
  } else {
    dialog.open = true
  }
}

/** See {@link showDialog}. */
const closeDialog = (dialog: HTMLDialogElement): void => {
  if (typeof dialog.close === 'function') {
    dialog.close()
  } else {
    dialog.open = false
  }
}

/** One state's view: its verdict line, its actions, whether the paste field is still the point. */
interface StateView {
  /** The live region's text ('' while there is nothing to say). */
  readonly status: string
  /** The actions, in render order: label and the flow call the click makes. */
  readonly actions: readonly { readonly label: string; readonly action: string; readonly run: () => void }[]
  /** Whether the paste field shows (early states keep it for fixing). */
  readonly paste: boolean
}

/**
 * The dialog's views, straight from the flow's states (tests/import-dialog.test.ts
 * pins each; tests/import-flow.test.ts pins the states themselves).
 */
const viewOf = (state: ImportFlowState, app: ImportDialogApp, close: () => void, pasteText: () => string): StateView => {
  // The flow, held once: every action below drives the same flow the
  // dialog was mounted with, without re-navigating the app each time.
  const flow = app.importFlow
  const closeAction = { label: 'Close', action: 'close', run: close }
  const importAction = { label: 'Import', action: 'import', run: () => flow.present(pasteText()) }
  switch (state.phase) {
    case 'idle':
      return { status: '', actions: [importAction, closeAction], paste: true }
    case 'parse-error':
      return {
        status: `That text is not a Maze file this game can read. ${state.error.message}`,
        actions: [importAction, closeAction],
        paste: true,
      }
    case 'refused-not-custom':
      return {
        status:
          'That text is a played Maze\u2019s file, not a Custom Maze — only player-authored Mazes can be imported.',
        actions: [importAction, closeAction],
        paste: true,
      }
    case 'decision':
      return {
        status: `A Custom Maze with this identity is already here as \u201c${state.storedName}\u201d.`,
        actions: [
          { label: 'Replace', action: 'replace', run: () => flow.accept('replace') },
          { label: 'Keep both', action: 'keep-both', run: () => flow.accept('keep-both') },
          { label: 'Cancel', action: 'cancel', run: () => flow.cancel() },
        ],
        paste: false,
      }
    case 'verifying':
      return {
        status:
          state.rung === 1
            ? `Verifying \u201c${state.name}\u201d\u2026`
            : `Verifying \u201c${state.name}\u201d\u2026 (second attempt)`,
        actions: [{ label: 'Cancel', action: 'cancel', run: () => flow.cancel() }],
        paste: false,
      }
    case 'awaiting-retry':
      return {
        status: `\u201c${state.name}\u201d is taking this device longer than the first try allows. Try once more with a longer budget?`,
        actions: [
          { label: 'Try again', action: 'retry', run: () => flow.retry() },
          { label: 'Cancel', action: 'cancel', run: () => flow.cancel() },
        ],
        paste: false,
      }
    case 'verified':
      return { status: `\u201c${state.name}\u201d is verified and ready to play.`, actions: [closeAction], paste: false }
    case 'refused-no-route':
      return {
        status: `No Route exists in \u201c${state.name}\u201d — ${stuckHint(state.stuck)}. It stays saved here, unverified.`,
        actions: [
          {
            label: 'Delete',
            action: 'delete',
            // The dead end cleaned up, the attempt is over — the
            // dialog closes with the Maze gone.
            run: (): void => {
              app.deleteCustomMaze(state.customId)
              close()
            },
          },
          closeAction,
        ],
        paste: false,
      }
    case 'too-complex':
      return {
        status: `\u201c${state.name}\u201d is too complex for this device — both tries spent their time. It stays saved here, unverified.`,
        actions: [
          {
            label: 'Delete',
            action: 'delete',
            run: (): void => {
              app.deleteCustomMaze(state.customId)
              close()
            },
          },
          closeAction,
        ],
        paste: false,
      }
    case 'cancelled':
      return {
        status:
          state.kept === null
            ? 'Import cancelled.'
            : `Import cancelled — \u201c${state.kept.name}\u201d stays saved here, unverified.`,
        actions: [closeAction],
        paste: false,
      }
  }
}

/**
 * Mount the import dialog into `root` (which the gallery owns, like
 * the delete confirmation). The flow's `onChange` is this dialog's
 * render signal — the gallery is its only listener, so wiring here is
 * the composition.
 */
export function mountImportDialog(root: HTMLElement, app: ImportDialogApp): ImportDialog {
  // The flow, held once: every wire below (render signal, Escape,
  // re-render) drives the same object, without re-navigating the app.
  const flow = app.importFlow
  const dialog = document.createElement('dialog')
  dialog.className = 'custom-import'
  dialog.dataset.customImport = ''
  dialog.setAttribute('aria-label', 'Import a Custom Maze')
  root.appendChild(dialog)

  const heading = document.createElement('h2')
  heading.textContent = 'Import a Custom Maze'
  dialog.appendChild(heading)
  const intro = document.createElement('p')
  intro.className = 'custom-import-intro'
  intro.textContent = INTRO
  dialog.appendChild(intro)
  const paste = document.createElement('textarea')
  paste.className = 'custom-import-paste'
  paste.dataset.customImportPaste = ''
  paste.setAttribute('aria-label', 'Pasted Custom Maze text')
  paste.rows = 8
  paste.spellcheck = false
  paste.placeholder = 'maze …\ncustom …\n…'
  dialog.appendChild(paste)
  const status = document.createElement('p')
  status.className = 'custom-import-status'
  status.dataset.customImportStatus = ''
  // A live region: the verdict ("parse error", "verified", "too
  // complex") is announced when it arrives (ADR 0011).
  status.setAttribute('role', 'status')
  dialog.appendChild(status)
  const actions = document.createElement('div')
  actions.className = 'custom-import-actions'
  dialog.appendChild(actions)

  /** The dialog's read on the paste field (the Import button's input). */
  const pasteText = (): string => paste.value

  const close = (): void => closeDialog(dialog)

  /** The action list's identity: each action's id and label, in render order. */
  type ActionIdentity = readonly { readonly action: string; readonly label: string }[]

  /** The actions the buttons currently render — null before the first render. */
  let renderedActions: ActionIdentity | null = null

  /** Two action lists are the same actions: same ids and labels, in order. */
  const sameActions = (a: ActionIdentity, b: ActionIdentity | null): boolean =>
    b !== null && a.length === b.length && a.every((x, i) => x.action === b[i]!.action && x.label === b[i]!.label)

  /** Render the body for `state` as-is. */
  const render = (state: ImportFlowState): void => {
    const view = viewOf(state, app, close, pasteText)
    status.textContent = view.status
    paste.hidden = !view.paste
    // The buttons are the click targets, so a rebuild mid-click swallows
    // it: mousedown landed on the old node, replaceChildren takes the
    // buttons away, and the click lands on nothing (issue #57). The flow
    // announces every solver progress tick, and while the phase stays
    // put the actions are the same actions — so the rebuild is keyed by
    // the action list's identity, and only a changed list rebuilds. The
    // run closures read the flow live or hold per-mount values; the one
    // state-bound closure (Delete's customId) cannot repeat under one
    // identity with a different id — the refused ends are only ever
    // reached through renders that change the identity.
    const identity: ActionIdentity = view.actions.map(({ action, label }) => ({ action, label }))
    if (!sameActions(identity, renderedActions)) {
      renderedActions = identity
      actions.replaceChildren(
        ...view.actions.map(({ label, action, run }) => {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'custom-import-action'
          button.dataset.customImportAction = action
          button.textContent = label
          button.addEventListener('click', run)
          return button
        }),
      )
    }
  }

  /** The phases a finished attempt leaves behind: reopening starts fresh. */
  const isEnded = (state: ImportFlowState): boolean =>
    state.phase === 'verified' || state.phase === 'refused-no-route' || state.phase === 'too-complex' || state.phase === 'cancelled'

  const refresh = (): void => {
    if (!dialog.open) {
      return
    }
    render(flow.state)
  }
  // The onChange slot may already be wired (at composition the app
  // announces the flow's store changes on it) — chain, never replace:
  // the app's announcement and this dialog's render are both the flow's
  // listeners, and the DOM must not silence the app.
  const previousOnChange = flow.onChange
  flow.onChange = () => {
    previousOnChange?.()
    refresh()
  }

  // Escape is the dialog's native cancel; the flow gets the same
  // decision the Cancel button makes. Cancelling an idle or ended
  // attempt does nothing, so this is safe to leave wired.
  dialog.addEventListener('cancel', () => {
    flow.cancel()
  })

  return {
    open(): void {
      // An ended attempt's verdict has been seen (or dismissed); the
      // next open is a new import attempt over the same flow.
      render(isEnded(flow.state) ? { phase: 'idle' } : flow.state)
      showDialog(dialog)
      if (!paste.hidden) {
        paste.focus()
      }
    },
    close,
    refresh,
    get isOpen(): boolean {
      return dialog.open
    },
  }
}
