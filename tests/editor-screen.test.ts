// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { playedMazes } from '../src/content/played-mazes'
import type { SolveAttempt } from '../src/content/solver'
import { verifyMazeBounded, type VerificationOutcome } from '../src/content/verify'
import { RingMazeApp } from '../src/session/app'
import { InMemoryProgressAdapter, ProgressStore } from '../src/session/progress'
import { mountEditor } from '../src/presentation/editor-screen'
import type { VerifyRequest } from '../src/session/verify-runner'
import { ScriptedExecutor } from './helpers/scripted-verify-executor'

/**
 * The editor screen (spec #41 stories 7–24, 48; ticket #50): the
 * presentation of the editor flow and the T5 save gate. The flows
 * decide; this suite pins that the screen renders their states — the
 * picker's templates, the rules read-only, the naming field with the
 * store's default, and every save-dialog state the gate can land in
 * ("Verifying…" with cancel, the once-only "Try again", the no-route
 * refusal with the stuck hint, "too complex for this device") — and
 * that its buttons drive the flows (never deciding themselves). The
 * verification states come from the real SaveGate over a scripted
 * executor and an in-memory store, the session seam's own doubles, at
 * the presentation seam — the same idiom the import dialog's suite
 * uses. The drag itself is pinned by the surface suite (session) and
 * the device-seam e2e; jsdom has no layout to point at.
 */

const mazes = playedMazes()

/** The failed-candidate diagnostic a no-route trace carries. */
const failedAttempt = (stage: string): SolveAttempt =>
  ({ plan: {}, postRotation: 0, rotation: null, failure: stage }) as unknown as SolveAttempt

/** The verified outcome for the request's Maze, from the real verifier. */
const verifiedMemo = new Map<string, VerificationOutcome>()
const verifiedOutcome = (request: VerifyRequest): VerificationOutcome => {
  const cached = verifiedMemo.get(request.key)
  if (cached !== undefined) return cached
  const outcome = verifyMazeBounded(request.maze, request.key, request.tier)
  verifiedMemo.set(request.key, outcome)
  return outcome
}

/** The mounted screen over a real app whose gate sits on the scripted
 * executor, with the editor already open on Warm-Up 1. The root is the
 * real #editor section, as index.html provides it. */
const editorFixture = (): {
  app: RingMazeApp
  executor: ScriptedExecutor
  screen: { refresh(): void }
  root: HTMLElement
  customId: string
} => {
  const adapter = new InMemoryProgressAdapter()
  const progress = new ProgressStore(adapter)
  const executor = new ScriptedExecutor()
  const app = new RingMazeApp(mazes, progress, { verifyExecutor: executor })
  const root = document.createElement('section')
  root.id = 'editor'
  document.body.appendChild(root)
  const screen = mountEditor(root, app)
  app.newCustomMaze()
  screen.refresh()
  app.editor.pick('warm-up:1')
  screen.refresh()
  if (app.editor.state.phase !== 'editing') throw new Error('pick did not open the editor')
  return { app, executor, screen, root, customId: app.editor.state.customId! }
}

