import type { RingMazeApp } from '../session/app'
import { mazeLabel, type CustomCard, type CustomSection, type DaySection, type DeleteConfirmation, type GalleryCard } from '../session/gallery'
import type { SettingsScreen } from './settings-screen'
import { mazePreviewSvg } from './maze-preview'
import { mountImportDialog, type ImportDialog } from './import-dialog'
import { MENU_GAP_PX, placeAnchoredMenu } from './menu-placement'
import { readSafeAreaInsets } from './safe-area-insets'
import type { CopyOutcome } from './clipboard'

/**
 * The gallery: the app's home screen (spec: "Presentation — Gallery").
 * DOM UI, not canvas: real buttons, keyboard focusable, focus visible
 * (spec: "Accessibility — buttons are real DOM buttons"). The screen
 * renders the app's cards and lifetime total and never decides a rule —
 * opening a Maze goes through the app, which enforces the unlock rule.
 *
 * Tier sections come from the Session layer's section view-model
 * (ticket #11): sections in progression order, each named, each carrying
 * its Tier's accent from the active theme's palette via the CSS
 * variables the theme controller writes — every card of the section
 * inherits it, so the accent is the Maze's Tier's and restyles live on
 * a theme change (ticket #13).
 *
 * The Custom section (ADR 0022, ticket #47) renders below them: the New
 * Custom Maze card, the Import entry, and one always-unlocked workbench
 * card per stored Custom Maze — Play / Edit / Share / Delete as real
 * buttons whose clicks route through the app (which owns every rule and
 * refuses an action whose wiring has not landed; the DOM decides
 * nothing). Delete asks first (spec story 35): the card action's confirm
 * data — the id and the Maze name, minted by the view-model — fills a
 * dialog, and no deletion happens until its Delete button routes the
 * decision through the app. Share (spec story 37, ticket #48) copies the
 * stored Maze file text through the app's shareCustomText and the
 * injected clipboard port, and announces how the write went; Import
 * (spec story 38, ticket #48) opens the import dialog this screen
 * mounts — the flow behind it is the app's, which the dialog renders.
 * An Unverified card (GLOSSARY — no Route in its store entry yet) is
 * marked and offers Verify (ticket #55), which starts the app's
 * verifyStored and opens the same dialog for the first-open ladder.
 */

/** The three Stars' card text: filled for earned, hollow for the rest. */
const starsText = (stars: number | null): string => '★'.repeat(stars ?? 0) + '☆'.repeat(3 - (stars ?? 0))

/** The best Solve Time's card text: an em dash until a solve is recorded. */
const bestTimeText = (bestSolveTimeMs: number | null): string =>
  bestSolveTimeMs === null ? '—' : `${(bestSolveTimeMs / 1000).toFixed(1)} s`

/** The gallery trigger's two states: one spelling, shared by the
 * mount and every state sync — the visible caption and the accessible
 * name travel together so the pill never disagrees with itself. */
const TRIGGER_CLOSED = { caption: '☰ Menu', name: 'Menu' } as const
const TRIGGER_OPEN = { caption: '✕ Close', name: 'Close' } as const

/** What the gallery needs beyond the app: the settings sheet to open,
 * and where Share's copy writes (the real clipboard at composition; a
 * fake in tests). `supportsAnchorPositioning` overrides the engine
 * probe for the menu's placement (ticket #102): jsdom's CSS.supports
 * answers true for anything parseable, so tests inject both answers. */
export interface GalleryDeps {
  readonly settings: SettingsScreen
  readonly copyText: (text: string) => Promise<CopyOutcome>
  readonly supportsAnchorPositioning?: () => boolean
}

