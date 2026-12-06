import type { RingMazeApp } from '../session/app'
import { tierSections, type GalleryCard } from '../session/gallery'
import { mazePreviewSvg } from './maze-preview'

/**
 * The gallery: the app's home screen (spec: "Presentation — Gallery").
 * DOM UI, not canvas: real buttons, keyboard focusable, focus visible
 * (spec: "Accessibility — buttons are real DOM buttons"). The screen
 * renders the app's cards and lifetime total and never decides a rule —
 * opening a Maze goes through the app, which enforces the unlock rule.
 */

/** The three Stars' card text: filled for earned, hollow for the rest. */
const starsText = (stars: number | null): string => '★'.repeat(stars ?? 0) + '☆'.repeat(3 - (stars ?? 0))

/** The best Solve Time's card text: an em dash until a solve is recorded. */
const bestTimeText = (bestSolveTimeMs: number | null): string =>
  bestSolveTimeMs === null ? '—' : `${(bestSolveTimeMs / 1000).toFixed(1)} s`

function buildCard(app: RingMazeApp, card: GalleryCard, label: string): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = card.unlocked ? 'maze-card' : 'maze-card locked'
  button.disabled = !card.unlocked
  button.dataset.index = String(card.index)
  button.dataset.seed = card.curated.seed
  // The card's name is the Maze's position (GLOSSARY: Tier — "Mazes are
  // numbered 1 to 10 in each Tier"); the seed stays in data-seed for the
  // debug hooks. A locked Maze's label says so.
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
 * cannot be opened").
 */
export function mountGallery(root: HTMLElement, app: RingMazeApp): GalleryScreen {
  const header = document.createElement('header')
  header.className = 'gallery-header'
  const total = document.createElement('p')
  total.className = 'gallery-total'
  total.dataset.lifetimeTotal = ''
  header.appendChild(total)
  root.appendChild(header)

  const list = document.createElement('div')
  list.className = 'tier-sections'
  root.appendChild(list)

  const refresh = (): void => {
    const lifetime = app.lifetime()
    total.textContent = `★ ${lifetime.earned} / ${lifetime.total}`
    total.setAttribute('aria-label', `Lifetime stars: ${lifetime.earned} of ${lifetime.total}`)
    // Tier sections in order (spec: "Gallery — Tier sections in order,
    // each with its name"), each listing its own cards. A card's label
    // is its number within its Tier: "Warm-Up 3".
    list.replaceChildren(
      ...tierSections(app.cards()).map((section) => {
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
            item.appendChild(buildCard(app, card, `${section.label} ${card.curated.number}`))
            return item
          }),
        )
        sectionEl.appendChild(cards)
        return sectionEl
      }),
    )
  }
  refresh()
  return { refresh }
}
