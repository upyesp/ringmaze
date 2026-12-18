import { mazeViewBoxReach, mazeSvgMarkup } from './maze-preview'
import { partIconSvg } from './editor-part-icons'
import type { RingMazeApp } from '../session/app'
import { partPositions, EditorSurface } from '../session/editor-surface'
import type { EditorFlowState } from '../session/editor-flow'
import type { AddablePartKind } from '../session/editor'
import type { SaveGateState } from '../session/save-gate'
import type { SolveAttempt } from '../content/solver'

/**
 * The editor screen (ADR 0022; spec #41 stories 7–24, 48; ticket #50):
 * the Template picker and the authoring board, as DOM UI — real
 * buttons and fields, keyboard focusable, focus visible (ADR 0011) —
 * with the Maze drawn exactly as it will play: the same markup pieces
 * the gallery's previews draw ({@link mazeSvgMarkup}), plus a selection
 * layer whose geometry IS the hit-area geometry ({@link partPositions}).
 * The rings stay hidden while nothing is picked — the board shows the
 * Maze as it plays — and a picked part wears a ring exactly where the
 * pointer grabs it.
 *
 * The screen renders the editor flow's states and drives its methods;
 * it decides nothing. Drags speak the game's gesture vocabulary into
 * the {@link EditorSurface}, which hands polar angles to the flow,
 * which hands them to the T8 model, which snaps to whole degrees and
 * re-loads the file — so what a drag leaves behind is always a
 * parse-valid Maze file. Refusals (the Pocket dragged off 12 o'clock,
 * a refused rename, a refused add) surface inline, in the loader's
 * own words.
 *
 * Saving is the T5 save gate's dialog: "Verifying…" with cancel, the
 * once-only Try-again, the no-route refusal with the stuck hint,
 * "too complex for this device". A verified save closes the editor —
 * the flow does that — and the gallery re-appears.
 *
 * Accessibility note (spec story 48): every control here is a real
 * DOM button or field. Dragging a part has NO keyboard-reachable
 * equivalent today — the flag the ticket asks for, reported rather
 * than silently dropped: add/remove and naming are reachable, part
 * moves are pointer-only (a follow-up may add nudge keys).
 */

/** What the editor needs beyond the app: nothing today — the surface
 * and the flow come from the app itself. */
export interface EditorScreen {
  /** Re-render from the editor flow's current state. */
  refresh(): void
}

/** Where the Ball was last stuck, in the loader's voice. Keyed by the
 * replay failure stage the solver's diagnostics name. */
const STUCK_HINTS: Record<NonNullable<SolveAttempt['failure']>, string> = {
  release: 'the Ball never leaves the Spout — check the Entry Gate under it',
  pocket: 'the Ball never settles in the rim Pocket',
  drop: 'no turn of the Outer Ring drops the Ball into the Inner Ring',
  transfer: 'the Ball falls out of the Maze after the drop',
  carry: 'the Ball never comes to rest where the Inner Paddle can carry it',
  home: 'no turn of the Inner Ring brings the Ball to Home',
}

/** The stuck hint's sentence for the refusal dialog. */
const stuckHint = (stuck: SolveAttempt | null): string =>
  stuck === null || stuck.failure === null
    ? 'the Solver found no Route to try — the Maze admits no path from the Spout to Home'
    : STUCK_HINTS[stuck.failure]

/**
 * The pane's voice for a refusal: the loader speaks for the file —
 * "Line 7: …", "… (line 3)" — but the author edits on the board, where
 * there are no lines to look at. The pane keeps the message and drops
 * the file's line numbers.
 */
const authorMessage = (reason: string): string =>
  reason.replace(/^Line \d+:\s*/, '').replace(/\s*\(lines? \d+(?:, \d+)*\)/g, '')

/** The addable kinds and their controls, in render order. The button
 * wears the part's miniature (see editor-part-icons) beside the word;
 * "Add" lives in the accessible name, not the visible text. */
const ADD_CONTROLS: readonly { readonly kind: AddablePartKind; readonly label: string }[] = [
  { kind: 'gate', label: 'Gate' },
  { kind: 'blocker', label: 'Blocker' },
  { kind: 'trap', label: 'Trap' },
  { kind: 'jump', label: 'Ramp' },
]