function buildCard(app: RingMazeApp, card: GalleryCard, label: string): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = card.unlocked ? 'maze-card' : 'maze-card locked'
  button.disabled = !card.unlocked
  button.dataset.index = String(card.index)
  button.dataset.maze = String(card.curated.number)
  button.dataset.tier = card.curated.tier
  // The card's name is the Maze's position (GLOSSARY: Tier — "Mazes are
  // numbered 1 to 10 in each Tier"); data-maze and data-tier carry that
  // same identity for the debug hooks (ADR 0020: a Maze is its file,
  // named by Tier and number). A locked Maze's label says so.
  button.setAttribute('aria-label', `${label}${card.unlocked ? '' : ' (locked)'}`)
  if (card.unlocked) {
    button.addEventListener('click', () => {
      app.openMaze(card.index)
    })
  }

  const preview = document.createElement('span')
  preview.className = 'maze-preview-frame'
  preview.innerHTML = mazePreviewSvg(card.maze)
  button.appendChild(preview)

  const name = document.createElement('span')
  name.className = 'maze-name'
  name.textContent = label
  button.appendChild(name)

  const stars = document.createElement('span')
  stars.className = 'maze-stars'
  stars.textContent = starsText(card.bestStars)
  button.appendChild(stars)

  const best = document.createElement('span')
  best.className = 'maze-best'
  best.textContent = `best ${bestTimeText(card.bestSolveTimeMs)}`
  button.appendChild(best)

  if (!card.unlocked) {
    const lock = document.createElement('span')
    lock.className = 'maze-lock'
    lock.textContent = '🔒 Locked'
    button.appendChild(lock)
  }
  return button
}

/**
 * One Custom Maze's workbench card (spec story 34): the same body a
 * played Maze's card has — Preview, name, Stars, Best — plus its action
 * buttons. The card itself is a container, not a button: its actions
 * are the buttons, so no nested-interactive trap. An Unverified card
 * (GLOSSARY — its store entry has no Route yet) is marked as such — the
 * honest why of Play's refusal — and leads with Verify, whose click
 * starts the app's verifyStored and opens the import dialog, which
 * renders the first-open ladder from there (ticket #55). The card
 * carries its inherited Tier in data-tier, so it wears that Tier's
 * accent (ADR 0022: a clone keeps its Template's rules — its colour
 * says which).
 */
function buildCustomCard(app: RingMazeApp, card: CustomCard, showDeleteConfirmation: (confirm: DeleteConfirmation) => void, share: (card: CustomCard) => void, openImport: () => void): HTMLElement {
  const element = document.createElement('div')
  element.className = 'custom-card'
  element.dataset.customId = card.customId
  element.dataset.tier = card.tier

  const preview = document.createElement('span')
  preview.className = 'maze-preview-frame'
  preview.innerHTML = mazePreviewSvg(card.maze)
  element.appendChild(preview)

  const name = document.createElement('span')
  name.className = 'maze-name'
  name.textContent = card.name
  element.appendChild(name)

  const stars = document.createElement('span')
  stars.className = 'maze-stars'
  stars.textContent = starsText(card.bestStars)
  element.appendChild(stars)

  const best = document.createElement('span')
  best.className = 'maze-best'
  best.textContent = `best ${bestTimeText(card.bestSolveTimeMs)}`
  element.appendChild(best)

  const actions = document.createElement('span')
  actions.className = 'custom-actions'
  actions.setAttribute('role', 'group')
  actions.setAttribute('aria-label', `${card.name} actions`)
  element.appendChild(actions)

  // The actions route through the app — every one, wired or not: the
  // app refuses loudly until the owning ticket lands (the DOM decides
  // nothing). Delete's click opens the confirmation instead of deleting;
  // the dialog's own buttons close the loop below. Verify's click
  // starts the app's first-open ladder for this Custom and opens the
  // mounted dialog — the ladder's states are already its to render
  // (ticket #55).
  for (const action of card.actions) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'custom-action'
    button.dataset.customAction = action.kind
    button.setAttribute('aria-label', `${action.label} ${card.name}`)
    button.textContent = action.label
    button.addEventListener('click', () => {
      if (action.kind === 'delete') {
        showDeleteConfirmation(action.confirm)
        return
      }
      if (action.kind === 'verify') {
        app.importFlow.verifyStored(card.customId)
        openImport()
        return
      }
      if (action.kind === 'play') {
        app.openCustomMaze(card.customId)
      } else if (action.kind === 'edit') {
        app.editCustom(card.customId)
      } else {
        share(card)
      }
    })
    actions.appendChild(button)
  }

  // The Unverified marker (ticket #55): the glossary's honest term for
  // the stored Custom whose first-open verification has not succeeded —
  // it cannot play yet, and the card says why.
  if (!card.verified) {
    const unverified = document.createElement('span')
    unverified.className = 'maze-unverified'
    unverified.dataset.unverified = ''
    unverified.textContent = 'Unverified'
    element.appendChild(unverified)
  }
  return element
}

