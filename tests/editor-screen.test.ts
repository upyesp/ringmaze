// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { playedMazes } from '../src/content/played-mazes'
import type { SolveAttempt } from '../src/content/solver'
import { verifyMazeBounded, type VerificationOutcome } from '../src/content/verify'
import { RingMazeApp } from '../src/session/app'
import { InMemoryProgressAdapter, ProgressStore } from '../src/session/progress'
import { mountEditor } from '../src/presentation/editor-screen'
import type { VerifyExecutor, VerifyHandle, VerifyRequest } from '../src/session/verify-runner'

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

/** Let the runner's already-settled promise chains run their microtasks. */
const flushTasks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** A scripted executor: holds runs until the test settles them. */
class ScriptedExecutor implements VerifyExecutor {
  readonly requests: VerifyRequest[] = []
  #settlers: { resolve(value: VerificationOutcome): void }[] = []

  run(request: VerifyRequest): VerifyHandle {
    this.requests.push(request)
    const outcome = new Promise<VerificationOutcome>((resolve) => {
      this.#settlers.push({ resolve })
    })
    return { outcome, abandon: (): void => undefined }
  }

  /** A validated candidate observed by the run (the solver's trace idiom). */
  emit(attempt: SolveAttempt): void {
    this.requests.at(-1)?.onProgress?.(attempt)
  }

  settle(outcome: VerificationOutcome): Promise<void> {
    const settle = this.#settlers.shift()
    if (settle === undefined) throw new Error('no unsettled run')
    return flushTasks().then(() => settle.resolve(outcome))
  }
}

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
})
