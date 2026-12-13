// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mazeFileFor, playedMazes } from '../src/content/played-mazes'
import { loadMazeFile, serializeMazeFile } from '../src/content/maze-file'
import { cloneCustomText } from '../src/session/custom-mazes'
import type { VerificationOutcome, VerifiedMaze } from '../src/content/verify'
import { RingMazeApp } from '../src/session/app'
import { InMemoryProgressAdapter, ProgressStore } from '../src/session/progress'
import type { VerifyExecutor, VerifyHandle, VerifyRequest } from '../src/session/verify-runner'
import { mountGallery } from '../src/presentation/gallery-screen'
import type { CopyOutcome } from '../src/presentation/clipboard'

/**
 * The gallery screen's Share and Import wiring (spec #41 stories 37,
 * 38; ADR 0022 "Sharing"; ticket #48): the card's Share routes through
 * the app's shareCustomText and writes the clipboard — the injected
 * port here, the real one at composition — and says what happened; the
 * Custom section's Import entry opens the import dialog mounted by the
 * same screen, whose states the dialog suite
 * (tests/import-dialog.test.ts) pins against the real flow.
 *
 * The verify affordance (ticket #55) is wired at the same seam: an
 * Unverified card (GLOSSARY — its store entry has no Route yet) is
 * marked as such and offers Verify, whose click starts the app's
 * verifyStored for that Custom and opens the mounted dialog, which
 * renders the ladder from there.
 */

const mazes = playedMazes()

const flushTasks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** A fake clipboard: records what Share wrote, answers as asked. */
const fakeClipboard = (answer: CopyOutcome = 'copied'): { readonly written: string[]; readonly copyText: (text: string) => Promise<CopyOutcome> } => {
  const written: string[] = []
  return {
    written,
    copyText: async (text) => {
      written.push(text)
      return answer
    },
  }
}

/** A scripted executor: records requests, hands the test the settle control
 * (the dialog suite's double — here so no screen test waits a real solve). */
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

  /** The oldest unsettled run's end. */
  settle(outcome: VerificationOutcome): Promise<void> {
    const settle = this.#settlers.shift()
    if (settle === undefined) throw new Error('no unsettled run')
    return flushTasks().then(() => settle.resolve(outcome))
  }
}

/** A verified verdict for the seeded Custom's Maze, built from the
 * played set's checked-in Route and Pars — no real solve in any test. */
const verifiedOutcome = (first: (typeof mazes)[number]): { readonly end: 'verified'; readonly verified: VerifiedMaze } => ({
  end: 'verified',
  verified: {
    key: 'abcd1234',
    tier: first.curated.tier,
    contentVersion: first.curated.contentVersion,
    maze: first.maze,
    route: first.route,
    pars: first.curated.pars,
    timer: first.curated.timerMs !== null,
    validations: 0,
  },
})

/** The gallery over a real app whose store holds one Custom Maze —
 * verified (the seeded Spiral of the Share/Import tests) or, at
 * `{ verified: false }`, still Unverified: imported, no Route yet. */
const setup = (
  clipboard: { readonly written: string[]; readonly copyText: (text: string) => Promise<CopyOutcome> } = fakeClipboard(),
  options: { readonly verified?: boolean; readonly executor?: ScriptedExecutor } = {},
) => {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const adapter = new InMemoryProgressAdapter()
  const progress = new ProgressStore(adapter)
  const template = serializeMazeFile(mazeFileFor(mazes[0]!.curated))
  const fileText = cloneCustomText(template, 'abcd1234', 'Spiral')
  if (options.verified === false) {
    // An imported Custom that has not verified yet (GLOSSARY: Unverified).
    progress.importCustomMaze(fileText)
  } else {
    progress.saveCustomMaze('abcd1234', {
      fileText,
      route: mazes[0]!.route,
      pars: mazes[0]!.curated.pars,
    })
  }
  const app = new RingMazeApp(mazes, progress, options.executor ? { verifyExecutor: options.executor } : {})
  const gallery = mountGallery(root, app, {
    settings: { open(): void {}, close(): void {} },
    copyText: clipboard.copyText,
  })
  return { root, app, gallery, clipboard, fileText, progress, executor: options.executor }
}