/**
 * The Custom section (ADR 0022): its heading and one card per stored
 * Custom. The section renders only when a Custom exists (hide-empty) —
 * the authoring entries (New Custom Maze, Import) live in the gallery's
 * menu, so the empty state hides the whole section instead of showing
 * an empty workbench.
 */
function buildCustomSection(app: RingMazeApp, section: CustomSection, showDeleteConfirmation: (confirm: DeleteConfirmation) => void, share: (card: CustomCard) => void, openImport: () => void): HTMLElement {
  const sectionEl = document.createElement('section')
  sectionEl.className = 'custom-section'
  sectionEl.dataset.section = 'custom'
  const heading = document.createElement('h2')
  heading.className = 'tier-name'
  heading.textContent = section.label
  sectionEl.appendChild(heading)

  const cards = document.createElement('ul')
  cards.className = 'maze-list'
  for (const card of section.cards) {
    const item = document.createElement('li')
    item.appendChild(buildCustomCard(app, card, showDeleteConfirmation, share, openImport))
    cards.appendChild(item)
  }
  sectionEl.appendChild(cards)
  return sectionEl
}

/**
 * The Puzzle of the Day section (ADR 0025, ticket #79): the one button
 * between the header and the progression Cards — the day Maze's
 * model-drawn Preview, "Puzzle of the Day" with the fixed "15 June"
 * date, and the Stars earned once solved (none before it). Always
 * unlocked (the model's `unlocked: true` — no disabled, no lock
 * marking), and its activation routes through the app like every
 * card's: the click is the day-open intent, whose play path ticket #80
 * wires. The section and button carry their own classes — not a Tier
 * section's, not a progression card's — the day Maze is no Card of
 * the campaign, and the DOM says so.
 */
function buildDaySection(app: RingMazeApp, section: DaySection): HTMLElement {
  const sectionEl = document.createElement('section')
  sectionEl.className = 'day-section'
  sectionEl.dataset.section = 'day'
  const heading = document.createElement('h2')
  heading.className = 'day-name'
  heading.textContent = section.label
  sectionEl.appendChild(heading)

  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'day-card'
  button.dataset.dayCard = ''
  button.dataset.day = String(section.card.day)
  button.setAttribute('aria-label', `${section.label}, ${section.dateLabel}`)
  button.addEventListener('click', () => {
    app.openDayMaze()
  })

  const preview = document.createElement('span')
  preview.className = 'maze-preview-frame'
  preview.innerHTML = mazePreviewSvg(section.card.maze)
  button.appendChild(preview)

  const name = document.createElement('span')
  name.className = 'maze-name'
  name.textContent = section.label
  button.appendChild(name)

  const date = document.createElement('span')
  date.className = 'day-date'
  date.dataset.dayDate = ''
  date.textContent = section.dateLabel
  button.appendChild(date)

  const stars = document.createElement('span')
  stars.className = 'maze-stars'
  stars.dataset.dayStars = ''
  // No Stars before a solve (ADR 0025: the Stars earned once solved);
  // after one, the card idiom's filled-and-hollow text.
  stars.textContent = section.card.bestStars === null ? '' : starsText(section.card.bestStars)
  button.appendChild(stars)

  sectionEl.appendChild(button)
  return sectionEl
}

