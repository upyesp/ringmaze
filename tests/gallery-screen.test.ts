// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mazeFileFor, playedMazes } from '../src/content/played-mazes'
import { loadMazeFile, serializeMazeFile } from '../src/content/maze-file'
import { cloneCustomText } from '../src/session/custom-mazes'
import { RingMazeApp } from '../src/session/app'
import { InMemoryProgressAdapter, ProgressStore } from '../src/session/progress'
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

/** The gallery over a real app whose store holds one verified Custom Maze. */
const setup = (clipboard: { readonly written: string[]; readonly copyText: (text: string) => Promise<CopyOutcome> } = fakeClipboard()) => {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const adapter = new InMemoryProgressAdapter()
  const progress = new ProgressStore(adapter)
  const template = serializeMazeFile(mazeFileFor(mazes[0]!.curated))
  const fileText = cloneCustomText(template, 'abcd1234', 'Spiral')
  progress.saveCustomMaze('abcd1234', {
    fileText,
    route: mazes[0]!.route,
    pars: mazes[0]!.curated.pars,
  })
  const app = new RingMazeApp(mazes, progress)
  const gallery = mountGallery(root, app, {
    settings: { open(): void {}, close(): void {} },
    copyText: clipboard.copyText,
  })
  return { root, app, gallery, clipboard, fileText }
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
