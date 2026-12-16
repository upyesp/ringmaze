// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { loadMazeFile, loadTierMazeFile, serializeMazeFile } from '../src/content/maze-file'
import { MAZE_TEXTS } from '../src/content/maze-texts'
import type { SolveAttempt } from '../src/content/solver'
import type { Tier } from '../src/content/tiers'
import { verifyMazeBounded, type VerificationOutcome, type VerifiedMaze } from '../src/content/verify'
import { ImportFlow } from '../src/session/import-flow'
import { InMemoryProgressAdapter, ProgressStore } from '../src/session/progress'
import { mountImportDialog } from '../src/presentation/import-dialog'
import type { VerifyExecutor, VerifyHandle, VerifyRequest } from '../src/session/verify-runner'

/**
 * The gallery's import dialog (spec #41 stories 38–43, 47–48; ADR 0022
 * "Sharing"; ticket #48): the presentation of the T5 import flow. The
 * flow decides; this suite pins that the dialog renders every state it
 * can land in — parse error, played-file refusal, the Replace /
 * Keep-both decision, "Verifying…" with cancel, the once-only "Try
 * again", the too-complex end, the no-route refusal with the stuck
 * hint — and that its buttons drive the flow (never deciding
 * themselves). The verification states come from the real ImportFlow
 * over a scripted executor and an in-memory store: the session seam's
 * own doubles, at the presentation seam.
 *
 * jsdom does not implement <dialog>'s showModal/close, so the module
 * feature-detects them (every real browser has them; jsdom falls back
 * to the open flag) — the tests drive the same code paths.
 */

/** Let the runner's already-settled promise chains run their microtasks. */
const flushTasks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** A scripted executor: records requests, hands the test the settle and progress controls. */
class ScriptedExecutor implements VerifyExecutor {
  readonly requests: VerifyRequest[] = []
  #settlers: { resolve(value: VerificationOutcome): void }[] = []

  run(request: VerifyRequest): VerifyHandle {
    this.requests.push(request)
    const outcome = new Promise<VerificationOutcome>((resolve) => {
      this.#settlers.push({ resolve })
    })
    return {
      outcome,
      abandon: (): void => undefined,
    }
  }

  /** A validated candidate observed by the run (the solver's trace idiom). */
  emit(attempt: SolveAttempt): void {
    this.requests.at(-1)?.onProgress?.(attempt)
  }

  /** The oldest unsettled run's end. */
  settle(outcome: VerificationOutcome): Promise<void> {
    const settle = this.#settlers.shift()
    if (settle === undefined) throw new Error('no unsettled run')
    return flushTasks().then(() => settle.resolve(outcome))
  }
}

/** The verified outcome for a Maze, produced by the unbounded verifier — memoized: real verifications cost ~1s each. */
const verifiedCache = new Map<string, { readonly end: 'verified'; readonly verified: VerifiedMaze }>()
const verifiedOutcome = (text: string, key: string, tier: Tier): { readonly end: 'verified'; readonly verified: VerifiedMaze } => {
  const cached = verifiedCache.get(text)
  if (cached !== undefined) return cached
  const outcome = verifyMazeBounded(loadMazeFile(text).maze, key, tier)
  if (outcome.end !== 'verified') throw new Error(`fixture file did not verify: ${outcome.end}`)
  verifiedCache.set(text, outcome)
  return outcome
}

/** A played Maze's file text, straight from the checked-in set. */
const playedText = (tier: Tier, number: number): string => {
  const text = MAZE_TEXTS[`./mazes/${tier}/${String(number).padStart(2, '0')}.maze`]
  expect(text, `${tier} ${number} ships as a file`).toBeDefined()
  return text!
}

/** A Custom Maze file as a friend would have shared it. */
const sharedText = (id: string, name: string): string => {
  const file = loadTierMazeFile(playedText('warm-up', 1))
  return serializeMazeFile({ ...file, meta: { ...file.meta, customId: id, name } })
}

/** The failed-candidate diagnostics a trace emits (the shape is the solver's). */
const failedAttempt = (stage: string): SolveAttempt =>
  ({
    plan: {},
    postRotation: 0,
    rotation: null,
    failure: stage,
  }) as unknown as SolveAttempt

/** The dialog's DOM handles, addressed the way the e2e suite addresses them. */
const dialogOf = (root: HTMLElement): HTMLDialogElement => root.querySelector('[data-custom-import]')!
const statusOf = (root: HTMLElement): string =>
  root.querySelector('[data-custom-import-status]')?.textContent ?? ''