describe('the editor screen renders the flow', () => {
  it('the picker lists a button per template, named and kinded', () => {
    const adapter = new InMemoryProgressAdapter()
    const app = new RingMazeApp(mazes, new ProgressStore(adapter))
    const root = document.createElement('section')
    root.id = 'editor'
    document.body.appendChild(root)
    const screen = mountEditor(root, app)
    app.newCustomMaze()
    screen.refresh()
    const templates = root.querySelectorAll('.editor-template')
    expect(templates).toHaveLength(mazes.length)
    expect(templates[0]?.getAttribute('data-template-id')).toBe('warm-up:1')
    expect(root.querySelector('.editor-template-kind')?.textContent).toBe('Played')
  })

  it('the editing board shows the rules read-only and the store’s default name', () => {
    const { root } = editorFixture()
    expect(root.querySelector('#editor [data-editor-rule="timer"]')?.textContent).toBe('Timer: off')
    expect(root.querySelector('#editor [data-editor-rule="gravity"]')?.textContent).toBe('Black Hole pull: off')
    const name = root.querySelector('#editor [data-editor-name]') as HTMLInputElement
    expect(name.value).toBe('Custom 1')
    // The rules carry no input — locked is rendered, not offered.
    expect(root.querySelectorAll('#editor [data-editor-rules] input')).toHaveLength(0)
    // Remove is disabled with no selection (nothing grabbed yet).
    const remove = root.querySelector('#editor [data-editor-action="remove"]') as HTMLButtonElement
    expect(remove.disabled).toBe(true)
  })

  it('the drag flag is said where the drags are (story 48)', () => {
    const { root } = editorFixture()
    expect(root.querySelector('#editor [data-editor-drag-flag]')?.textContent).toMatch(/no keyboard control yet/)
  })

  it('the editing pane orders the board, then the rules, then Back and Save — no read-only title', () => {
    const { root } = editorFixture()
    // The editable name field is the Maze's one name — no title above.
    expect(root.querySelector('#editor [data-editor-title]')).toBeNull()
    const board = root.querySelector('#editor .editor-board-frame')
    const rules = root.querySelector('#editor [data-editor-rules]')
    const row = root.querySelector('#editor .editor-footer-actions')
    expect(board).not.toBeNull()
    expect(rules).not.toBeNull()
    expect(row).not.toBeNull()
    // Back and Save sit together in the footer's row.
    expect(row!.querySelector('[data-editor-action="back"]')).not.toBeNull()
    expect(row!.querySelector('[data-editor-action="save"]')).not.toBeNull()
    // DOM order: board → rules (in the footer, below the board) → the
    // Back/Save row. (X.compareDocumentPosition(Y) wears PRECEDING
    // when Y precedes X.)
    const precedes = (a: Node, b: Node): boolean =>
      (b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_PRECEDING) !== 0
    expect(precedes(board!, rules!)).toBe(true)
    expect(precedes(rules!, row!)).toBe(true)
  })

  it('the part controls wear the part’s miniature beside its word — “Add” only in the name', () => {
    const { root } = editorFixture()
    const cases: readonly [string, string][] = [
      ['add-gate', 'Gate'],
      ['add-blocker', 'Blocker'],
      ['add-trap', 'Trap'],
      ['add-jump', 'Ramp'],
    ]
    for (const [action, label] of cases) {
      const button = root.querySelector(`#editor [data-editor-action="${action}"]`) as HTMLElement
      expect(button, action).not.toBeNull()
      // The miniature rides beside the word; "Add" stays out of the
      // visible text and lives in the accessible name.
      expect(button.querySelector('svg.editor-action-icon'), action).not.toBeNull()
      expect(button.textContent, action).toBe(label)
      expect(button.getAttribute('aria-label'), action).toBe(`Add ${label.toLowerCase()}`)
    }
  })
})

