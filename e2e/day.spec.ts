import { expect, test, type Page } from '@playwright/test'
import { solveViaRoute } from './play-maze'
import { dayContent, playedContent } from './played-content'
import { HUD, RESULTS, centreOf, type StagePoint } from '../src/presentation/layout'
import { PROGRESS_STORAGE_KEY } from '../src/session/progress'
import { STAGE_WIDTH } from '../src/session/stage'

const { dayMazeFor } = dayContent()

/**
 * The day flows (ADR 0025, ticket #83) over the BUILT app: every date is
 * pinned with Playwright's clock API — `clock.setFixedTime` fakes only
 * `Date` (the shipped `utcClock` reads `new Date()`), leaving the timers
 * and the physics loop in real time, so the same driver the smoke suite
 * uses can play the pinned day's Maze. There is no URL date anywhere
 * (ADR 0025: tests pin dates by driving the clock) — that absence is
 * what these specs are.
 */

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

/** The gallery's Puzzle of the Day button (ADR 0025, ticket #79). */
const dayCard = (page: Page) => page.locator('#gallery [data-day-card]')
/** The gallery's lifetime total over the story's sixty (never day Stars). */
const lifetimeTotal = (page: Page) => page.locator('#gallery [data-lifetime-total]')

/** Click a stage point through the canvas's uniform scale (the layout's
 * stage is 9:16, drawn whole inside the canvas rect). */
const clickStage = async (page: Page, box: { x: number; y: number; width: number }, stage: StagePoint): Promise<void> => {
  const scale = box.width / STAGE_WIDTH
  await page.mouse.click(box.x + stage.x * scale, box.y + stage.y * scale)
}

/** The phase, the open day/index and the Results' score, through the
 * same read-only debug hooks the smoke suite uses. */
const appState = async (
  page: Page,
): Promise<{ phase: string | undefined; openDay: number | null; openIndex: number | null; stars: number; solveTimeMs: number }> =>
  page.evaluate(() => {
    const hook = window.__ringmazeDebug!
    const s = hook.getSnapshot()
    return {
      phase: hook.getPhase(),
      openDay: hook.getOpenDay(),
      openIndex: hook.getOpenIndex(),
      stars: s?.stars ?? 0,
      solveTimeMs: s?.solveTimeMs ?? 0,
    }
  })

/** The day card's visible contract: its date label and day number. */
const expectCardOffers = async (page: Page, label: string, day: number): Promise<void> => {
  await expect(dayCard(page)).toBeEnabled()
  await expect(dayCard(page).locator('[data-day-date]')).toHaveText(label)
  await expect(dayCard(page)).toHaveAttribute('data-day', String(day))
}

test('the pinned date offers its day Maze — 29 February and 1 March are both Maze 60', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  // The leap-year pair of ADR 0025's calendar: Feb 29 and the common
  // year's Mar 1 are both the ordinal day 60 — one Maze, two labels.
  // (The unit tests pin the arithmetic; this pins the wiring: the built
  // app's clock read lands on the card and on the open Maze.)
  for (const pinned of [
    { iso: '2024-02-29T12:00:00Z', label: '29 February', day: 60 },
    { iso: '2025-03-01T12:00:00Z', label: '1 March', day: 60 },
  ]) {
    await page.clock.setFixedTime(pinned.iso)
    await page.goto('/')
    await expectCardOffers(page, pinned.label, pinned.day)
    await dayCard(page).click()
    await expect.poll(async () => (await appState(page)).phase, { timeout: 5000 }).toBe('ready')
    expect((await appState(page)).openDay).toBe(pinned.day)
    expect((await appState(page)).openIndex).toBeNull()
  }

  expect(consoleErrors).toEqual([])
})

test('31 December offers Maze 365 — or the once-every-four-years Maze 366 in a leap year', async ({ page }) => {
  for (const pinned of [
    { iso: '2024-12-31T12:00:00Z', label: '31 December', day: 366 },
    { iso: '2025-12-31T12:00:00Z', label: '31 December', day: 365 },
  ]) {
    await page.clock.setFixedTime(pinned.iso)
    await page.goto('/')
    await expectCardOffers(page, pinned.label, pinned.day)
    await dayCard(page).click()
    await expect.poll(async () => (await appState(page)).openDay, { timeout: 5000 }).toBe(pinned.day)
  }
})

test('the offered Maze flips at UTC midnight; an open Attempt keeps its day', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  // Half a second before the boundary, then past it — the day boundary
  // is UTC midnight (ADR 0025), here driven on the real clock API.
  await page.clock.setFixedTime('2024-02-28T23:59:59.500Z')
  await page.goto('/')
  await expectCardOffers(page, '28 February', 59)

  await dayCard(page).click()
  await expect.poll(async () => (await appState(page)).openDay, { timeout: 5000 }).toBe(59)
  // The clock crosses midnight with the Attempt open: the open state
  // keeps the instant it was read at (ADR 0025 — the open Maze is the
  // one being played, whatever the clock does next).
  await page.clock.setFixedTime('2024-02-29T00:00:01Z')
  expect((await appState(page)).openDay).toBe(59)

  // Returning home re-reads the clock: the Gallery now offers the next
  // day's Maze under its own label.
  const canvas = page.locator('#game canvas')
  const canvasBox = (await canvas.boundingBox()) as { x: number; y: number; width: number; height: number }
  await clickStage(page, canvasBox, centreOf(HUD.back))
  await expect.poll(async () => (await appState(page)).phase, { timeout: 5000 }).toBe('gallery')
  await expectCardOffers(page, '29 February', 60)

  expect(consoleErrors).toEqual([])
})

