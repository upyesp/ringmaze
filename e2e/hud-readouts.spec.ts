import { expect, test, type Page } from '@playwright/test'
import { solveViaRoute } from './play-maze'
import { playedContent } from './played-content'
import { countNotTheme } from './canvas-pixels'
import { HUD } from '../src/presentation/layout'
import { STAGE_WIDTH } from '../src/session/stage'

const { PLAYED_MAZES, routeFor } = playedContent()

/**
 * The HUD read-outs against the results card (ticket #91): a solved
 * Results is the single source of truth — its card already shows the
 * time and the Stars — so the frozen "Solve" and "★ pace" read-outs
 * leave the screen while Back keeps its place; the Timer's own rules
 * (timed Mazes) are untouched, and the failed-Attempt pace hiding
 * stays. The hiding is pinned in pixels over the built app (a stale
 * drawn read-out reads fine in the debug hook); the read-outs' drawn
 * visibility and the best line's exact text — pictorial stars, the
 * Stars row's own rendering — come through the same read-only hook the
 * smoke suite uses.
 */

/** The two read-outs' strips: right-anchored lines at the stage's top
 * right, over plain background — any ink there is a drawn read-out.
 * (The Maze, the card and the celebration all sit below y 240.) */
const solveTimeStrip = { x: STAGE_WIDTH - 180, y: 14, width: 168, height: 34 }
const starPaceStrip = { x: STAGE_WIDTH - 134, y: 54, width: 126, height: 34 }
/** Back's frame strip: its left border, just inside the hit area — the
 * read-outs must leave, the button must stay. */
const backFrameStrip = { x: HUD.back.x + 4, y: HUD.back.y + 34, width: 8, height: 20 }

const phase = async (page: Page): Promise<string | undefined> =>
  page.evaluate(() => window.__ringmazeDebug!.getPhase())

/** The read-outs' drawn visibility and the best line's text, as the
 * scene holds them. */
const hudState = async (
  page: Page,
): Promise<{ solveTimeVisible: boolean; starPaceVisible: boolean; best: string }> =>
  page.evaluate(() => {
    const results = window.__ringmazeDebug!.getUiState().results
    return { solveTimeVisible: results.solveTimeVisible, starPaceVisible: results.starPaceVisible, best: results.best }
  })

const solvedStory = async (page: Page): Promise<void> => {
  await page.goto('/')
  await page.locator('#gallery .maze-card').nth(0).click()
  await solveViaRoute(page, routeFor(PLAYED_MAZES[0]!))
  await expect.poll(async () => phase(page), { timeout: 5000 }).toBe('results')
}

test('the read-outs stand while the Maze is ready', async ({ page }) => {
  test.setTimeout(240_000)
  await page.goto('/')
  await page.locator('#gallery .maze-card').nth(0).click()
  await expect.poll(async () => phase(page)).toBe('ready')

  await expect.poll(async () => countNotTheme(page, '--bg', solveTimeStrip)).toBeGreaterThanOrEqual(20)
  await expect.poll(async () => countNotTheme(page, '--bg', starPaceStrip)).toBeGreaterThanOrEqual(10)
  expect(await hudState(page)).toEqual({ solveTimeVisible: true, starPaceVisible: true, best: '' })
})

test('the solved Results hide the solve-time and star-pace read-outs; Back stays', async ({ page }) => {
  test.setTimeout(240_000)
  await solvedStory(page)

  // Pixels first: nothing of either read-out left on the screen.
  await expect.poll(async () => countNotTheme(page, '--bg', solveTimeStrip)).toBeLessThanOrEqual(2)
  await expect.poll(async () => countNotTheme(page, '--bg', starPaceStrip)).toBeLessThanOrEqual(2)
  // The hook agrees, and Back's frame is still drawn in pixels.
  expect(await hudState(page)).toEqual(
    expect.objectContaining({ solveTimeVisible: false, starPaceVisible: false }),
  )
  await expect.poll(async () => countNotTheme(page, '--bg', backFrameStrip)).toBeGreaterThanOrEqual(8)
})

test('the best line reads in pictorial stars — the count the card shows', async ({ page }) => {
  test.setTimeout(240_000)
  await solvedStory(page)

  const best = (await hudState(page)).best
  // `<N Hints> · Best ★★★ · 4.3 s`: three glyphs (hollow for a
  // shortfall), then the best time — never the numeric `Best ★ 3`.
  expect(best).toMatch(/^\d+ Hints? · Best [★☆]{3} · \d+(\.\d)? s$/)
  const stars = (await page.evaluate(() => window.__ringmazeDebug!.getSnapshot()?.stars ?? 0)) as number
  expect((best.match(/★/g) ?? []).length).toBe(stars)
})
