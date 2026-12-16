import { expect, test, type Locator, type Page } from '@playwright/test'
import { cloneCustomText } from '../src/session/custom-mazes'
import { loadTierMazeFile, serializeMazeFile } from '../src/content/maze-file'
import { PROGRESS_STORAGE_KEY } from '../src/session/progress'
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
  await page.addInitScript(({ stored, key }) => {
    if (window.localStorage.getItem('ringmaze.e2e.custom-seed') === null) {
      window.localStorage.setItem(key, stored)
      window.localStorage.setItem('ringmaze.e2e.custom-seed', 'planted')
    }
  }, { key: PROGRESS_STORAGE_KEY, stored: seededProgress() })
  await page.goto('/')
  return page
}

/** The same device, but the stored Custom has never verified (ticket
 * #55): imported whole, no Route and Pars yet — the Unverified card. */
const seededUnverifiedProgress = (): string => {
  const first = PLAYED_MAZES[0]!
  return JSON.stringify({
    version: 5,
    bestStars: {},
    bestSolveTimeMs: {},
    hintConfirmed: true,
    coachSeen: true,
    tierUnlocksSeen: 0,
    customs: {
      [CUSTOM_ID]: {
        fileText: cloneCustomText(serializeMazeFile(mazeFileFor(first)), CUSTOM_ID, 'Spiral'),
        route: null,
        pars: null,
      },
    },
  })
}

const pageWithUnverifiedCustom = async (page: Page): Promise<Page> => {
  await page.addInitScript(({ stored, key }) => {
    if (window.localStorage.getItem('ringmaze.e2e.custom-seed') === null) {
      window.localStorage.setItem(key, stored)
      window.localStorage.setItem('ringmaze.e2e.custom-seed', 'planted')
    }
  }, { key: PROGRESS_STORAGE_KEY, stored: seededUnverifiedProgress() })
  await page.goto('/')
  return page
}

test('the Custom section sits below every Tier section; the menu carries the authoring entries', async ({ page }) => {
  await pageWithCustom(page)

  // Six Tier sections, then the Custom section last (spec story 33 —
  // campaign progression stays the headline, the player's Mazes below).
  // The Puzzle of the Day (ADR 0025) is a section too — first, before
  // the Tiers — but not one of this test's subjects: the count and the
  // naming below are about the campaign and Custom.
  const sections = page.locator('#gallery .tier-sections > section:not(.day-section)')
  await expect(sections).toHaveCount(7)
  for (const [index, name] of ['Warm-Up', 'Traps', 'Against the Clock', 'Dense', 'Ramps', 'Black Hole'].entries()) {
    await expect(sections.nth(index).locator('.tier-name')).toHaveText(name)
  }
  const custom = page.locator('#gallery .custom-section')
  await expect(custom.locator('.tier-name')).toHaveText('Custom Mazes')

  // The menu carries the authoring entries (story 1's entry point, plus
  // Import): one obvious place, independent of whether a Custom exists.
  const menu = page.locator('[data-gallery-menu]')
  await page.locator('#gallery [data-gallery-menu-open]').click()
  await expect(menu.locator('[data-menu-action="new"]')).toHaveText('New Custom Maze')
  await expect(menu.locator('[data-menu-action="import"]')).toHaveText('Import Custom Maze')
  await page.keyboard.press('Escape')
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
  let stored = await page.evaluate((key) => window.localStorage.getItem(key) ?? '', PROGRESS_STORAGE_KEY)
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
  // Hide-empty: with the last Custom gone the section goes with it; the
  // menu stays as the authoring entry point.
  await expect(page.locator('#gallery .custom-section')).toHaveCount(0)

  // The deletion persisted: the payload keeps no trace of the id.
  stored = await page.evaluate((key) => window.localStorage.getItem(key) ?? '', PROGRESS_STORAGE_KEY)
  expect(stored).not.toContain(CUSTOM_ID)

  // And it stays deleted across a session (spec story 36): a fresh page
  // over the same device storage finds no Custom Maze.
  const second = await page.context().newPage()
  await second.goto('/')
  await expect(second.locator('#gallery .custom-card')).toHaveCount(0)
  await expect(second.locator('#gallery .custom-section')).toHaveCount(0)
  expect(problems).toEqual([])
})

/** The import dialog, addressed the way the unit suite addresses it. */
const importDialog = (page: Page): Locator => page.locator('#gallery [data-custom-import]')

/** The import dialog opens from the gallery menu (two taps). */
const openImport = async (page: Page): Promise<void> => {
  await page.locator('#gallery [data-gallery-menu-open]').click()
  await page.locator('[data-gallery-menu] [data-menu-action="import"]').click()
}