const pasteOf = (root: HTMLElement): HTMLTextAreaElement => root.querySelector('[data-custom-import-paste]')!
const buttonOf = (root: HTMLElement, action: string): HTMLButtonElement =>
  root.querySelector(`[data-custom-import-action="${action}"]`)!
const pasteInto = (root: HTMLElement, text: string): void => {
  pasteOf(root).value = text
  buttonOf(root, 'import').click()
}

/** The mounted dialog over a real ImportFlow (scripted executor, in-memory store). */
const setup = () => {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const progress = new ProgressStore(new InMemoryProgressAdapter())
  const executor = new ScriptedExecutor()
  const app = {
    importFlow: new ImportFlow(progress, executor),
    deleteCustomMaze: (customId: string): void => progress.deleteCustomMaze(customId),
  }
  const screen = mountImportDialog(root, app)
  return { root, progress, executor, app, screen }
}

describe('the import dialog (ticket #48)', () => {
  it('opens as a real dialog: paste field focused, Import and Close offered, no verdict yet', () => {
    const { root, progress, screen } = setup()
    const dialog = dialogOf(root)
    expect(dialog.open).toBe(false)

    screen.open()
    expect(dialog.open).toBe(true)
    expect(document.activeElement).toBe(pasteOf(root))
    expect(buttonOf(root, 'import').textContent).toBe('Import')
    expect(buttonOf(root, 'close').textContent).toBe('Close')
    expect(statusOf(root)).toBe('')
    expect(progress.customIds()).toEqual([])
  })

  it('a garbage paste fails as a parse error, shown readably; the store is untouched (story 42)', () => {
    const { root, progress, screen } = setup()
    screen.open()
    pasteInto(root, 'this is not a maze file at all\njust hostile paste')

    expect(statusOf(root)).toMatch(/not a Maze file/)
    expect(statusOf(root)).toMatch(/Line \d+/)
    expect(pasteOf(root).value).toContain('hostile paste')
    expect(progress.customIds()).toEqual([])
  })

  it('a played Maze file parses but is refused: only Custom Mazes import', () => {
    const { root, screen } = setup()
    screen.open()
    pasteInto(root, playedText('warm-up', 1))

    expect(statusOf(root)).toMatch(/not player-authored|not a Custom Maze/i)
    expect(buttonOf(root, 'import')).toBeTruthy()
  })

  it('a duplicate id asks Replace or Keep both; Keep both clones to a fresh identity (story 43)', async () => {
    const { root, progress, executor, screen } = setup()
    progress.saveCustomMaze('abcd1234', {
      fileText: sharedText('abcd1234', 'Mine'),
      route: { steps: [{ ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3, role: 'align' }], rotation: 0.3 },
      pars: { rotationPar: 4.6, solveTimeParMs: 4900 },
    })
    screen.open()
    pasteInto(root, sharedText('abcd1234', 'Theirs'))

    // The decision names the collision; both choices are on offer.
    expect(statusOf(root)).toContain('Mine')
    expect(buttonOf(root, 'replace')).toBeTruthy()
    expect(buttonOf(root, 'keep-both')).toBeTruthy()
    expect(progress.customIds()).toEqual(['abcd1234'])

    buttonOf(root, 'keep-both').click()
    expect(statusOf(root)).toContain('Verifying')
    expect(statusOf(root)).toContain('Theirs')
    const freshId = progress.customIds().find((id) => id !== 'abcd1234')
    expect(freshId).toBeDefined()
    await executor.settle(verifiedOutcome(sharedText('abcd1234', 'Theirs'), 'abcd1234', 'warm-up'))

    expect(statusOf(root)).toContain('verified')
    expect(progress.customIds()).toHaveLength(2)
    expect(progress.customMaze(freshId!)!.route).not.toBeNull()
  })

  it('Replace re-stores the arrival over the stored identity — one Maze after the verdict', async () => {
    const { root, progress, executor, screen } = setup()
    progress.saveCustomMaze('abcd1234', {
      fileText: sharedText('abcd1234', 'Mine'),
      route: { steps: [{ ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3, role: 'align' }], rotation: 0.3 },
      pars: { rotationPar: 4.6, solveTimeParMs: 4900 },
    })
    screen.open()
    pasteInto(root, sharedText('abcd1234', 'Theirs'))
    buttonOf(root, 'replace').click()
    await executor.settle(verifiedOutcome(sharedText('abcd1234', 'Theirs'), 'abcd1234', 'warm-up'))

    expect(progress.customIds()).toEqual(['abcd1234'])
    expect(loadMazeFile(progress.customMaze('abcd1234')!.fileText).meta.name).toBe('Theirs')
    expect(progress.customMaze('abcd1234')!.route).not.toBeNull()
    expect(statusOf(root)).toContain('Theirs')
  })

  it('"Verifying…" is cancelable, and the received Maze stays stored unverified (story 23)', () => {
    const { root, progress, screen } = setup()
    screen.open()
    pasteInto(root, sharedText('abcd1234', 'From A Friend'))

    expect(statusOf(root)).toContain('Verifying')
    expect(statusOf(root)).toContain('From A Friend')
    buttonOf(root, 'cancel').click()

    expect(statusOf(root)).toMatch(/cancelled/)
    expect(statusOf(root)).toContain('From A Friend')
    expect(statusOf(root)).toMatch(/unverified/)
    expect(progress.customIds()).toEqual(['abcd1234'])
    expect(progress.customMaze('abcd1234')!.route).toBeNull()
  })

  it('the first budget failure offers the once-only "Try again" at the retry budget (story 40)', async () => {
    const { root, executor, screen } = setup()
    screen.open()
    pasteInto(root, sharedText('abcd1234', 'From A Friend'))
    await executor.settle({ end: 'budget-exceeded' })

    expect(statusOf(root)).toMatch(/longer|try again/i)
    expect(buttonOf(root, 'retry')).toBeTruthy()
    buttonOf(root, 'retry').click()

    expect(statusOf(root)).toContain('Verifying')
    expect(executor.requests).toHaveLength(2)
    expect(executor.requests[1]!.budgetMs).toBe(120_000)
  })

  it('a second budget failure is the honest end — "too complex for this device" — and Delete removes the kept Maze (story 41)', async () => {
    const { root, progress, executor, screen } = setup()
    screen.open()
    pasteInto(root, sharedText('abcd1234', 'A Slow Maze'))
    await executor.settle({ end: 'budget-exceeded' })
    buttonOf(root, 'retry').click()
    await executor.settle({ end: 'budget-exceeded' })

    expect(statusOf(root)).toMatch(/too complex for this device/i)
    expect(progress.customIds()).toEqual(['abcd1234'])
    expect(progress.customMaze('abcd1234')!.route).toBeNull()

    buttonOf(root, 'delete').click()
    expect(progress.customIds()).toEqual([])
    expect(dialogOf(root).open).toBe(false)
  })

  it('a no-route verdict refuses with where the Ball gets stuck; Delete removes the Maze (story 24)', async () => {
    const { root, progress, executor, screen } = setup()
    screen.open()
    pasteInto(root, sharedText('abcd1234', 'From A Friend'))
    executor.emit(failedAttempt('drop'))
    executor.emit(failedAttempt('transfer'))
    await executor.settle({ end: 'no-route' })

    expect(statusOf(root)).toMatch(/No Route/)
    expect(statusOf(root)).toMatch(/transfer/)
    expect(progress.customIds()).toEqual(['abcd1234'])

    buttonOf(root, 'delete').click()
    expect(progress.customIds()).toEqual([])
  })

  it('a verified verdict names the Maze ready to play (story 26); Close ends the attempt', async () => {
    const { root, progress, executor, screen } = setup()
    screen.open()
    const text = sharedText('abcd1234', 'From A Friend')
    pasteInto(root, text)
    await executor.settle(verifiedOutcome(text, 'abcd1234', 'warm-up'))

    expect(statusOf(root)).toContain('From A Friend')
    expect(statusOf(root)).toMatch(/ready to play/)
    expect(progress.customMaze('abcd1234')!.route).not.toBeNull()
    expect(buttonOf(root, 'delete')).toBeNull()

    buttonOf(root, 'close').click()
    expect(dialogOf(root).open).toBe(false)
  })

  it('reopening after an ended attempt offers the fresh paste form again', async () => {
    const { root, executor, screen } = setup()
    screen.open()
    const text = sharedText('abcd1234', 'From A Friend')
    pasteInto(root, text)
    await executor.settle(verifiedOutcome(text, 'abcd1234', 'warm-up'))
    buttonOf(root, 'close').click()

    screen.open()
    expect(statusOf(root)).toBe('')
    expect(buttonOf(root, 'import')).toBeTruthy()
    expect(buttonOf(root, 'close')).toBeTruthy()
  })

  it('Escape (the dialog\u2019s cancel event) cancels a run in flight, keeping the Maze stored', () => {
    const { root, progress, screen } = setup()
    screen.open()
    pasteInto(root, sharedText('abcd1234', 'From A Friend'))
    dialogOf(root).dispatchEvent(new Event('cancel'))

    expect(progress.customIds()).toEqual(['abcd1234'])
    expect(progress.customMaze('abcd1234')!.route).toBeNull()
  })

  it('opening mid-run — the Unverified card\u2019s Verify (ticket #55) — renders the run; cancelling keeps the Maze stored', () => {
    const { root, progress, screen, app } = setup()
    // A stored Unverified Custom; the card's Verify seeds the run
    // directly (verifyStored), not through a paste. The dialog opens
    // onto the ladder already in flight.
    progress.importCustomMaze(sharedText('abcd1234', 'From A Friend'))
    app.importFlow.verifyStored('abcd1234')
    screen.open()

    expect(dialogOf(root).open).toBe(true)
    expect(statusOf(root)).toMatch(/Verifying/)
    expect(statusOf(root)).toContain('From A Friend')

    // Cancelling here is the same cancel as ever: stored, unverified,
    // whole — the card's own state, unchanged.
    buttonOf(root, 'cancel').click()
    expect(statusOf(root)).toMatch(/unverified/)
    expect(progress.customMaze('abcd1234')!.route).toBeNull()
  })

  it('a MazeFileError renders with its line number, not a stack trace', () => {
    const { root, screen } = setup()
    screen.open()
    pasteInto(root, 'maze 1\nnonsense line here\n')
    expect(statusOf(root)).toMatch(/Line 2/)
    expect(statusOf(root)).toMatch(/nonsense/)
    expect(statusOf(root)).not.toMatch(/stack/i)
  })
})

