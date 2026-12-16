import { expect, test, type Page } from '@playwright/test'
import { solveViaRoute } from './play-maze'
import { dayContent } from './played-content'
import { countNotTheme } from './canvas-pixels'
import { MAZE_TITLE_POINT, MAZE_TITLE_FONT_SIZE, RESULTS_CARD } from '../src/presentation/layout'
import { STAGE_WIDTH } from '../src/session/stage'

/**
 * The play column's vertical rhythm (ticket #96, spec recommendation 5):
 * the Maze's lowest ink — a Paddle tip at its 240-unit reach, or the
 * rim's own 222.5 — used to graze the results card's top border (a
 * 3.5-unit numerical gap that antialiasing closes on a phone), while a
 * dead band sat between the header block and the Maze's top. The Maze
 * is drawn higher so the column reads evenly: nothing within a
 * breathing band above the card's border, and the Spout — the Maze's
 * highest fixed ink — pulled up into the band the dead space owned.
 */

const { dayMazeFor } = dayContent()

const phase = async (page: Page): Promise<string | undefined> =>
  page.evaluate(() => window.__ringmazeDebug!.getPhase())

const solvedDay = async (page: Page): Promise<void> => {
  await page.clock.setFixedTime('2024-06-15T12:00:00Z')
  await page.goto('/')
  await page.locator('#gallery [data-day-card]').click()
  await solveViaRoute(page, dayMazeFor(167).route)
  await expect.poll(async () => phase(page), { timeout: 5000 }).toBe('results')
}

/** The breathing band: the stage strip directly above the card's top
 * border, as tall as the gap the layout module promises. Maze ink in
 * here is what Pete's screenshot showed — a rim arc or Paddle tip
 * merging with the border. The Share notice never draws here unasked
 * (it shows only after tapping Share), and the card's own border
 * starts below the band. */
const breathingBand = { x: RESULTS_CARD.x + 2, y: RESULTS_CARD.y - 24, width: RESULTS_CARD.width - 4, height: 24 }

/** The dead band the old layout left between the header block (the
 * Maze's name ends ≈ MAZE_TITLE_POINT.y + one line box) and the Maze's
 * top: over the Maze's centre nothing but the Spout and its tail can
 * ever draw. Pulled up, the Spout inks this band; the old offset left
 * it empty. */
const centreX = STAGE_WIDTH / 2
const titleBottom = MAZE_TITLE_POINT.y + MAZE_TITLE_FONT_SIZE * 1.3
const deadBand = { x: centreX - 20, y: titleBottom + 30, width: 40, height: 16 }

test('no maze ink grazes the results card’s top border on a day Results', async ({ page }) => {
  test.setTimeout(240_000)
  await solvedDay(page)

  await expect.poll(async () => countNotTheme(page, '--bg', breathingBand), {
    timeout: 5000,
  }).toBeLessThanOrEqual(2)
})

test('the Maze’s column starts high enough to close the dead band above it', async ({ page }) => {
  test.setTimeout(240_000)
  await solvedDay(page)

  await expect.poll(async () => countNotTheme(page, '--bg', deadBand), {
    timeout: 5000,
  }).toBeGreaterThanOrEqual(8)
})
