import { expect, test, type Page } from '@playwright/test'
import { cloneCustomText } from '../src/session/custom-mazes'
import { serializeMazeFile } from '../src/content/maze-file'
import { playedContent } from './played-content'

const { PLAYED_MAZES, mazeFileFor, routeFor } = playedContent()

/**
 * The Gallery's Custom section (ADR 0022; spec #41 stories 27, 30,
 * 33–35), driven in the built app. The device is seeded with one stored
 * Custom Maze — "Spiral", a Warm-Up 1 clone with two recorded Stars —
 * through the same v5 payload the app persists, so the screen renders
 * exactly what a real device that had authored and played a Custom Maze
 * would show.
 */

const CUSTOM_ID = 'ab12cd34'

const seededProgress = (): string => {
  const first = PLAYED_MAZES[0]!
  return JSON.stringify({
    version: 5,
    bestStars: { [CUSTOM_ID]: 2 },
    bestSolveTimeMs: { [CUSTOM_ID]: 4321 },
    hintConfirmed: true,
    coachSeen: true,
    tierUnlocksSeen: 0,
    customs: {
      [CUSTOM_ID]: {
        fileText: cloneCustomText(serializeMazeFile(mazeFileFor(first)), CUSTOM_ID, 'Spiral'),
        route: routeFor(first),
        pars: first.pars,
      },
    },
  })
}

/** A page whose device stores the seeded Custom Maze and its results.
 * The seed is guarded by a marker, so it plants the Custom once — a
 * reload or a second page reads the same device storage as it lies,
 * which is the point of the persistence assertions. */
const pageWithCustom = async (page: Page): Promise<Page> => {
  await page.addInitScript((stored) => {
    if (window.localStorage.getItem('ringmaze.e2e.custom-seed') === null) {
      window.localStorage.setItem('ringmaze.progress.v5', stored)
      window.localStorage.setItem('ringmaze.e2e.custom-seed', 'planted')
    }
  }, seededProgress())
  await page.goto('/')
  return page
}

test('the Custom section sits below every Tier section, with the New Custom Maze card', async ({ page }) => {
  await pageWithCustom(page)

  // Six Tier sections, then the Custom section last (spec story 33 —
  // campaign progression stays the headline, the player's Mazes below).
  const sections = page.locator('#gallery .tier-sections > section')
  await expect(sections).toHaveCount(7)
  for (const [index, name] of ['Warm-Up', 'Traps', 'Against the Clock', 'Dense', 'Ramps', 'Black Hole'].entries()) {
    await expect(sections.nth(index).locator('.tier-name')).toHaveText(name)
  }
  const custom = page.locator('#gallery .custom-section')
  await expect(custom.locator('.tier-name')).toHaveText('Custom Mazes')
  await expect(custom.locator('.tier-name')).toHaveText('Custom Mazes')

  // The New Custom Maze card: the one obvious entry point (story 1).
  const newCard = page.locator('#gallery .new-custom-card')
  await expect(newCard).toBeVisible()
  await expect(newCard).toBeEnabled()
  await expect(newCard).toHaveText('New Custom Maze')
})

test('a Custom Card is unlocked and offers Play, Edit, Share and Delete as real buttons', async ({ page }) => {
  await pageWithCustom(page)

  // One card per stored Custom, named from its Maze file, showing the
  // Stars and Best recorded under its custom id.
  const card = page.locator('#gallery .custom-card')
  await expect(card).toHaveCount(1)
  await expect(card).toHaveAttribute('data-custom-id', CUSTOM_ID)
  await expect(card.locator('.maze-name')).toHaveText('Spiral')
  await expect(card.locator('.maze-stars')).toHaveText('★★☆')
  await expect(card.locator('.maze-best')).toHaveText('best 4.3 s')

  // Always unlocked (spec story 27): enabled, no lock, no dimming.
  await expect(card.locator('.maze-lock')).toHaveCount(0)
  const opacity = await card.evaluate((el) => getComputedStyle(el).opacity)
  expect(Number(opacity)).toBeGreaterThan(0.9)

  // The card is a small workbench (spec story 34): four real buttons.
  for (const action of ['play', 'edit', 'share', 'delete']) {
    const button = card.locator(`[data-custom-action="${action}"]`)
    await expect(button).toBeEnabled()
    await expect(button).toHaveText(action[0]!.toUpperCase() + action.slice(1))
  }
  await expect(card.locator('[data-custom-action="play"]')).toHaveAttribute('aria-label', 'Play Spiral')
  await expect(card.locator('[data-custom-action="delete"]')).toHaveAttribute('aria-label', 'Delete Spiral')

  // The lifetime total stays the played set's (spec story 31): the two
  // Custom Stars add nothing to it.
  await expect(page.locator('#gallery [data-lifetime-total]')).toHaveText('★ 0 / 180')

  // Visible focus (ADR 0011): keyboard focus lands on the card's
  // actions like on every control, with the accent outline.
  let focused = ''
  for (let tabs = 0; tabs < 90 && !['play', 'edit', 'share', 'delete'].includes(focused); tabs += 1) {
    await page.keyboard.press('Tab')
    focused = await page.evaluate(() => {
      const el = document.activeElement
      return el instanceof HTMLElement && el.dataset.customAction !== undefined ? el.dataset.customAction : ''
    })
  }
  expect(['play', 'edit', 'share', 'delete']).toContain(focused)
  const outline = await page
    .locator(`#gallery [data-custom-action="${focused}"]`)
    .evaluate((el) => getComputedStyle(el).outlineStyle)
  expect(outline).not.toBe('none')
})

test('deleting a Custom Maze asks first, and deletes only after the confirmation', async ({ page }) => {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(msg.text())
  })
  await pageWithCustom(page)

  const card = page.locator('#gallery .custom-card')
  const dialog = page.locator('#gallery [data-custom-delete]')

  // Delete asks (spec story 35): the confirmation renders — naming the
  // Maze — while the card is still there. Nothing is deleted yet.
  await card.locator('[data-custom-action="delete"]').click()
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('h2')).toHaveText('Delete "Spiral"?')
  await expect(card).toHaveCount(1)
  let stored = await page.evaluate(() => window.localStorage.getItem('ringmaze.progress.v5') ?? '')
  expect(stored).toContain(CUSTOM_ID)

  // Cancel destroys nothing.
  await dialog.locator('[data-custom-delete-action="cancel"]').click()
  await expect(dialog).not.toBeVisible()
  await expect(card).toHaveCount(1)

  // Confirming deletes — through the app, so the store's rule (file and
  // results together) is the one that runs — and the gallery re-renders.
  await card.locator('[data-custom-action="delete"]').click()
  await expect(dialog).toBeVisible()
  await dialog.locator('[data-custom-delete-action="confirm"]').click()
  await expect(dialog).not.toBeVisible()
  await expect(card).toHaveCount(0)
  await expect(page.locator('#gallery .new-custom-card')).toBeVisible()

  // The deletion persisted: the payload keeps no trace of the id.
  stored = await page.evaluate(() => window.localStorage.getItem('ringmaze.progress.v5') ?? '')
  expect(stored).not.toContain(CUSTOM_ID)

  // And it stays deleted across a session (spec story 36): a fresh page
  // over the same device storage finds no Custom Maze.
  const second = await page.context().newPage()
  await second.goto('/')
  await expect(second.locator('#gallery .custom-card')).toHaveCount(0)
  await expect(second.locator('#gallery .custom-section .tier-name')).toHaveText('Custom Mazes')
  expect(problems).toEqual([])
})