/** The dialog states the save dialog exists for. A cancelled save says
 * nothing (the dialog just closes); a saved one closed the editor. */
const isDialogWorthy = (state: SaveGateState): boolean =>
  state.phase === 'verifying' || state.phase === 'awaiting-retry' || state.phase === 'refused' || state.phase === 'too-complex'

/** jsdom does not implement <dialog>'s showModal/close, so feature-detect
 * them (every real browser has them; jsdom falls back to the open flag)
 * — the same idiom the import dialog uses, and the same code paths. */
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

export function mountEditor(root: HTMLElement, app: RingMazeApp): EditorScreen {
  const flow = app.editor
  const surface = new EditorSurface(flow)
  /** The inline-refusal line (rename/add/remove/drag refusals), in the
   * loader's own words. Cleared by the next accepted action. */
  let refusalMessage: string | null = null
  /** The dialog state the author dismissed ("Keep editing"), so a
   * refresh never re-opens a refused save's dialog over their head. */
  let dismissedDialog: string | null = null
  surface.onRefusal = (reason) => {
    refusalMessage = reason
  }

  /** The save dialog lives at the root, outside every rebuild. */
  const dialog = document.createElement('dialog')
  dialog.className = 'editor-save-dialog'
  dialog.dataset.editorSave = ''
  dialog.setAttribute('aria-label', 'Saving this Custom Maze')
  const dialogHeading = document.createElement('h2')
  dialog.appendChild(dialogHeading)
  const dialogBody = document.createElement('div')
  dialogBody.className = 'editor-save-body'
  dialogBody.dataset.editorSaveBody = ''
  dialog.appendChild(dialogBody)
  root.appendChild(dialog)

  // The panel lives above the frame: the naming field, the part
  // controls and the drag flag — rebuilt on every refresh, since none
  // of it outlives a render. (A drag never rebuilds it: the light
  // path touches the board alone.)
  const panel = document.createElement('div')
  panel.className = 'editor-panel'
  root.appendChild(panel)

  // The board frame lives for the screen's whole life: the pointer
  // listeners — and a drag's pointer capture — sit on it, while the
  // board's svg re-renders freely inside. Rebuilding the grabbed
  // element mid-drag would end the gesture; the frame makes that
  // impossible.
  const frame = document.createElement('div')
  frame.className = 'editor-board-frame'
  root.appendChild(frame)

  // The footer lives below the board: the locked rules, then Back and
  // Save together on one row (the picker keeps its Back in the panel).
  // Cleared whenever no editing is on screen, and untouched by a
  // drag's light-path render, like the panel.
  const footer = document.createElement('div')
  footer.className = 'editor-footer'
  root.appendChild(footer)

  /** Map a pointer event into maze-model units through the board svg's
   * viewBox — the same uniform-scale mapping the canvas speaks. */
  const toMazePoint = (event: PointerEvent): { x: number; y: number } => {
    const svg = frame.querySelector('svg')
    if (svg === null) {
      return { x: 0, y: 0 }
    }
    const view = svg.viewBox.baseVal
    const rect = svg.getBoundingClientRect()
    const x = ((event.clientX - rect.left) / rect.width) * view.width + view.x
    const y = ((event.clientY - rect.top) / rect.height) * view.height + view.y
    return { x, y }
  }

  frame.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || flow.state.phase !== 'editing') {
      return
    }
    frame.setPointerCapture(event.pointerId)
    surface.pointerDown(toMazePoint(event))
    refresh()
  })
  frame.addEventListener('pointermove', (event) => {
    if (!surface.dragging) {
      return
    }
    surface.pointerMove(toMazePoint(event))
    // The move already announced a new draft; render it without
    // rebuilding the frame the pointer is captured on.
    refresh()
  })
  const endGesture = (event: PointerEvent): void => {
    if (!surface.dragging) {
      return
    }
    surface.pointerUp()
    if (frame.hasPointerCapture(event.pointerId)) {
      frame.releasePointerCapture(event.pointerId)
    }
    refresh()
  }
  frame.addEventListener('pointerup', endGesture)
  frame.addEventListener('pointercancel', endGesture)

  /** The board: the Maze as it plays, plus the selection layer — rings
   * hidden at rest, shown on the picked part only. The circles stay in
   * the DOM: their centres are the part positions (the hit-area
   * geometry) and the selected/dragged classes light them. */
  const renderBoard = (state: Extract<EditorFlowState, { phase: 'editing' }>): void => {
    const maze = state.draft.file.maze
    const reach = mazeViewBoxReach(maze)
    const viewBox = `${maze.centre.x - reach} ${maze.centre.y - reach} ${reach * 2} ${reach * 2}`
    const markers = partPositions(state.draft)
      .map((position) => {
        const selected = state.selected !== null && state.selected.kind === position.ref.kind && state.selected.index === position.ref.index
        const dragging = surface.draggingRef !== null && surface.draggingRef.kind === position.ref.kind && surface.draggingRef.index === position.ref.index
        const classes = ['editor-marker', `editor-marker-${position.ref.kind}`]
        if (selected) classes.push('editor-marker-selected')
        if (dragging) classes.push('editor-marker-dragging')
        const data = `data-part-kind="${position.ref.kind}" data-part-index="${position.ref.index}"`
        return (
          `<circle class="${classes.join(' ')}" ${data}` +
          ` cx="${(maze.centre.x + position.radius * Math.cos(position.angle)).toFixed(2)}"` +
          ` cy="${(maze.centre.y + position.radius * Math.sin(position.angle)).toFixed(2)}" r="9" />`
        )
      })
      .join('')
    frame.innerHTML =
      `<svg class="editor-maze" viewBox="${viewBox}" data-editor-board role="img" aria-label="Maze board">` +
      mazeSvgMarkup(maze) +
      `<g class="editor-markers">${markers}</g>` +
      '</svg>'
  }

  /** The save dialog, refilled from the gate's state (the T5 states) —
   * only ever for the draft currently being edited. */
  const renderSaveDialog = (): void => {
    const gate = app.saveGate.state
    const editing = flow.state.phase === 'editing' ? flow.state : null
    const mine =
      editing !== null &&
      (gate.phase === 'verifying' || gate.phase === 'awaiting-retry' || gate.phase === 'refused' || gate.phase === 'too-complex') &&
      gate.customId === editing.customId
    if (!mine || !isDialogWorthy(gate)) {
      if (dialog.open) {
        closeDialog(dialog)
      }
      return
    }
    const identity = `${gate.phase}:${gate.customId}`
    if (identity === dismissedDialog) {
      return
    }
    dialogHeading.textContent =
      gate.phase === 'verifying'
        ? 'Verifying…'
        : gate.phase === 'awaiting-retry'
          ? 'Still verifying'
          : gate.phase === 'refused'
            ? 'No Route — not saved'
            : 'Too complex for this device'
    dialogBody.replaceChildren()

    const line = (text: string, dataset?: string): HTMLParagraphElement => {
      const p = document.createElement('p')
      if (dataset !== undefined) {
        p.dataset.editorSaveState = dataset
      }
      p.textContent = text
      return p
    }
    const button = (action: string, label: string, onClick: () => void): HTMLButtonElement => {
      const b = document.createElement('button')
      b.type = 'button'
      b.dataset.editorSaveAction = action
      b.textContent = label
      b.addEventListener('click', onClick)
      return b
    }

    if (gate.phase === 'verifying') {
      dialogBody.appendChild(line('The Solver is looking for a Route. This can take a few seconds.', 'verifying'))
      dialogBody.appendChild(
        button('cancel', 'Cancel', () => {
          flow.cancelSave()
        }),
      )
    } else if (gate.phase === 'awaiting-retry') {
      dialogBody.appendChild(line('The first budget ran out without a Route. Try again with a longer one?', 'awaiting-retry'))
      dialogBody.appendChild(
        button('retry', 'Try again', () => {
          dismissedDialog = null
          flow.retry()
        }),
      )
      dialogBody.appendChild(
        button('cancel', 'Cancel', () => {
          flow.cancelSave()
        }),
      )
    } else if (gate.phase === 'refused') {
      dialogBody.appendChild(line('This Maze has no Route, so it cannot be saved.', 'refused'))
      const hint = document.createElement('p')
      hint.className = 'editor-stuck-hint'
      hint.dataset.editorStuckHint = ''
      hint.textContent = stuckHint(gate.stuck)
      dialogBody.appendChild(hint)
      dialogBody.appendChild(
        button('keep-editing', 'Keep editing', () => {
          dismissedDialog = identity
          closeDialog(dialog)
        }),
      )
    } else if (gate.phase === 'too-complex') {
      dialogBody.appendChild(line('Both verification budgets ran out. This Maze is too complex for this device to verify.', 'too-complex'))
      dialogBody.appendChild(
        button('keep-editing', 'Keep editing', () => {
          dismissedDialog = identity
          closeDialog(dialog)
        }),
      )
    }
    if (!dialog.open) {
      showDialog(dialog)
    }
  }

  /** The picker (the New card's phase): one button per template. */
  const renderPicker = (state: Extract<EditorFlowState, { phase: 'picking' }>): void => {
    const heading = document.createElement('h2')
    heading.className = 'editor-title'
    heading.dataset.editorTitle = ''
    heading.textContent = 'New Custom Maze'
    const back = document.createElement('button')
    back.type = 'button'
    back.className = 'editor-back'
    back.dataset.editorAction = 'back'
    back.textContent = 'Back'
    back.addEventListener('click', () => {
      flow.close()
    })
    const intro = document.createElement('p')
    intro.className = 'editor-intro'
    intro.textContent = 'Start from a copy of a Maze you can see — its parts come with it, its rules come with its Tier.'
    const list = document.createElement('ul')
    list.className = 'editor-templates'
    list.setAttribute('aria-label', 'Templates')
    for (const template of state.templates) {
      const item = document.createElement('li')
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'editor-template'
      button.dataset.templateId = template.id
      button.dataset.templateKind = template.kind
      button.dataset.tier = template.tier
      button.setAttribute('aria-label', `Start from ${template.label}`)
      const label = document.createElement('span')
      label.className = 'editor-template-label'
      label.textContent = template.label
      button.appendChild(label)
      const kind = document.createElement('span')
      kind.className = 'editor-template-kind'
      kind.textContent = template.kind === 'custom' ? 'Custom' : 'Played'
      button.appendChild(kind)
      button.addEventListener('click', () => {
        refusalMessage = null
        try {
          flow.pick(template.id)
        } catch (error) {
          refusalMessage = error instanceof Error ? error.message : String(error)
        }
        refresh()
      })
      item.appendChild(button)
      list.appendChild(item)
    }
    panel.replaceChildren(heading, back, intro, list)
    footer.replaceChildren()
    frame.replaceChildren()
    setTierAccent(null)
    appendRefusal()
  }

  /** The inline-refusal line, when there is one to say. */
  const appendRefusal = (): void => {
    if (refusalMessage === null) {
      return
    }
    const error = document.createElement('p')
    error.className = 'editor-error'
    error.dataset.editorError = ''
    error.setAttribute('role', 'alert')
    error.textContent = authorMessage(refusalMessage)
    panel.appendChild(error)
  }

  /** The screen wears the draft's Tier accent (ADR 0022: a clone keeps
   * its Template's rules — its colour says which). The picker has no
   * Tier of its own to wear. */
  const setTierAccent = (tier: string | null): void => {
    if (tier === null) {
      delete root.dataset.tier
    } else {
      root.dataset.tier = tier
    }
  }

  /** The editing board and its controls. */
  const renderEditing = (state: Extract<EditorFlowState, { phase: 'editing' }>): void => {
    // A drag is in flight: the board updates (the Maze follows the
    // pointer); every control stays exactly as it was — rebuilding
    // the panel mid-gesture would drop the focus and the flow of
    // events the drag depends on.
    if (surface.dragging) {
      renderBoard(state)
      return
    }

    // No read-only title here: the editable name field further down
    // is the Maze's one name. Back sits with Save, below the board,
    // under the rules.
    const back = document.createElement('button')
    back.type = 'button'
    back.className = 'editor-back'
    back.dataset.editorAction = 'back'
    back.textContent = 'Back'
    back.addEventListener('click', () => {
      flow.close()
    })

    // The rules (story 16): displayed, locked. No input exists. They
    // live in the footer, below the board and above Back and Save.
    const rules = document.createElement('div')
    rules.className = 'editor-rules'
    rules.dataset.editorRules = ''
    const ruleFor = (rule: string, text: string): HTMLSpanElement => {
      const span = document.createElement('span')
      span.dataset.editorRule = rule
      span.textContent = text
      return span
    }
    rules.append(
      ruleFor('tier', `Rules come from the Template's Tier (${state.draft.file.meta.tier}) and are locked.`),
      ruleFor('timer', `Timer: ${state.draft.rules.timer ? 'on' : 'off'}`),
      ruleFor('gravity', `Black Hole pull: ${state.draft.rules.gravity === 'radial' ? 'on' : 'off'}`),
    )

    // The naming field (stories 18–20): the flow's refusals inline.
    const naming = document.createElement('div')
    naming.className = 'editor-naming'
    const nameLabel = document.createElement('label')
    nameLabel.className = 'editor-name-label'
    nameLabel.textContent = 'Name'
    nameLabel.setAttribute('for', 'editor-name-input')
    const nameInput = document.createElement('input')
    nameInput.id = 'editor-name-input'
    nameInput.className = 'editor-name-input'
    nameInput.dataset.editorName = ''
    nameInput.type = 'text'
    nameInput.maxLength = 60
    nameInput.value = state.draft.file.meta.name ?? ''
    nameInput.setAttribute('aria-label', 'Maze name')
    nameInput.addEventListener('change', () => {
      const renamed = flow.rename(nameInput.value)
      refusalMessage = renamed.ok ? null : renamed.reason
      refresh()
    })
    naming.appendChild(nameLabel)
    naming.appendChild(nameInput)

    // The part controls: add per kind, remove for the selection.
    const actions = document.createElement('div')
    actions.className = 'editor-actions'
    actions.setAttribute('role', 'group')
    actions.setAttribute('aria-label', 'Part controls')
    for (const control of ADD_CONTROLS) {
      const add = document.createElement('button')
      add.type = 'button'
      add.className = 'editor-action'
      add.dataset.editorAction = `add-${control.kind}`
      add.setAttribute('aria-label', `Add ${control.label.toLowerCase()}`)
      add.innerHTML = `${partIconSvg(control.kind)}<span class="editor-action-label">${control.label}</span>`
      add.addEventListener('click', () => {
        const added = flow.addPart(control.kind)
        refusalMessage = added.ok ? null : added.reason
        refresh()
      })
      actions.appendChild(add)
    }
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'editor-action'
    remove.dataset.editorAction = 'remove'
    remove.textContent = 'Remove selected'
    remove.disabled = state.selected === null
    remove.addEventListener('click', () => {
      if (state.selected === null) {
        return
      }
      const removed = flow.removePart(state.selected)
      refusalMessage = removed.ok ? null : removed.reason
      refresh()
    })
    actions.appendChild(remove)

    // Save (stories 22–26): the gate takes it from here.
    const save = document.createElement('button')
    save.type = 'button'
    save.className = 'editor-save'
    save.dataset.editorAction = 'save'
    save.textContent = 'Save'
    save.addEventListener('click', () => {
      refusalMessage = null
      dismissedDialog = null
      flow.save()
    })

    // The drag flag (story 48): said where the drags are, not hidden
    // in a report — part moves are pointer-only today.
    const flag = document.createElement('p')
    flag.className = 'editor-flag'
    flag.dataset.editorDragFlag = ''
    flag.textContent = 'Parts move by dragging on the board. Dragging has no keyboard control yet — add, remove and naming work without it.'

    // The footer reads top-to-bottom like the pane: the locked rules,
    // then Back and Save together on one row.
    const footerRow = document.createElement('div')
    footerRow.className = 'editor-footer-actions'
    footerRow.appendChild(back)
    footerRow.appendChild(save)
    footer.replaceChildren(rules, footerRow)
    panel.replaceChildren(naming, actions, flag)
    renderBoard(state)
    setTierAccent(state.draft.file.meta.tier)
    appendRefusal()
    renderSaveDialog()
  }

  const refresh = (): void => {
    const state = flow.state
    if (state.phase === 'picking') {
      renderPicker(state)
    } else if (state.phase === 'editing') {
      renderEditing(state)
    } else {
      panel.replaceChildren()
      footer.replaceChildren()
      frame.replaceChildren()
      setTierAccent(null)
      if (dialog.open) {
        closeDialog(dialog)
      }
    }
  }
  refresh()
  return { refresh }
}
