import { expect, test, type Page } from '@playwright/test'
import { solveViaRoute } from './play-maze'
import { dayContent, playedContent } from './played-content'
import { clickStage } from './click-stage'
import { countNotTheme } from './canvas-pixels'
import { RESULTS, centreOf } from '../src/presentation/layout'

const { dayMazeFor } = dayContent()
const { PLAYED_MAZES, routeFor } = playedContent()

/**
 * The day Results' button row mirrors the card (ADR 0025 amendments,
 * 2026-12-16): Share and Replay only, spanning the card — Share in the
 * left slot it has always sat in, Replay right-aligned to the card's
 * inner right edge (ticket #92); the Gallery button stays with the
 * story and Custom solves, whose row is Next/Replay/Gallery. On a day
 * solve the rightmost slot is the mirrored Replay's — the slot Gallery
 * uses on a story Results — so the slot's frame pixels cannot tell the
 * two buttons apart: the frames are asserted in pixels, the slot's
 * gesture in the tap.
 */

const dayCard = (page: Page) => page.locator('#gallery [data-day-card]')
const phase = async (page: Page): Promise<string | undefined> =>
  page.evaluate(() => window.__ringmazeDebug!.getPhase())

/** The rightmost slot's frame strip: its left border, just inside the
 * hit area. The card fill is uniform, so a drawn button shows at once.
 * On a story Results the frame there is Gallery's; on a day Results it
 * is the mirrored Replay's (the two never coexist). */
const galleryFrameStrip = { x: RESULTS.gallery.x + 4, y: RESULTS.gallery.y + 34, width: 8, height: 20 }

/** The middle slot's frame strip: Replay's on a story Results, empty on
 * a day Results once Replay has right-aligned. */
const middleSlotStrip = { x: RESULTS.replay.x + 4, y: RESULTS.replay.y + 34, width: 8, height: 20 }

/** The Share's frame strip, just inside its hit area's left border. */
const shareFrameStrip = { x: RESULTS.share.x + 4, y: RESULTS.share.y + 34, width: 8, height: 20 }

const solvedDay = async (page: Page): Promise<void> => {
  await page.clock.setFixedTime('2024-06-15T12:00:00Z')
  await page.goto('/')
  await dayCard(page).click()
  await solveViaRoute(page, dayMazeFor(167).route)
  await expect.poll(async () => phase(page), { timeout: 5000 }).toBe('results')
}

test('the day Results row mirrors the card: Share left, Replay right, no Gallery', async ({ page }) => {
  test.setTimeout(240_000)
  await solvedDay(page)

  // The mirrored row (ticket #92): Share's frame left, the rightmost
  // slot's frame present (the mirrored Replay's — pixels cannot tell it
  // from a Gallery frame, the tap below proves which), and Replay's old
  // middle slot empty.
  await expect.poll(async () => countNotTheme(page, '--surface', shareFrameStrip)).toBeGreaterThanOrEqual(8)
  await expect.poll(async () => countNotTheme(page, '--surface', galleryFrameStrip)).toBeGreaterThanOrEqual(8)
  await expect.poll(async () => countNotTheme(page, '--surface', middleSlotStrip)).toBeLessThanOrEqual(2)

  // The rightmost slot's gesture is the mirrored Replay's: tapping it
  // restarts the day Maze — not Gallery's navigation, and not the dead
  // tap the pre-mirror row had.
  const canvas = page.locator('#game canvas')
  const canvasBox = (await canvas.boundingBox()) as { x: number; y: number; width: number }
  await clickStage(page, canvasBox, centreOf(RESULTS.gallery))
  await expect
    .poll(async () => {
      const p = await phase(page)
      return p === 'ready' || p === 'running'
    }, { timeout: 5000 })
    .toBe(true)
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