describe('the gallery screen\u2019s share and import (ticket #48)', () => {
  it('Share copies the Custom Maze\u2019s raw file text to the clipboard, and says so', async () => {
    const { root, clipboard, fileText } = setup()
    const share = root.querySelector('[data-custom-action="share"]') as HTMLButtonElement
    expect(share).not.toBeNull()
    share.click()
    await flushTasks()

    // Exactly what the app's shareCustomText hands over: the stored
    // Maze file text, `custom` line and name included.
    expect(clipboard.written).toEqual([fileText])
    expect(clipboard.written[0]).toContain('custom abcd1234')
    const status = root.querySelector('[data-share-status]')!.textContent ?? ''
    expect(status).toMatch(/Copied/)
    expect(status).toContain('Spiral')
  })

  it('a refused copy is announced, not silent', async () => {
    const { root } = setup(fakeClipboard('failed'))
    ;(root.querySelector('[data-custom-action="share"]') as HTMLButtonElement).click()
    await flushTasks()

    const status = root.querySelector('[data-share-status]')!.textContent ?? ''
    expect(status).toMatch(/failed|could not/i)
    expect(status).toContain('Spiral')
  })

  it('the Custom section\u2019s Import entry opens the import dialog', () => {
    const { root } = setup()
    const entry = root.querySelector('[data-custom-import-open]') as HTMLButtonElement
    expect(entry).not.toBeNull()
    expect(entry.textContent).toBe('Import Custom Maze')
    const dialog = root.querySelector('[data-custom-import]') as HTMLDialogElement
    expect(dialog.open).toBe(false)

    entry.click()
    expect((root.querySelector('[data-custom-import]') as HTMLDialogElement).open).toBe(true)
    expect(root.querySelector('[data-custom-import-paste]')).not.toBeNull()
  })

  it('the mounted dialog drives the app\u2019s own import flow', () => {
    const { root } = setup()
    ;(root.querySelector('[data-custom-import-open]') as HTMLButtonElement).click()
    const paste = root.querySelector('[data-custom-import-paste]') as HTMLTextAreaElement
    paste.value = 'this is not a maze file at all'
    ;(root.querySelector('[data-custom-import-action="import"]') as HTMLButtonElement).click()

    // A real parse verdict from the app's flow, rendered by the dialog.
    const status = root.querySelector('[data-custom-import-status]')!.textContent ?? ''
    expect(status).toMatch(/Line 1/)
    // And the flow's verdict is the app's: nothing stored.
    expect(root.querySelectorAll('.custom-card')).toHaveLength(1)
  })

  it('a verified import lands as a card in the Custom section (the composition\u2019s wiring)', async () => {
    const { root, app, gallery } = setup()
    // The composition's announcement wiring (game.ts's sync): flow
    // changes the app announces end as a gallery re-render.
    app.onChange = () => gallery.refresh()

    ;(root.querySelector('[data-custom-import-open]') as HTMLButtonElement).click()
    const paste = root.querySelector('[data-custom-import-paste]') as HTMLTextAreaElement
    const file = loadMazeFile(serializeMazeFile(mazeFileFor(mazes[0]!.curated)))
    paste.value = serializeMazeFile({ ...file, meta: { ...file.meta, customId: 'efgh5678', name: 'Arrival' } })
    ;(root.querySelector('[data-custom-import-action="import"]') as HTMLButtonElement).click()
    // The inline executor's real verification settles on a later tick.
    await flushTasks()

    // The verdict in the dialog…
    const status = root.querySelector('[data-custom-import-status]')!.textContent ?? ''
    expect(status).toContain('Arrival')
    expect(status).toMatch(/ready to play/)
    // …and the new card in the section, next to the seeded Spiral.
    const names = [...root.querySelectorAll('.custom-card .maze-name')].map((el) => el.textContent)
    expect(names).toEqual(['Spiral', 'Arrival'])
  })
})

