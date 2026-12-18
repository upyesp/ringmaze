import { expect, test, type Page } from '@playwright/test'
import { solveViaRoute } from './play-maze'
import { playedContent } from './played-content'
import { countNotTheme } from './canvas-pixels'
import { HUD, HUD_READOUTS, onStage } from '../src/presentation/layout'
import { PROGRESS_STORAGE_KEY } from '../src/session/progress'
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
 * visibility — ready, RUNNING, and the solved Results — and the best
 * line's exact text — pictorial stars, the Stars row's own rendering —
 * come through the same read-only hook the smoke suite uses. The
 * strips' stage-space values derive from the layout's HUD_READOUTS, so
 * probe and drawing cannot drift apart.
 */

/** The two read-outs' strips: right-anchored lines at the stage's top
 * right, over plain background — any ink there is a drawn read-out.
 * Their stage-space values derive from the layout's HUD_READOUTS (the
 * placement's one home), each strip running from 34 units above its
 * line's centre down to the centre, and out past the shared right edge
 * toward the stage's edge. (The Maze, the card and the celebration all
 * sit below y 240.) */
const solveTimeStrip = { x: HUD_READOUTS.rightEdge - 156, y: HUD_READOUTS.lineYs[0] - 34, width: 168, height: 34 }
const starPaceStrip = { x: HUD_READOUTS.rightEdge - 110, y: HUD_READOUTS.lineYs[1] - 34, width: 126, height: 34 }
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

/** Seed solved progress for the first `through` Mazes (0-based,
 * exclusive), so the next one Unlocks (GLOSSARY: Unlock), with the
 * coach already seen. The glossary capture's seed, kept apart here so
 * this spec's journeys can open past the first Maze. */
const seedProgress = async (page: Page, through: number): Promise<void> => {
  const played = playedContent().playedMazes()
  const bestStars: Record<string, number> = {}
  const bestSolveTimeMs: Record<string, number> = {}
  for (let i = 0; i < through; i++) {
    const key = `${played[i]!.curated.tier}:${played[i]!.curated.number}`
    bestStars[key] = 3
    bestSolveTimeMs[key] = 10_000 + i * 100
  }
  await page.evaluate(
    ({ key, payload }) => {
      window.localStorage.setItem(key, JSON.stringify({ version: 6, coachSeen: true, customs: {}, ...payload }))
    },
    { key: PROGRESS_STORAGE_KEY, payload: { bestStars, bestSolveTimeMs } },
  )
}

const canvasBox = async (page: Page): Promise<{ x: number; y: number; width: number }> =>
  (await page.locator('#game canvas').boundingBox()) as { x: number; y: number; width: number }

const drawnSpoutPoint = async (page: Page): Promise<{ x: number; y: number }> => {
  const box = await canvasBox(page)
  const scale = box.width / STAGE_WIDTH
  const spout = await page.evaluate(() => window.__ringmazeDebug!.getSnapshot()!.maze.spout)
  return { x: box.x + onStage(spout).x * scale, y: box.y + onStage(spout).y * scale }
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

test('the read-outs stand while an Attempt is RUNNING (the ticket’s running state)', async ({ page }) => {
  test.setTimeout(240_000)
  // Warm-Up 7 needs no turn to release: its Entry Gate sits under the
  // Spout at the Rings' frozen angle, so a tap on the Spout starts the
  // Attempt and the Ball rolls unattended — RUNNING with nothing
  // pressed, the state the ticket's acceptance names.
  await page.goto('/')
  await seedProgress(page, 6)
  await page.reload()
  await page.locator('#gallery .maze-card').nth(6).click()
  await expect.poll(async () => phase(page)).toBe('ready')
  await expect
    .poll(async () => page.evaluate(() => window.__ringmazeDebug!.getSnapshot()?.spoutReady ?? false))
    .toBe(true)

  // Release through the Spout's drawn position (the layout's onStage
  // offset), the way the smoke suite aims it.
  const spout = await drawnSpoutPoint(page)
  await page.mouse.click(spout.x, spout.y)
  await expect.poll(async () => phase(page), { timeout: 5000 }).toBe('running')

  // Mid-run the hook reports both read-outs standing…
  expect(await hudState(page)).toEqual({ solveTimeVisible: true, starPaceVisible: true, best: '' })
  // …and the pixels agree: both lines carry ink over plain background.
  await expect.poll(async () => countNotTheme(page, '--bg', solveTimeStrip)).toBeGreaterThanOrEqual(20)
  await expect.poll(async () => countNotTheme(page, '--bg', starPaceStrip)).toBeGreaterThanOrEqual(10)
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