test('Share copies the Maze file text to the clipboard, and says so (story 37)', async ({ browser }) => {
  const context = await browser.newContext()
  // The real clipboard: the async API needs the permissions granted.
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const page = await pageWithCustom(await context.newPage())

  const first = PLAYED_MAZES[0]!
  const expected = cloneCustomText(serializeMazeFile(mazeFileFor(first)), CUSTOM_ID, 'Spiral')
  await page.locator('#gallery [data-custom-action="share"]').click()

  // The clipboard carries exactly the stored Maze file text — the same
  // human-readable format the played set ships, `custom` line included.
  await expect.poll(async () => page.evaluate(() => navigator.clipboard.readText())).toBe(expected)
  await expect(page.locator('#gallery [data-share-status]')).toContainText('Copied')
  await expect(page.locator('#gallery [data-share-status]')).toContainText('Spiral')
  await context.close()
})

test('the Import dialog takes a pasted Maze from parse to verified to its card (stories 38, 39)', async ({ page }) => {
  const driven = await pageWithCustom(page)
  await openImport(driven)
  const dialog = importDialog(driven)
  await expect(dialog).toBeVisible()

  // A friend's paste: a Warm-Up 1 clone under a fresh identity. Focus
  // lands on the paste field (ADR 0011).
  const file = loadTierMazeFile(serializeMazeFile(mazeFileFor(PLAYED_MAZES[0]!)))
  const paste = serializeMazeFile({ ...file, meta: { ...file.meta, customId: 'efgh5678', name: 'Arrival' } })
  await expect(dialog.locator('[data-custom-import-paste]')).toBeFocused()
  await dialog.locator('[data-custom-import-paste]').fill(paste)
  await dialog.locator('[data-custom-import-action="import"]').click()

  // The first-open verification runs (the Worker executor): it ends
  // with the verdict, and the received Maze is playable.
  const status = dialog.locator('[data-custom-import-status]')
  await expect(status).toContainText('Arrival', { timeout: 30_000 })
  await expect(status).toContainText('ready to play', { timeout: 30_000 })

  // And the Custom section grew the card — the composition announced
  // the store change, the gallery re-rendered.
  await expect(driven.locator('#gallery .custom-card').filter({ hasText: 'Arrival' })).toHaveCount(1)
  await expect(driven.locator('#gallery .custom-card')).toHaveCount(2)
})

test('a garbage paste fails as a readable parse error, storing nothing (story 42)', async ({ page }) => {
  const driven = await pageWithCustom(page)
  await openImport(driven)
  const dialog = importDialog(driven)
  await dialog.locator('[data-custom-import-paste]').fill('this is not a maze file at all\njust hostile paste')
  await dialog.locator('[data-custom-import-action="import"]').click()

  await expect(dialog.locator('[data-custom-import-status]')).toContainText('Line 1')
  await expect(dialog.locator('[data-custom-import-status]')).toContainText('not a Maze file')
  await expect(driven.locator('#gallery .custom-card')).toHaveCount(1)
})

test('a duplicate identity asks Replace or Keep both; Escape declines and stores nothing (story 43)', async ({ page }) => {
  const driven = await pageWithCustom(page)
  await openImport(driven)
  const dialog = importDialog(driven)
  const file = loadTierMazeFile(serializeMazeFile(mazeFileFor(PLAYED_MAZES[0]!)))
  await dialog.locator('[data-custom-import-paste]').fill(
    serializeMazeFile({ ...file, meta: { ...file.meta, customId: CUSTOM_ID, name: 'Round Two' } }),
  )
  await dialog.locator('[data-custom-import-action="import"]').click()

  // The decision names the collision; both choices are real buttons.
  await expect(dialog.locator('[data-custom-import-status]')).toContainText('Spiral')
  await expect(dialog.locator('[data-custom-import-action="replace"]')).toBeVisible()
  await expect(dialog.locator('[data-custom-import-action="keep-both"]')).toBeVisible()
  await expect(driven.locator('#gallery .custom-card')).toHaveCount(1)

  // Escape (the dialog's native cancel) declines the decision: nothing
  // was stored, the stored Maze keeps its name and its file.
  await driven.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await expect(driven.locator('#gallery .custom-card')).toHaveCount(1)
  await expect(driven.locator('#gallery .custom-card .maze-name')).toHaveText('Spiral')
})

test('an Unverified Custom Card is marked, and offers Verify ahead of Play (ticket #55)', async ({ page }) => {
  await pageWithUnverifiedCustom(page)

  // The one stored card, still Unverified (GLOSSARY): marked with the
  // honest term, its workbench leading with Verify — the action that
  // gates Play.
  const card = page.locator('#gallery .custom-card')
  await expect(card).toHaveCount(1)
  await expect(card).toHaveAttribute('data-custom-id', CUSTOM_ID)
  await expect(card.locator('.maze-name')).toHaveText('Spiral')
  await expect(card.locator('[data-unverified]')).toHaveText('Unverified')
  const kinds = await card
    .locator('[data-custom-action]')
    .evaluateAll((els) => els.map((el) => (el instanceof HTMLElement ? el.dataset.customAction : '')))
  expect(kinds).toEqual(['verify', 'play', 'edit', 'share', 'delete'])
  await expect(card.locator('[data-custom-action="verify"]')).toBeEnabled()
  await expect(card.locator('[data-custom-action="verify"]')).toHaveAttribute('aria-label', 'Verify Spiral')
})