describe("the gallery screen's verify affordance (ticket #55)", () => {
  it('marks an Unverified card and offers Verify ahead of Play; a verified card carries neither', () => {
    const { root } = setup(fakeClipboard(), { verified: false })
    const card = root.querySelector('.custom-card')!
    // The honest label (GLOSSARY: Unverified) says why Play refuses.
    expect(card.querySelector('[data-unverified]')?.textContent).toBe('Unverified')
    const kinds = [...card.querySelectorAll('[data-custom-action]')].map((el) => (el as HTMLElement).dataset.customAction)
    expect(kinds).toEqual(['verify', 'play', 'edit', 'share', 'delete'])
    const verify = card.querySelector('[data-custom-action="verify"]') as HTMLButtonElement
    expect(verify.textContent).toBe('Verify')
    expect(verify.getAttribute('aria-label')).toBe('Verify Spiral')

    // A verified Custom has no gate: no marker, no Verify.
    const verifiedRoot = setup().root
    const verifiedCard = verifiedRoot.querySelector('.custom-card')!
    expect(verifiedCard.querySelector('[data-unverified]')).toBeNull()
    expect(verifiedCard.querySelector('[data-custom-action="verify"]')).toBeNull()
  })

  it('Verify on the card starts the stored Maze\u2019s first-open verification in the mounted dialog', () => {
    const { root, app, executor } = setup(fakeClipboard(), { verified: false, executor: new ScriptedExecutor() })
    ;(root.querySelector('[data-custom-action="verify"]') as HTMLButtonElement).click()

    // The app's own flow, at the ladder's first rung, for this Custom.
    expect(app.importFlow.state).toMatchObject({ phase: 'verifying', rung: 1 })
    expect(executor?.requests[0]).toMatchObject({ key: 'abcd1234' })
    // The dialog the screen mounts renders the run, naming the Maze.
    const dialog = root.querySelector('[data-custom-import]') as HTMLDialogElement
    expect(dialog.open).toBe(true)
    const status = root.querySelector('[data-custom-import-status]')!.textContent ?? ''
    expect(status).toMatch(/Verifying/)
    expect(status).toContain('Spiral')
  })

  it('cancelling a card-initiated verify leaves the card stored Unverified, still offering Verify', async () => {
    const { root, app, progress } = setup(fakeClipboard(), { verified: false, executor: new ScriptedExecutor() })
    ;(root.querySelector('[data-custom-action="verify"]') as HTMLButtonElement).click()
    ;(root.querySelector('[data-custom-import-action="cancel"]') as HTMLButtonElement).click()
    await flushTasks()

    // The verdict says what was kept: stored, named, unverified, whole.
    const status = root.querySelector('[data-custom-import-status]')!.textContent ?? ''
    expect(status).toMatch(/cancelled/i)
    expect(status).toContain('Spiral')
    expect(status).toMatch(/unverified/)
    expect(app.importFlow.state).toMatchObject({ phase: 'cancelled' })
    expect(progress.customMaze('abcd1234')?.route).toBeNull()
    // The card is unchanged: still marked, still offering Verify.
    const card = root.querySelector('.custom-card')!
    expect(card.querySelector('[data-unverified]')).not.toBeNull()
    expect(card.querySelector('[data-custom-action="verify"]')).not.toBeNull()

    // Close hands the gallery back with nothing verified.
    ;(root.querySelector('[data-custom-import-action="close"]') as HTMLButtonElement).click()
    expect((root.querySelector('[data-custom-import]') as HTMLDialogElement).open).toBe(false)
  })

  it('a verified verdict re-renders the card: marker and Verify gone, Play ready', async () => {
    const { root, app, gallery, executor } = setup(fakeClipboard(), { verified: false, executor: new ScriptedExecutor() })
    // The composition's announcement wiring: flow verdicts the app
    // announces end as a gallery re-render.
    app.onChange = () => gallery.refresh()
    ;(root.querySelector('[data-custom-action="verify"]') as HTMLButtonElement).click()
    await executor?.settle(verifiedOutcome(mazes[0]!))
    await flushTasks()

    const status = root.querySelector('[data-custom-import-status]')!.textContent ?? ''
    expect(status).toMatch(/ready to play/)
    const card = root.querySelector('.custom-card')!
    expect(card.querySelector('[data-unverified]')).toBeNull()
    expect(card.querySelector('[data-custom-action="verify"]')).toBeNull()
    expect(card.querySelector('[data-custom-action="play"]')).not.toBeNull()
    // The gate really opened: the store holds the Route now.
    expect(app.openCustomMaze('abcd1234')).toBe(true)
  })
})
