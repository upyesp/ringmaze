import { expect, test, type Page } from '@playwright/test'
import { countNotTheme } from './canvas-pixels'
import { HUD, RESULTS_CARD } from '../src/presentation/layout'

/**
 * The HUD header (ticket C3, spec recommendation 3): the read-outs'
 * right cluster is one calm header with Back — right-aligned to the
 * results card's right edge (the card's margin, 24, not the screen's
 * 16) and sitting on the Back row's line, not floating above it. The
 * probe runs at Ready on Warm-Up 1, where the Solve and pace read-outs
 * both show (starPace is 3 before the first spend) and nothing else
 * draws in the header band: the maze starts far lower, the HUD buttons'
 * frames end at x 312.
 */

const phase = async (page: Page): Promise<string | undefined> =>
  page.evaluate(() => window.__ringmazeDebug!.getPhase())

const readyOnWarmUp = async (page: Page): Promise<void> => {
  await page.goto('/')
  await page.locator('#gallery .maze-card').nth(0).click()
  await expect.poll(async () => phase(page), { timeout: 5000 }).toBe('ready')
}

test('the HUD read-outs clear the card’s right margin and sit on the Back row’s line', async ({ page }) => {
  test.setTimeout(120_000)
  await readyOnWarmUp(page)

  // Right of the card's right edge nothing may ink: the cluster's
  // alignment target is the card's margin (STAGE_WIDTH - 24), not the
  // screen edge (STAGE_WIDTH - 16).
  const cardRightEdge = RESULTS_CARD.x + RESULTS_CARD.width
  const marginStrip = { x: cardRightEdge, y: 8, width: 16, height: HUD.back.height + 60 }
  await expect.poll(async () => countNotTheme(page, '--surface', marginStrip)).toBeLessThanOrEqual(2)

  // The band only the old, higher-anchored text inked (its top rows,
  // above the Back row's label band): empty once the cluster sits on
  // the Back row's line.
  const aboveRowStrip = { x: 440, y: 10, width: 100, height: 14 }
  await expect.poll(async () => countNotTheme(page, '--surface', aboveRowStrip)).toBeLessThanOrEqual(2)

  // And the cluster is really there: ink beside the Back label's own
  // band (its glyph rows), at the read-outs' right-aligned extent.
  const backRowStrip = { x: 460, y: 34, width: 76, height: 20 }
  await expect.poll(async () => countNotTheme(page, '--surface', backRowStrip)).toBeGreaterThanOrEqual(8)
})
