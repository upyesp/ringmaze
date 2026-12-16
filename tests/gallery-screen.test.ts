// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { dayRegistry, mazeFileFor, playedMazes } from '../src/content/played-mazes'
import { loadTierMazeFile, serializeMazeFile } from '../src/content/maze-file'
import { cloneCustomText } from '../src/session/custom-mazes'
import type { VerifiedMaze } from '../src/content/verify'
import { RingMazeApp } from '../src/session/app'
import { InMemoryProgressAdapter, ProgressStore } from '../src/session/progress'
import { mountGallery } from '../src/presentation/gallery-screen'
import type { CopyOutcome } from '../src/presentation/clipboard'
import { ScriptedExecutor, flushTasks } from './helpers/scripted-verify-executor'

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
  options: {
    readonly verified?: boolean
    readonly executor?: ScriptedExecutor
    readonly day?: Date
    readonly settings?: { readonly open: () => void; readonly close: () => void }
    readonly supportsAnchorPositioning?: () => boolean
  } = {},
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
  const app = new RingMazeApp(mazes, progress, {
    ...(options.executor ? { verifyExecutor: options.executor } : {}),
    // `day` is the test's pinned instant: compose the real Day registry
    // with a clock frozen there (the shipped app composes the device
    // clock — game.ts; tests drive the same seam).
    ...(options.day ? { days: dayRegistry, clock: () => options.day! } : {}),
  })
  const gallery = mountGallery(root, app, {
    settings: options.settings ?? { open(): void {}, close(): void {} },
    copyText: clipboard.copyText,
    ...(options.supportsAnchorPositioning ? { supportsAnchorPositioning: options.supportsAnchorPositioning } : {}),
  })
  return { root, app, gallery, clipboard, fileText, progress, executor: options.executor }
}

/** The import dialog opens from the gallery menu (two taps): open the
 * menu, then click its Import item. */