/** What the gallery screen shows, rebuilt on refresh: cards and header total. */
export interface GalleryScreen {
  /** Re-render from the app's current state (cards, unlock, total). */
  refresh(): void
}

/** jsdom does not implement <dialog>'s methods; every real browser does
 * (the import dialog's idiom). */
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

/**
 * Mount the gallery into `root` (which is shown and hidden by the app's
 * phase — the bootstrapper syncs `root.hidden`). Every card is a real
 * button; locked Mazes are disabled, dimmed and lock-marked, so they
 * cannot be opened (spec: "Locked Mazes are dimmed with a lock and
 * cannot be opened") — `disabled` rather than `aria-disabled`, so the
 * browser itself refuses activation and announces the state (ADR 0011).
 * The header holds the lifetime total and the settings button.
 */
export function mountGallery(root: HTMLElement, app: RingMazeApp, deps: GalleryDeps): GalleryScreen {
  const header = document.createElement('header')
  header.className = 'gallery-header'
  const total = document.createElement('p')
  total.className = 'gallery-total'
  total.dataset.lifetimeTotal = ''
  header.appendChild(total)

  // The menu button (the header's only control): Settings, New Custom
  // Maze and Import live behind it, so the header stays one tap deep
  // and the Custom section can hide when it has nothing to show.
  const menuButton = document.createElement('button')
  menuButton.type = 'button'
  menuButton.className = 'menu-button'
  menuButton.dataset.galleryMenuOpen = ''
  menuButton.setAttribute('aria-haspopup', 'dialog')
  menuButton.setAttribute('aria-label', TRIGGER_CLOSED.name)
  menuButton.setAttribute('aria-expanded', 'false')
  menuButton.textContent = TRIGGER_CLOSED.caption
  header.appendChild(menuButton)
  root.appendChild(header)

  // The Custom section's authoring labels are session data (the same
  // strings the section used to render); the menu reuses them so the
  // wording lives in one place.
  const customSection = app.sections().find((section) => section.kind === 'custom')
  const newCustomLabel = customSection?.kind === 'custom' ? customSection.newCard.label : 'New Custom Maze'
  const importLabel = customSection?.kind === 'custom' ? customSection.importEntry.label : 'Import Custom Maze'

  const menu = document.createElement('dialog')
  menu.className = 'gallery-menu'
  menu.dataset.galleryMenu = ''
  // The trigger names the dialog it controls (ticket #100).
  menu.id = 'gallery-menu'
  menuButton.setAttribute('aria-controls', menu.id)
  menu.setAttribute('aria-label', 'Menu')
  const menuItems = document.createElement('div')
  menuItems.className = 'gallery-menu-items'
  menu.appendChild(menuItems)
  // The trigger reports the menu's open state (ticket #100): the app's
  // own open and close paths sync it directly, and the dialog's 'close'
  // event covers browser-initiated closes (Escape) that never pass
  // through the helpers. While the dialog holds the top layer the pill
  // itself is unreachable, so open swaps the label to the close
  // affordance — visibly and as the accessible name.
  const syncMenuTrigger = (): void => {
    const open = menu.open
    const state = open ? TRIGGER_OPEN : TRIGGER_CLOSED
    menuButton.setAttribute('aria-expanded', open ? 'true' : 'false')
    menuButton.textContent = state.caption
    menuButton.setAttribute('aria-label', state.name)
  }
  // The real engine probe: CSS anchor positioning (Chromium 125+). The
  // dep overrides it in tests — jsdom's CSS.supports answers true for
  // anything parseable, which would silently take the CSS path there.
  const supportsAnchorPositioning = deps.supportsAnchorPositioning ?? ((): boolean => {
    return (
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('anchor-name: --a') &&
      CSS.supports('position-area: block-end')
    )
  })
  // The open dialog's position is the app's, not the UA's (ticket
  // #102): with CSS anchor positioning the stylesheet hangs the panel
  // from the trigger and this writes nothing; without it, the pure
  // positioner computes the same popover from the same boxes — the
  // trigger's, the menu's measured size, the viewport and the device's
  // safe-area insets — and the result lands on the dialog's left/top.
  const placeOpenMenu = (): void => {
    if (supportsAnchorPositioning()) {
      return
    }
    const triggerBox = menuButton.getBoundingClientRect()
    const placement = placeAnchoredMenu({
      trigger: { x: triggerBox.x, y: triggerBox.y, width: triggerBox.width, height: triggerBox.height },
      menu: { x: 0, y: 0, width: menu.offsetWidth, height: menu.offsetHeight },
      viewport: { width: window.innerWidth, height: window.innerHeight },
      safeArea: readSafeAreaInsets(),
      gap: MENU_GAP_PX,
    })
    menu.style.left = `${placement.x}px`
    menu.style.top = `${placement.y}px`
  }
  const openMenu = (): void => {
    showDialog(menu)
    placeOpenMenu()
    syncMenuTrigger()
  }
  const closeMenu = (): void => {
    closeDialog(menu)
    syncMenuTrigger()
  }
  menu.addEventListener('close', syncMenuTrigger)
  const menuItem = (label: string, action: string): HTMLButtonElement => {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'gallery-menu-item'
    item.dataset.menuAction = action
    item.textContent = label
    menuItems.appendChild(item)
    return item
  }
  menuItem('Settings', 'settings').addEventListener('click', () => {
    closeMenu()
    deps.settings.open()
  })
  // The grouping is drawn, not implied: Settings is a destination, the
  // two Custom-maze items are authoring actions — a separator (not a
  // control: it takes no focus, no click) sits between the groups.
  const divider = document.createElement('hr')
  divider.className = 'gallery-menu-divider'
  menuItems.appendChild(divider)
  menuItem(newCustomLabel, 'new').addEventListener('click', () => {
    closeMenu()
    app.newCustomMaze()
  })
  menuItem(importLabel, 'import').addEventListener('click', () => {
    closeMenu()
    importDialog.open()
  })
  menuButton.addEventListener('click', () => {
    openMenu()
  })
  // Touch light-dismiss (ticket #99): a tap that lands on the dialog
  // itself closes the menu — in the browser that is a tap on the
  // ::backdrop, which is not an element and targets the dialog. An
  // item's click bubbles with the item as its target, so the guard
  // leaves routing to the item's own listener.
  menu.addEventListener('click', (event) => {
    if (event.target === menu) {
      closeMenu()
    }
  })
  root.appendChild(menu)

  const list = document.createElement('div')
  list.className = 'tier-sections'
  root.appendChild(list)

  // The delete confirmation (spec story 35): one dialog, refilled with
  // the deleting card's confirm data each time. Native <dialog> gives
  // focus trapping and Escape for free (the settings sheet's idiom);
  // Escape or Cancel destroys nothing — only the dialog's Delete button
  // routes the decision through the app.
  const deleteDialog = document.createElement('dialog')
  deleteDialog.className = 'custom-delete'
  deleteDialog.dataset.customDelete = ''
  deleteDialog.setAttribute('aria-label', 'Delete a Custom Maze')
  root.appendChild(deleteDialog)

  const deleteHeading = document.createElement('h2')
  deleteDialog.appendChild(deleteHeading)
  const deleteBody = document.createElement('p')
  deleteBody.className = 'custom-delete-body'
  deleteDialog.appendChild(deleteBody)
  const deleteButtons = document.createElement('div')
  deleteButtons.className = 'custom-delete-buttons'
  deleteDialog.appendChild(deleteButtons)
  const cancelButton = document.createElement('button')
  cancelButton.type = 'button'
  cancelButton.className = 'custom-delete-cancel'
  cancelButton.dataset.customDeleteAction = 'cancel'
  cancelButton.textContent = 'Cancel'
  cancelButton.addEventListener('click', () => {
    deleteDialog.close()
  })
  deleteButtons.appendChild(cancelButton)
  const confirmButton = document.createElement('button')
  confirmButton.type = 'button'
  confirmButton.className = 'custom-delete-confirm'
  confirmButton.dataset.customDeleteAction = 'confirm'
  confirmButton.textContent = 'Delete'
  confirmButton.addEventListener('click', () => {
    const customId = deleteDialog.dataset.customId
    deleteDialog.close()
    if (customId !== undefined) {
      app.deleteCustomMaze(customId)
    }
  })
  deleteButtons.appendChild(confirmButton)

  const showDeleteConfirmation = (confirm: DeleteConfirmation): void => {
    deleteDialog.dataset.customId = confirm.customId
    deleteHeading.textContent = `Delete "${confirm.mazeName}"?`
    deleteBody.textContent = `"${confirm.mazeName}" and its Stars and best Solve Time are deleted from this device. A copy you Shared still works on a friend's device.`
    deleteDialog.showModal()
  }

  // Share (spec story 37, ticket #48): the text comes from the app —
  // the raw stored Maze file text — and the write goes to the injected
  // clipboard port (the real browser clipboard at composition). The
  // outcome is announced in a live region: a silent failure would
  // leave the player believing a share travelled when it did not.
  const shareStatus = document.createElement('p')
  shareStatus.className = 'custom-share-status'
  shareStatus.dataset.shareStatus = ''
  shareStatus.setAttribute('role', 'status')
  root.appendChild(shareStatus)
  const share = (card: CustomCard): void => {
    const text = app.shareCustomText(card.customId)
    void deps.copyText(text).then((outcome) => {
      shareStatus.textContent =
        outcome === 'copied'
          ? `Copied "${card.name}" to the clipboard.`
          : `Copying "${card.name}" failed — try again.`
    })
  }

  // Import (spec story 38, ticket #48): the dialog this screen mounts;
  // its states come from the app's import flow, which it renders and
  // drives (mountImportDialog wires the flow's onChange).
  const importDialog: ImportDialog = mountImportDialog(root, app)

  const refresh = (): void => {
    const lifetime = app.lifetime()
    total.textContent = `★ ${lifetime.earned} / ${lifetime.total}`
    total.setAttribute('aria-label', `Lifetime stars: ${lifetime.earned} of ${lifetime.total}`)
    // The sections in the Session's order (ADR 0022 — the Custom section
    // last): the Tier sections, then Custom. A card's label is its
    // number within its Tier, "Warm-Up 3" (mazeLabel — the game screen
    // titles the open Maze with the same name). A Tier section carries
    // the Tier's accent (--tier-accent, mapped from data-tier in CSS);
    // a Custom card carries its inherited Tier's the same way.
    list.replaceChildren(
      ...app.sections().flatMap((section) => {
        if (section.kind === 'day') {
          // The Puzzle of the Day (ADR 0025): between the header and
          // the progression Cards — first in the Session's order.
          return [buildDaySection(app, section)]
        }
        if (section.kind === 'custom') {
          // Hide-empty: with no Custom Mazes stored the section would
          // be a heading and nothing else — the menu carries the
          // authoring entries, so the section stays off the screen
          // until it has a card to show.
          if (section.cards.length === 0) {
            return []
          }
          return [buildCustomSection(app, section, showDeleteConfirmation, share, () => importDialog.open())]
        }
        const sectionEl = document.createElement('section')
        sectionEl.className = 'tier-section'
        sectionEl.dataset.tier = section.tier
        const heading = document.createElement('h2')
        heading.className = 'tier-name'
        heading.textContent = section.label
        sectionEl.appendChild(heading)
        const cards = document.createElement('ul')
        cards.className = 'maze-list'
        cards.replaceChildren(
          ...section.cards.map((card) => {
            const item = document.createElement('li')
            item.appendChild(buildCard(app, card, mazeLabel(card.curated.tier, card.curated.number)))
            return item
          }),
        )
        sectionEl.appendChild(cards)
        return [sectionEl]
      }),
    )
  }
  refresh()
  return { refresh }
}
