import { expect, test, type Page } from '@playwright/test'
import { solveViaRoute } from './play-maze'
import { dayContent, playedContent } from './played-content'
import { clickStage } from './click-stage'
import { countNotTheme } from './canvas-pixels'
import { RESULTS, centreOf } from '../src/presentation/layout'

const { dayMazeFor } = dayContent()
const { PLAYED_MAZES, routeFor } = playedContent()

/**
 * The day Results' button row (the owner's call, 2026-12-16): Share and
 * Replay only — the Gallery button stays with the story and Custom
 * solves, where the row is Next/Replay/Gallery. The Gallery's absence
 * is asserted in pixels and in the tap: the frame must be gone from
 * its slot and the slot must not navigate, because a drawn-over or
 * dead button reads fine in the debug hook.
 */

const dayCard = (page: Page) => page.locator('#gallery [data-day-card]')
const phase = async (page: Page): Promise<string | undefined> =>
  page.evaluate(() => window.__ringmazeDebug!.getPhase())

/** The Gallery button's frame strip: its left border, just inside the
 * hit area. The card fill is uniform, so a drawn button shows at once. */
const galleryFrameStrip = { x: RESULTS.gallery.x + 4, y: RESULTS.gallery.y + 34, width: 8, height: 20 }

const solvedDay = async (page: Page): Promise<void> => {
  await page.clock.setFixedTime('2024-06-15T12:00:00Z')
  await page.goto('/')
  await dayCard(page).click()
  await solveViaRoute(page, dayMazeFor(167).route)
  await expect.poll(async () => phase(page), { timeout: 5000 }).toBe('results')
}

test('day Results leave the Gallery out of the button row', async ({ page }) => {
  test.setTimeout(240_000)
  await solvedDay(page)

  await expect.poll(async () => countNotTheme(page, '--surface', galleryFrameStrip)).toBeLessThanOrEqual(2)

  // The dead slot owns no gesture either: tapping where Gallery sat on
  // a story Results keeps the day Results open.
  const canvas = page.locator('#game canvas')
  const canvasBox = (await canvas.boundingBox()) as { x: number; y: number; width: number }
  await clickStage(page, canvasBox, centreOf(RESULTS.gallery))
  await page.waitForTimeout(400)
  expect(await phase(page)).toBe('results')
})

test('a story solve keeps the Gallery button in the row', async ({ page }) => {
  test.setTimeout(240_000)
  await page.goto('/')
  await page.locator('#gallery .maze-card').nth(0).click()
  await solveViaRoute(page, routeFor(PLAYED_MAZES[0]!))
  await expect.poll(async () => phase(page), { timeout: 5000 }).toBe('results')

  await expect.poll(async () => countNotTheme(page, '--surface', galleryFrameStrip)).toBeGreaterThanOrEqual(8)

  const canvas = page.locator('#game canvas')
  const canvasBox = (await canvas.boundingBox()) as { x: number; y: number; width: number }
  await clickStage(page, canvasBox, centreOf(RESULTS.gallery))
  await expect.poll(async () => phase(page), { timeout: 5000 }).toBe('gallery')
})