test('cancel mid-verify keeps the card Unverified; Verify from the card verifies it and Play opens the Maze (ticket #55)', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  // A device that has played before (coach and Hint dialogs done), no
  // Customs yet: the journey a real importer rides.
  await page.addInitScript(({ key, stored }) => {
    window.localStorage.setItem(key, stored)
  }, { key: PROGRESS_STORAGE_KEY, stored: JSON.stringify({ version: 5, bestStars: {}, bestSolveTimeMs: {}, hintConfirmed: true, coachSeen: true, tierUnlocksSeen: 0, customs: {} }) })
  await page.goto('/')

  const dialog = importDialog(page)
  // A Dense 1 clone (index 30: warm-up, traps, against-the-clock, then
  // dense): heavy enough that its real Worker verification stays in
  // flight for seconds, so the cancel below lands mid-run
  // deterministically (Warm-Up clones verify near-instantly).
  const file = loadTierMazeFile(serializeMazeFile(mazeFileFor(PLAYED_MAZES[30]!)))
  const paste = serializeMazeFile({ ...file, meta: { ...file.meta, customId: 'p3nding1', name: 'Pending' } })

  // --- Import, cancelled mid-verify ----------------------------------
  await openImport(page)
  await dialog.locator('[data-custom-import-paste]').fill(paste)
  await dialog.locator('[data-custom-import-action="import"]').click()
  // The Cancel button itself, mid-run: its node persists across the
  // solver's progress ticks (issue #57's fix), so the click always
  // lands — the run stops, the received Maze stays stored unverified,
  // and the cancelled verdict asks for Close.
  await dialog.locator('[data-custom-import-action="cancel"]').click()
  await expect(dialog.locator('[data-custom-import-status]')).toContainText('Pending')
  await expect(dialog.locator('[data-custom-import-status]')).toContainText('unverified')
  await dialog.locator('[data-custom-import-action="close"]').click()
  await expect(dialog).not.toBeVisible()

  // The card is stored Unverified: marked, Verify ahead of Play.
  const card = page.locator('#gallery .custom-card').filter({ hasText: 'Pending' })
  await expect(card).toHaveCount(1)
  await expect(card.locator('[data-unverified]')).toHaveText('Unverified')
  await expect(card.locator('[data-custom-action]').first()).toHaveAttribute('data-custom-action', 'verify')
  const storedRoute = await page.evaluate(
    ({ key, id }) => JSON.parse(window.localStorage.getItem(key) ?? '{}').customs[id]?.route ?? null,
    { key: PROGRESS_STORAGE_KEY, id: 'p3nding1' },
  )
  expect(storedRoute).toBeNull()

  // --- Verify from the card: the first-open ladder, in the dialog ----
  await card.locator('[data-custom-action="verify"]').click()
  const status = dialog.locator('[data-custom-import-status]')
  await expect(status).toContainText('Verifying', { timeout: 30_000 })
  await expect(status).toContainText('ready to play', { timeout: 30_000 })
  await dialog.locator('[data-custom-import-action="close"]').click()
  await expect(dialog).toBeHidden()

  // Verified: marker and Verify gone, Play leads the workbench.
  await expect(card.locator('[data-unverified]')).toHaveCount(0)
  await expect(card.locator('[data-custom-action="verify"]')).toHaveCount(0)
  await expect(card.locator('[data-custom-action]').first()).toHaveAttribute('data-custom-action', 'play')

  // And the Maze plays (spec story 39): the app opens it, named as the
  // card names it.
  await card.locator('[data-custom-action="play"]').click()
  await expect.poll(async () => page.evaluate(() => window.__ringmazeDebug?.getPhase()), { timeout: 5000 }).toBe('ready')
  await expect
    .poll(async () => page.evaluate(() => window.__ringmazeDebug!.getUiState().mazeTitle))
    .toBe('Pending')

  // The verified Route landed in the store under the custom id.
  const route = await page.evaluate(
    ({ key, id }) => JSON.parse(window.localStorage.getItem(key) ?? '{}').customs[id]?.route ?? null,
    { key: PROGRESS_STORAGE_KEY, id: 'p3nding1' },
  )
  expect(route).not.toBeNull()
  expect(consoleErrors).toEqual([])
})