describe('the save dialog renders the gate’s states', () => {
  it('verifying: “Verifying…” with a Cancel that abandons the run', async () => {
    const { app, executor, screen, root } = editorFixture()
    app.editor.save()
    screen.refresh()
    const dialog = root.querySelector('#editor [data-editor-save]') as HTMLDialogElement
    expect(dialog.open).toBe(true)
    expect(root.querySelector('#editor [data-editor-save-state="verifying"]')).not.toBeNull()
    const cancel = root.querySelector('#editor [data-editor-save-action="cancel"]') as HTMLButtonElement
    cancel.click()
    expect(app.saveGate.state.phase).toBe('cancelled')
    await executor.settle(verifiedOutcome(executor.requests[0]!))
    screen.refresh()
    expect(app.editor.state.phase).toBe('editing')
  })

  it('awaiting-retry: the once-only Try again drives the second rung', async () => {
    const { app, executor, screen, root } = editorFixture()
    app.editor.save()
    screen.refresh()
    await executor.settle({ end: 'budget-exceeded' })
    screen.refresh()
    expect(root.querySelector('#editor [data-editor-save-state="awaiting-retry"]')).not.toBeNull()
    const retry = root.querySelector('#editor [data-editor-save-action="retry"]') as HTMLButtonElement
    retry.click()
    expect(app.saveGate.state).toMatchObject({ phase: 'verifying', rung: 2 })
    expect(executor.requests[1]!.budgetMs).toBe(120_000)
    screen.refresh()
    expect(root.querySelector('#editor [data-editor-save-state="verifying"]')).not.toBeNull()
  })

  it('refused: the no-route verdict renders with the stuck hint, and Keep editing closes it', async () => {
    const { app, executor, screen, root } = editorFixture()
    app.editor.save()
    screen.refresh()
    executor.emit(failedAttempt('drop'))
    await executor.settle({ end: 'no-route' })
    screen.refresh()
    expect(root.querySelector('#editor [data-editor-save-state="refused"]')).not.toBeNull()
    const hint = root.querySelector('#editor [data-editor-stuck-hint]')
    expect(hint?.textContent).toBe('no turn of the Outer Ring drops the Ball into the Inner Ring')
    const keep = root.querySelector('#editor [data-editor-save-action="keep-editing"]') as HTMLButtonElement
    keep.click()
    screen.refresh()
    const dialog = root.querySelector('#editor [data-editor-save]') as HTMLDialogElement
    expect(dialog.open).toBe(false)
    // The refusal kept the draft: still editing, still the same maze.
    expect(app.editor.state.phase).toBe('editing')
  })

  it('too-complex: both rungs spent renders the final answer', async () => {
    const { app, executor, screen, root } = editorFixture()
    app.editor.save()
    screen.refresh()
    await executor.settle({ end: 'budget-exceeded' })
    screen.refresh()
    const retry = root.querySelector('#editor [data-editor-save-action="retry"]') as HTMLButtonElement
    retry.click()
    await executor.settle({ end: 'budget-exceeded' })
    screen.refresh()
    expect(root.querySelector('#editor [data-editor-save-state="too-complex"]')).not.toBeNull()
    expect(root.querySelector('#editor [data-editor-save-action="retry"]')).toBeNull()
  })

  it('a verified save renders nothing: the flow closed the editor', async () => {
    const { app, executor, screen, root } = editorFixture()
    app.editor.save()
    screen.refresh()
    await executor.settle(verifiedOutcome(executor.requests[0]!))
    screen.refresh()
    expect(app.editor.state.phase).toBe('closed')
    const dialog = root.querySelector('#editor [data-editor-save]') as HTMLDialogElement
    expect(dialog.open).toBe(false)
    expect(root.querySelector('#editor .editor-board')).toBeNull()
  })

  it('a refusal speaks the pane’s voice: the file’s line numbers stay in the file', () => {
    const { app, screen, root } = editorFixture()
    // The raw reason, straight from the model, quotes the file: a
    // leading "Line N:" and the duplicate's "(line N)" — the loader
    // speaking for a file the author never sees.
    const probe = app.editor.addPart('gate')
    screen.refresh()
    expect(probe.ok).toBe(true)
    const duplicate = app.editor.addPart('gate')
    if (duplicate.ok) throw new Error('the second add should have been refused')
    expect(duplicate.reason).toMatch(/^Line \d+:/)
    expect(duplicate.reason).toMatch(/\(line \d+\)/)
    // The pane's own button and its inline line drop both: the same
    // refusal, minus the file's line numbers.
    ;(root.querySelector('#editor [data-editor-action="add-gate"]') as HTMLButtonElement).click()
    screen.refresh()
    const line = root.querySelector('#editor [data-editor-error]')
    expect(line).not.toBeNull()
    expect(line!.textContent).not.toMatch(/\bline \d+/i)
    expect(line!.textContent).not.toMatch(/^Line /)
    expect(line!.textContent).toContain('the wall already has one')
  })
})