describe('button identity across progress ticks (issue #57)', () => {
  it('a solver progress tick re-renders the status without rebuilding the buttons', () => {
    const { root, screen, executor } = setup()
    screen.open()
    pasteInto(root, sharedText('abcd1234', 'From A Friend'))
    expect(statusOf(root)).toContain('Verifying')
    const cancelBefore = buttonOf(root, 'cancel')

    // The run announces every solver progress tick; the phase stays
    // 'verifying', so the buttons are the same buttons.
    executor.emit(failedAttempt('drop'))
    executor.emit(failedAttempt('transfer'))

    expect(statusOf(root)).toContain('Verifying')
    expect(buttonOf(root, 'cancel')).toBe(cancelBefore)
  })

  it('a Cancel click after ticks still cancels — the click lands on the persistent node', () => {
    const { root, progress, screen, executor } = setup()
    screen.open()
    pasteInto(root, sharedText('abcd1234', 'From A Friend'))
    const cancelBefore = buttonOf(root, 'cancel')
    executor.emit(failedAttempt('drop'))
    executor.emit(failedAttempt('transfer'))

    // The node the player aimed at is still the node that receives the
    // click: the run stops, the Maze stays stored unverified.
    cancelBefore.click()

    expect(statusOf(root)).toMatch(/cancelled/)
    expect(statusOf(root)).toMatch(/unverified/)
    expect(progress.customIds()).toEqual(['abcd1234'])
    expect(progress.customMaze('abcd1234')!.route).toBeNull()
  })

  it('a changed action list still rebuilds the buttons: the retry offer arrives on fresh nodes', async () => {
    const { root, screen, executor } = setup()
    screen.open()
    pasteInto(root, sharedText('abcd1234', 'From A Friend'))
    const cancelBefore = buttonOf(root, 'cancel')

    // verifying → awaiting-retry: Try again joins Cancel, so the list
    // changed and the buttons must be rebuilt — not stale-cached.
    await executor.settle({ end: 'budget-exceeded' })

    expect(statusOf(root)).toMatch(/longer|try again/i)
    expect(buttonOf(root, 'retry')).toBeTruthy()
    expect(buttonOf(root, 'cancel')).not.toBe(cancelBefore)
  })

  it('the status stays live while the buttons persist: the second rung says so', async () => {
    const { root, screen, executor } = setup()
    screen.open()
    pasteInto(root, sharedText('abcd1234', 'From A Friend'))
    await executor.settle({ end: 'budget-exceeded' })
    buttonOf(root, 'retry').click()
    executor.emit(failedAttempt('carry'))

    expect(statusOf(root)).toContain('second attempt')
    expect(statusOf(root)).toContain('From A Friend')
    expect(statusOf(root)).toContain('Verifying')
  })
})