test('the Puzzle of the Day flow: fresh install, unlock, solve, Share falls back to the clipboard', async ({ page }) => {
  test.setTimeout(240_000)
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  await page.clock.setFixedTime('2024-06-15T12:00:00Z')
  // Fresh state: no seed at all — a fresh install's empty store.
  await page.goto('/')

  // Always unlocked (ADR 0025: playable from a fresh install), with no
  // Stars before the first solve, and the story's lifetime total never
  // diluted by day solves.
  await expectCardOffers(page, '15 June', 167)
  await expect(dayCard(page).locator('[data-day-stars]')).toHaveText('')
  await expect(lifetimeTotal(page)).toHaveText(`★ 0 / ${playedContent().PLAYED_MAZES.length * 3}`)

  await dayCard(page).click()
  await expect.poll(async () => (await appState(page)).phase, { timeout: 5000 }).toBe('ready')
  expect((await appState(page)).openDay).toBe(167)
  expect((await appState(page)).openIndex).toBeNull()

  // Solve through the day Maze's checked-in Route (content, exactly as
  // the registry holds it), driven through the real pointer path.
  await solveViaRoute(page, dayMazeFor(167).route)

  // Day Results (ADR 0025): the Share stands where Next would sit — the
  // day Maze is in no Tier and has no next Maze, so the open index
  // stays null and nothing can advance past this Results.
  const uiState = async (): Promise<{ share: { visible: boolean; label: string; family: string; notice: string | null }; mazeTitle: string }> =>
    page.evaluate(() => {
      const state = window.__ringmazeDebug!.getUiState()
      return { share: state.share, mazeTitle: state.mazeTitle }
    })
  await expect.poll(async () => (await uiState()).share.visible, { timeout: 5000 }).toBe(true)
  expect((await uiState()).share.label).toBe('Share')
  // Headless Linux Chromium is the 'other' family: the Material three
  // dots, not the Apple arrow (the platform is sniffed from the UA).
  expect((await uiState()).share.family).toBe('other')
  expect((await uiState()).mazeTitle).toBe('Puzzle of the Day')
  const before = await appState(page)
  expect(before.openIndex).toBeNull()

  // Share on headless Chromium: no navigator.share, so the ADR 0022
  // clipboard fallback carries the score — and says so on the screen.
  const canvas = page.locator('#game canvas')
  const canvasBox = (await canvas.boundingBox()) as { x: number; y: number; width: number; height: number }
  await clickStage(page, canvasBox, centreOf(RESULTS.share))
  await expect.poll(async () => (await uiState()).share.notice, { timeout: 5000 }).toBe('Link copied to the clipboard.')

  // The tap shared, not advanced: the same day's solved Results.
  const after = await appState(page)
  expect(after.openDay).toBe(before.openDay)
  expect(after.phase).toBe('results')

  // The clipboard holds the ADR's sentence — day number, fixed date
  // label, this solve's Stars and Solve Time — then the plain root
  // address: no query, no fragment, no date param anywhere (ADR 0025).
  const clipboard = await page.evaluate(() => navigator.clipboard.readText())
  const expected = `Ring Maze — Puzzle of the Day #167 (15 June): ${'⭐'.repeat(before.stars)} in ${(before.solveTimeMs / 1000).toFixed(1)} s. Can you beat it?`
  expect(clipboard).toBe(`${expected} http://127.0.0.1:4173/`)
  expect(clipboard).toMatch(/⭐/)

  expect(consoleErrors).toEqual([])
})

test('Settings reset clears the day result; the day card stays unlocked', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  // A device that solved today's Puzzle of the Day for two Stars, plus
  // story progress: exactly what a reset must separate from what it
  // keeps. (Stored under the current v5 key, the shape this build uses.)
  await page.clock.setFixedTime('2024-06-15T12:00:00Z')
  await page.addInitScript(({ key, stored }) => {
    window.localStorage.setItem(key, stored)
  }, {
    key: PROGRESS_STORAGE_KEY,
    stored: JSON.stringify({
      version: 5,
      bestStars: { 'day:167': 2, 'warm-up:1': 3 },
      bestSolveTimeMs: { 'day:167': 5230, 'warm-up:1': 4210 },
      hintConfirmed: true,
      coachSeen: true,
      tierUnlocksSeen: 0,
      customs: {},
    }),
  })
  await page.goto('/')

  // The day card shows the best day solve's Stars — and none of it
  // touches the story's lifetime total.
  await expectCardOffers(page, '15 June', 167)
  await expect(dayCard(page).locator('[data-day-stars]')).toHaveText('★★☆')
  await expect(lifetimeTotal(page)).toHaveText(`★ 3 / ${playedContent().PLAYED_MAZES.length * 3}`)

  // Reset asks first, then wipes (the smoke suite's idiom) — the day
  // result clears with everything else (ADR 0025: "Settings' reset
  // clears day results").
  await page.locator('#gallery [data-gallery-menu-open]').click()
  await page.locator('[data-gallery-menu] [data-menu-action="settings"]').click()
  const sheet = page.locator('dialog.settings-sheet')
  await expect(sheet).toBeVisible()
  await sheet.locator('[data-settings-action="reset"]').click()
  await expect(sheet.locator('[data-settings-view="reset-confirm"]')).toBeVisible()
  await sheet.locator('[data-settings-action="reset-confirm"]').click()

  await expect(dayCard(page).locator('[data-day-stars]')).toHaveText('')
  // Always unlocked, even from an empty store again (ADR 0025).
  await expect(dayCard(page)).toBeEnabled()
  await expect(lifetimeTotal(page)).toHaveText(`★ 0 / ${playedContent().PLAYED_MAZES.length * 3}`)
  const progress = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? '{}'), PROGRESS_STORAGE_KEY)
  expect(progress.bestStars).toEqual({})
  expect(progress.bestSolveTimeMs).toEqual({})

  expect(consoleErrors).toEqual([])
})
