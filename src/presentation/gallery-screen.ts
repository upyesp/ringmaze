import type { Tier } from '../content/tiers'
import { TIER_RULES } from '../content/tiers'
import type { RingMazeApp } from '../session/app'
import type { GalleryCard } from '../session/gallery'
import type { SettingsScreen } from './settings-screen'
import { mazePreviewSvg } from './maze-preview'

/**
 * The gallery: the app's home screen (spec: "Presentation — Gallery").
 * DOM UI, not canvas: real buttons, keyboard focusable, focus visible
 * (spec: "Accessibility — buttons are real DOM buttons"). The screen
 * renders the app's cards and lifetime total and never decides a rule —
 * opening a Maze goes through the app, which enforces the unlock rule.
 *
 * Cards group into Tier sections in progression order (spec: "Tier
 * sections in order, each with its name and accent"): the section carries
 * the Tier's accent from the active theme's palette (via the CSS
 * variables the theme controller writes), and every card of the section
 * inherits it — the accent is the Maze's Tier's, restyled live on a
 * theme change.
 */

/** The three Stars' card text: filled for earned, hollow for the rest. */
const starsText = (stars: number | null): string => '★'.repeat(stars ?? 0) + '☆'.repeat(3 - (stars ?? 0))

/** The best Solve Time's card text: an em dash until a solve is recorded. */
const bestTimeText = (bestSolveTimeMs: number | null): string =>
  bestSolveTimeMs === null ? '—' : `${(bestSolveTimeMs / 1000).toFixed(1)} s`

/** What the gallery needs beyond the app: the settings sheet to open. */
export interface GalleryDeps {
  readonly settings: SettingsScreen
}

function buildCard(app: RingMazeApp, card: GalleryCard): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = card.unlocked ? 'maze-card' : 'maze-card locked'
  button.disabled = !card.unlocked
  button.dataset.index = String(card.index)
  button.dataset.seed = card.curated.seed
  button.dataset.tier = card.curated.tier
  button.setAttribute('aria-label', `${card.curated.seed}${card.unlocked ? '' : ' (locked)'}`)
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
  name.textContent = card.curated.seed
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
 * One Tier's section: the name and its accent, then the Tier's cards in
 * progression order. Cards inherit the section's --tier-accent, so the
 * accent travels to borders, names and previews without per-card writes.
 */
function buildTierSection(tier: Tier, cards: GalleryCard[], app: RingMazeApp): HTMLElement {
  const section = document.createElement('section')
  section.className = 'tier-section'
  section.dataset.tier = tier

  const name = document.createElement('h2')
  name.className = 'tier-name'
  name.textContent = TIER_RULES[tier].label
  section.appendChild(name)

  const list = document.createElement('ul')
  list.className = 'maze-list'
  section.appendChild(list)
  for (const card of cards) {
    const item = document.createElement('li')
    item.appendChild(buildCard(app, card))
    list.appendChild(item)
  }
  return section
}

/** Group the cards into per-Tier lists, preserving progression order. */
function cardsByTier(cards: readonly GalleryCard[]): Map<Tier, GalleryCard[]> {
  const grouped = new Map<Tier, GalleryCard[]>()
  for (const card of cards) {
    const existing = grouped.get(card.curated.tier)
    if (existing) {
      existing.push(card)
    } else {
      grouped.set(card.curated.tier, [card])
    }
  }
  return grouped
}

/** What the gallery screen shows, rebuilt on refresh: cards and header total. */
export interface GalleryScreen {
  /** Re-render from the app's current state (cards, unlock, total). */
  refresh(): void
}

/**
 * Mount the gallery into `root` (which is shown and hidden by the app's
 * phase — the bootstrapper syncs `root.hidden`). Every card is a real
 * button; locked Mazes are disabled, dimmed and lock-marked, so they
 * cannot be opened (spec: "Locked Mazes are dimmed with a lock and
 * cannot be opened") — `disabled` rather than `aria-disabled`, so the
 * browser itself refuses activation and announces the state (ADR 0009).
 * The header holds the lifetime total and the settings button.
 */
export function mountGallery(root: HTMLElement, app: RingMazeApp, deps: GalleryDeps): GalleryScreen {
  const header = document.createElement('header')
  header.className = 'gallery-header'
  const total = document.createElement('p')
  total.className = 'gallery-total'
  total.dataset.lifetimeTotal = ''
  header.appendChild(total)

  const settingsButton = document.createElement('button')
  settingsButton.type = 'button'
  settingsButton.className = 'settings-button'
  settingsButton.dataset.settingsAction = 'open'
  settingsButton.setAttribute('aria-haspopup', 'dialog')
  settingsButton.setAttribute('aria-label', 'Settings')
  settingsButton.textContent = '⚙ Settings'
  settingsButton.addEventListener('click', () => {
    deps.settings.open()
  })
  header.appendChild(settingsButton)
  root.appendChild(header)

  const sections = document.createElement('div')
  sections.className = 'tier-sections'
  root.appendChild(sections)

  const refresh = (): void => {
    const lifetime = app.lifetime()
    total.textContent = `★ ${lifetime.earned} / ${lifetime.total}`
    total.setAttribute('aria-label', `Lifetime stars: ${lifetime.earned} of ${lifetime.total}`)
    sections.replaceChildren(
      ...[...cardsByTier(app.cards())].map(([tier, cards]) => buildTierSection(tier, cards, app)),
    )
  }
  refresh()
  return { refresh }
}