const openImportFromMenu = (root: HTMLElement): void => {
  ;(root.querySelector('[data-gallery-menu-open]') as HTMLButtonElement).click()
  ;(root.querySelector('[data-menu-action="import"]') as HTMLButtonElement).click()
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

  it('the gallery menu\u2019s Import entry opens the import dialog', () => {
    const { root } = setup()
    const entry = root.querySelector('[data-menu-action="import"]') as HTMLButtonElement
    expect(entry).not.toBeNull()
    expect(entry.textContent).toBe('Import Custom Maze')
    const dialog = root.querySelector('[data-custom-import]') as HTMLDialogElement
    expect(dialog.open).toBe(false)

    openImportFromMenu(root)
    expect((root.querySelector('[data-custom-import]') as HTMLDialogElement).open).toBe(true)
    expect(root.querySelector('[data-custom-import-paste]')).not.toBeNull()
  })

  it('the mounted dialog drives the app\u2019s own import flow', () => {
    const { root } = setup()
    openImportFromMenu(root)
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

    openImportFromMenu(root)
    const paste = root.querySelector('[data-custom-import-paste]') as HTMLTextAreaElement
    const file = loadTierMazeFile(serializeMazeFile(mazeFileFor(mazes[0]!.curated)))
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

describe('the gallery screen\u2019s verify affordance (ticket #55)', () => {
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

describe('the gallery screen\u2019s Puzzle of the Day (ticket #79)', () => {
  /** 15 June 2026 — ordinal day 166, the ADR's example date. */
  const JUNE_15_2026 = new Date(Date.UTC(2026, 5, 15))

  it('renders the day section between the header and the first Tier section', () => {
    const { root } = setup(fakeClipboard(), { day: JUNE_15_2026 })
    const list = root.querySelector('.tier-sections')!
    const children = [...list.children] as HTMLElement[]
    expect(children[0]?.dataset.section).toBe('day')
    expect(children[1]?.querySelector('.tier-name')?.textContent).toBe('Warm-Up')
  })

  it('renders one always-unlocked button: the model-drawn Preview, the name, the fixed date, no Stars before a solve', () => {
    const { root } = setup(fakeClipboard(), { day: JUNE_15_2026 })
    const button = root.querySelector('[data-day-card]') as HTMLButtonElement
    expect(button).not.toBeNull()
    // Always unlocked (ADR 0025): never disabled, never lock-marked.
    expect(button.disabled).toBe(false)
    expect(button.className).not.toContain('locked')
    expect(button.getAttribute('aria-label')).toBe('Puzzle of the Day, 15 June')
    expect(button.dataset.day).toBe('166')
    // The Preview renders from the Maze model, as on every card
    // (GLOSSARY: Preview — never from screenshots).
    expect(button.querySelector('svg.maze-preview')).not.toBeNull()
    expect(button.querySelector('.maze-name')?.textContent).toBe('Puzzle of the Day')
    expect(root.querySelector('[data-day-date]')?.textContent).toBe('15 June')
    // Before a solve the card shows no Stars.
    expect(root.querySelector('[data-day-stars]')?.textContent).toBe('')
  })

  it('shows the Stars earned once solved', () => {
    const { root, progress, gallery } = setup(fakeClipboard(), { day: JUNE_15_2026 })
    expect(root.querySelector('[data-day-stars]')?.textContent).toBe('')
    // A solve of the offered day Maze, recorded as the store records
    // day results; the refresh is the composition's announcement path.
    progress.recordDaySolve(166, 2, 4000)
    gallery.refresh()
    expect(root.querySelector('[data-day-stars]')?.textContent).toBe('\u2605\u2605\u2606')
  })

  it('activates through the app: the card\u2019s click is the day-open intent', () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    // A hand-rolled double (the ScriptedExecutor idiom): records the
    // day-open requests instead of running #80's play path.
    class DayRequestSpyApp extends RingMazeApp {
      readonly dayRequests: number[] = []
      override openDayMaze(): void {
        this.dayRequests.push(this.dayRequests.length + 1)
      }
    }
    const app = new DayRequestSpyApp(mazes, new ProgressStore(new InMemoryProgressAdapter()), {
      days: dayRegistry,
      clock: () => JUNE_15_2026,
    })
    mountGallery(root, app, {
      settings: { open(): void {}, close(): void {} },
      copyText: fakeClipboard().copyText,
    })
    ;(root.querySelector('[data-day-card]') as HTMLButtonElement).click()
    expect(app.dayRequests).toHaveLength(1)
  })
})

describe('the gallery menu\u2019s grouping (ticket #101)', () => {
  it('separates Settings from the Custom-maze pair with a divider that is not a control', () => {
    const { root } = setup()
    const list = root.querySelector('.gallery-menu-items')!
    const children = [...list.children] as HTMLElement[]
    // Settings, the drawn divider, then the two Custom-maze actions:
    // the destination is grouped apart from the authoring pair.
    expect(children.map((el) => el.tagName)).toEqual(['BUTTON', 'HR', 'BUTTON', 'BUTTON'])
    expect(children.map((el) => el.dataset.menuAction)).toEqual(['settings', undefined, 'new', 'import'])
    // The divider is a separator, not a control: it carries no tabindex
    // and cannot take focus, so the items stay one focusable sequence —
    // the dialog's focusables are exactly its three buttons, in order.
    const divider = children[1]!
    expect(divider.getAttribute('tabindex')).toBeNull()
    const before = document.activeElement
    divider.focus()
    expect(document.activeElement).toBe(before)
    const focusables = [...(root.querySelector('[data-gallery-menu]')!.querySelectorAll('button, a[href], input, select, textarea, [tabindex]'))]
    expect(focusables.map((el) => (el as HTMLElement).dataset.menuAction)).toEqual(['settings', 'new', 'import'])
  })
})

describe('the gallery screen\u2019s menu dismissal (ticket #99)', () => {
  const openMenu = (root: HTMLElement): HTMLDialogElement => {
    ;(root.querySelector('[data-gallery-menu-open]') as HTMLButtonElement).click()
    const menu = root.querySelector('[data-gallery-menu]') as HTMLDialogElement
    expect(menu.open).toBe(true)
    return menu
  }

  it('a click on the dialog itself \u2014 the backdrop\u2019s click target \u2014 closes the open menu', () => {
    const { root } = setup()
    const menu = openMenu(root)
    // In the browser a tap on the ::backdrop dispatches to the dialog
    // element itself (the backdrop is not an element and cannot be a
    // target); jsdom has no backdrop, so the click is delivered the way
    // the engine delivers a backdrop tap \u2014 targeted at the dialog.
    menu.click()
    expect(menu.open).toBe(false)
  })

  it('an item\u2019s click still routes its action \u2014 Settings opens the sheet and the menu closes', () => {
    const opened: string[] = []
    const { root } = setup(fakeClipboard(), {
      settings: {
        open: () => opened.push('settings'),
        close(): void {},
      },
    })
    const menu = openMenu(root)
    // The item's click bubbles to the dialog with the item as its
    // target: the light-dismiss guard must leave routing to the item's
    // own listener (the spec's "must not swallow clicks on the items").
    ;(root.querySelector('[data-menu-action="settings"]') as HTMLButtonElement).click()
    expect(opened).toEqual(['settings'])
    expect(menu.open).toBe(false)
  })
})

describe('the gallery screen\u2019s menu trigger state (ticket #100)', () => {
  const triggerOf = (root: HTMLElement): HTMLButtonElement =>
    root.querySelector('[data-gallery-menu-open]') as HTMLButtonElement
  const menuOf = (root: HTMLElement): HTMLDialogElement =>
    root.querySelector('[data-gallery-menu]') as HTMLDialogElement

  it('the dialog carries an id and the trigger names it in aria-controls', () => {
    const { root } = setup()
    expect(menuOf(root).id).toBe('gallery-menu')
    expect(triggerOf(root).getAttribute('aria-controls')).toBe(menuOf(root).id)
  })

  it('the trigger starts collapsed and reports expanded while the menu is open', () => {
    const { root } = setup()
    expect(triggerOf(root).getAttribute('aria-expanded')).toBe('false')
    triggerOf(root).click()
    expect(triggerOf(root).getAttribute('aria-expanded')).toBe('true')
  })

  it('a backdrop tap collapses the trigger again', () => {
    const { root } = setup()
    const menu = menuOf(root)
    triggerOf(root).click()
    expect(triggerOf(root).getAttribute('aria-expanded')).toBe('true')
    // The #99 light-dismiss idiom: jsdom delivers a backdrop tap as a
    // click targeted at the dialog itself.
    menu.click()
    expect(triggerOf(root).getAttribute('aria-expanded')).toBe('false')
  })

  it('routing an item collapses the trigger again', () => {
    const { root } = setup(fakeClipboard(), {
      settings: { open: (): void => {}, close(): void {} },
    })
    const menu = menuOf(root)
    triggerOf(root).click()
    ;(root.querySelector('[data-menu-action="settings"]') as HTMLButtonElement).click()
    expect(menu.open).toBe(false)
    expect(triggerOf(root).getAttribute('aria-expanded')).toBe('false')
  })

  it('the dialog\u2019s close event \u2014 Escape\u2019s path in a browser \u2014 collapses the trigger', () => {
    const { root } = setup()
    const menu = menuOf(root)
    triggerOf(root).click()
    // jsdom implements no <dialog> methods, so Escape\u2019s close never
    // fires here; model what the browser does (open flips, then the
    // event) and pin that the event alone resets the trigger.
    menu.open = false
    menu.dispatchEvent(new Event('close'))
    expect(triggerOf(root).getAttribute('aria-expanded')).toBe('false')
  })

  it('the trigger reads \u2630 Menu closed and the close affordance while open', () => {
    const { root } = setup()
    const trigger = triggerOf(root)
    const menu = menuOf(root)
    expect(trigger.textContent).toBe('\u2630 Menu')
    expect(trigger.getAttribute('aria-label')).toBe('Menu')
    trigger.click()
    // While the dialog holds the top layer the pill is unreachable, so
    // the visible label becomes the close affordance \u2014 and the
    // accessible name says so too.
    expect(trigger.textContent).toBe('\u2715 Close')
    expect(trigger.getAttribute('aria-label')).toBe('Close')
    menu.click()
    expect(trigger.textContent).toBe('\u2630 Menu')
    expect(trigger.getAttribute('aria-label')).toBe('Menu')
  })
})

describe('the gallery menu\u2019s anchored placement (ticket #102)', () => {
  const triggerOf = (root: HTMLElement): HTMLButtonElement =>
    root.querySelector('[data-gallery-menu-open]') as HTMLButtonElement
  const menuOf = (root: HTMLElement): HTMLDialogElement =>
    root.querySelector('[data-gallery-menu]') as HTMLDialogElement

  /** A viewport-rect literal for a stubbed getBoundingClientRect. */
  const box = (x: number, y: number, width: number, height: number): DOMRect =>
    ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON: () => ({}) }) as DOMRect

  /** The parent probe\u2019s measured scene: a mid-page trigger and the
   * 320\u00d7182 panel, on a 412\u00d7915 viewport. jsdom lays nothing out,
   * so the boxes are pinned here and the positioner\u2019s arithmetic is
   * already worked out in tests/menu-placement.test.ts \u2014 the wiring
   * test only pins that the right boxes reach it and the result lands
   * on the dialog\u2019s style. */
  const stubProbeScene = (root: HTMLElement): { readonly triggerBox: (box: DOMRect) => void } => {
    const triggerBox = vi.spyOn(triggerOf(root), 'getBoundingClientRect').mockReturnValue(box(161, 467, 89, 48))
    const menu = menuOf(root)
    Object.defineProperty(menu, 'offsetWidth', { value: 320, configurable: true })
    Object.defineProperty(menu, 'offsetHeight', { value: 182, configurable: true })
    Object.defineProperty(window, 'innerWidth', { value: 412, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 915, configurable: true })
    return { triggerBox: (next: DOMRect): void => void triggerBox.mockReturnValue(next) }
  }

  it('an engine without anchor positioning gets the popover from the positioner', () => {
    const { root } = setup(fakeClipboard(), { supportsAnchorPositioning: () => false })
    stubProbeScene(root)
    triggerOf(root).click()
    // Hand-computed from the stubbed scene: centred on the trigger
    // (161 + 44.5 \u2212 160 = 45.5), a gap below its bottom edge
    // (467 + 48 + 8 = 523; the panel ends at 705, well inside 915).
    expect(menuOf(root).style.left).toBe('45.5px')
    expect(menuOf(root).style.top).toBe('523px')
  })

  it('an engine with anchor positioning leaves the placement to the CSS', () => {
    const { root } = setup(fakeClipboard(), { supportsAnchorPositioning: () => true })
    stubProbeScene(root)
    triggerOf(root).click()
    // The stylesheet owns it (position-area from the trigger); inline
    // left/top would fight it, so the JS writes nothing.
    expect(menuOf(root).style.left).toBe('')
    expect(menuOf(root).style.top).toBe('')
  })

  it('every open places the popover \u2014 a reopened menu is placed again', () => {
    const { root } = setup(fakeClipboard(), { supportsAnchorPositioning: () => false })
    const scene = stubProbeScene(root)
    triggerOf(root).click()
    expect(menuOf(root).style.top).toBe('523px')
    menuOf(root).click() // the #99 backdrop-tap light dismiss
    // The device rotated between opens (the trigger now sits near the
    // bottom): the reopen must re-place \u2014 flipped above at
    // 800 \u2212 8 \u2212 182 = 610 \u2014 not reuse the first open\u2019s offset.
    scene.triggerBox(box(161, 800, 89, 48))
    triggerOf(root).click()
    expect(menuOf(root).style.top).toBe('610px')
  })
})
