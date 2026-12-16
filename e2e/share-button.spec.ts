import { expect, test, type Page } from '@playwright/test'
import { solveViaRoute } from './play-maze'
import { dayContent } from './played-content'
import { clickStage } from './click-stage'
import { countNotTheme } from './canvas-pixels'
import { RESULTS, TEXT_FONT_FAMILY, TEXT_FONT_SIZE, centreOf, frameOf, shareGlyphGroupLayout } from '../src/presentation/layout'

const { dayMazeFor } = dayContent()

/**
 * The Share button's visible contract and its native path, over the
 * BUILT app. The glyph and frame are canvas drawings inside the results
 * card's rect, so their regression can only be caught in pixels: a
 * drawing order that paints the card's surface fill over them renders
 * the hook's `share.family` just the same. The native path is driven
 * with an injected `navigator.share` — headless Chromium ships none, so
 * the fallback tests the regular suite sees never exercise it.
 */

const dayCard = (page: Page) => page.locator('#gallery [data-day-card]')

/** The phase, the open day and the Results' score, through the same
 * read-only debug hooks the smoke suite uses. */
const appState = async (
  page: Page,
): Promise<{ phase: string | undefined; openDay: number | null; stars: number; solveTimeMs: number }> =>
  page.evaluate(() => {
    const hook = window.__ringmazeDebug!
    const s = hook.getSnapshot()
    return { phase: hook.getPhase(), openDay: hook.getOpenDay(), stars: s?.stars ?? 0, solveTimeMs: s?.solveTimeMs ?? 0 }
  })

const uiShare = async (
  page: Page,
): Promise<{ visible: boolean; family: string; notice: string | null; sheet: boolean | null; sheetError: string | null }> =>
  page.evaluate(() => window.__ringmazeDebug!.getUiState().share)

/** The share sheet, injected where headless Chromium has none: it
 * records every call and resolves (or refuses with NotAllowedError, as
 * a denying device would). The clipboard is recorded too. */
const injectShare = (page: Page, behaviour: 'resolve' | 'refuse'): void => {
  void page.addInitScript(
    ({ behaviour }) => {
      const calls: { kind: string; text?: string; url?: string }[] = []
      ;(window as unknown as Record<string, unknown>).__shareCalls = calls
      const share = (data: ShareData): Promise<void> => {
        if (behaviour === 'refuse') {
          calls.push({ kind: 'refused' })
          return Promise.reject(new DOMException('denied', 'NotAllowedError'))
        }
        calls.push({ kind: 'sheet', text: data.text, url: data.url })
        return Promise.resolve()
      }
      Object.defineProperty(navigator, 'share', { configurable: true, value: share })
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (t: string) => {
            calls.push({ kind: 'clipboard', text: t })
            return Promise.resolve()
          },
          readText: () => Promise.resolve(''),
        },
      })
    },
    { behaviour },
  )
}

const shareCalls = async (page: Page): Promise<{ kind: string; text?: string; url?: string }[]> =>
  page.evaluate(() => (window as unknown as { __shareCalls: { kind: string; text?: string; url?: string }[] }).__shareCalls)

/** Solve the pinned day's Maze and wait for the Share to stand. */
const solveDay = async (page: Page): Promise<void> => {
  await page.clock.setFixedTime('2024-06-15T12:00:00Z')
  await page.goto('/')
  await dayCard(page).click()
  await solveViaRoute(page, dayMazeFor(167).route)
  await expect.poll(async () => (await uiShare(page)).visible, { timeout: 5000 }).toBe(true)
}

/** A canvas box and a stage rect → the screenshot clip that covers it
 * (now the shared pixel probe; see canvas-pixels.ts). */
const countNotSurface = async (page: Page, rect: { x: number; y: number; width: number; height: number }): Promise<number> =>
  countNotTheme(page, '--surface', rect)

test('the solved day Results paint the Share frame and glyph above the card', async ({ page }) => {
  test.setTimeout(240_000)
  await solveDay(page)

  // The frame's left border, inside the button's hit area: the outline
  // a player aims at, drawn by the same pass as Replay's and Gallery's.
  const frameStrip = { x: RESULTS.share.x + 4, y: RESULTS.share.y + 34, width: 8, height: 20 }
  // The glyph's strip follows the centred group (ticket #94): the scene
  // lays glyph + gap + label out from the frame's centre by
  // shareGlyphGroupLayout, reading the label's live drawn width; the
  // probe measures the same string the same canvas way — the font from
  // the layout's TEXT_FONT_FAMILY/TEXT_FONT_SIZE (the exact string
  // Phaser builds for the label's style), passed into the page as an
  // argument — so probe and drawing cannot drift apart, and the band
  // tracks the group centre: a drift back to the frame's left edge
  // starves it of ink.
  const font = `${TEXT_FONT_SIZE}px ${TEXT_FONT_FAMILY}`
  const labelWidth = await page.evaluate((fontString) => {
    const context = document.createElement('canvas').getContext('2d')
    if (context === null) throw new Error('no 2d context')
    context.font = fontString
    return context.measureText('Share').width
  }, font)
  const group = shareGlyphGroupLayout(centreOf(frameOf(RESULTS.share)).x, labelWidth)
  const glyphStrip = { x: group.glyphCentreX - 14, y: RESULTS.share.y + 16, width: 28, height: 48 }

  await expect.poll(async () => countNotSurface(page, frameStrip)).toBeGreaterThanOrEqual(8)
  await expect.poll(async () => countNotSurface(page, glyphStrip)).toBeGreaterThanOrEqual(20)
})

test('the tap hands the score to the device share sheet when the context offers one', async ({ page }) => {
  test.setTimeout(240_000)
  injectShare(page, 'resolve')
  await solveDay(page)

  const canvas = page.locator('#game canvas')
  const canvasBox = (await canvas.boundingBox()) as { x: number; y: number; width: number }
  await clickStage(page, canvasBox, centreOf(RESULTS.share))

  await expect.poll(async () => (await shareCalls(page)).length).toBeGreaterThan(0)
  const state = await appState(page)
  const calls = await shareCalls(page)
  expect(calls[0]!.kind).toBe('sheet')
  expect(calls[0]!.text).toBe(
    `Ring Maze — Puzzle of the Day #167 (15 June): ${'⭐'.repeat(state.stars)} in ${(state.solveTimeMs / 1000).toFixed(1)}s. Can you beat it?`,
  )
  expect(calls[0]!.url).toBe('http://127.0.0.1:4173/')
  // The sheet is its own feedback: no clipboard rode in behind it and
  // the screen stays quiet.
  expect((await shareCalls(page)).some((c) => c.kind === 'clipboard')).toBe(false)
  expect((await uiShare(page)).notice).toBeNull()
  expect((await uiShare(page)).sheet).toBe(true)
  expect((await uiShare(page)).sheetError).toBeNull()
})

test('a refused sheet falls back to the clipboard, and the diagnostics say why', async ({ page }) => {
  test.setTimeout(240_000)
  injectShare(page, 'refuse')
  await solveDay(page)

  const canvas = page.locator('#game canvas')
  const canvasBox = (await canvas.boundingBox()) as { x: number; y: number; width: number }
  await clickStage(page, canvasBox, centreOf(RESULTS.share))

  await expect.poll(async () => (await uiShare(page)).notice).toBe('Link copied to the clipboard.')
  expect((await shareCalls(page)).some((c) => c.kind === 'refused')).toBe(true)
  expect((await shareCalls(page)).some((c) => c.kind === 'clipboard')).toBe(true)
  expect((await uiShare(page)).sheet).toBe(true)
  expect((await uiShare(page)).sheetError).toBe('NotAllowedError')
})

test('with no sheet at all, the diagnostics say the clipboard was the only path', async ({ page }) => {
  test.setTimeout(240_000)
  await solveDay(page)

  const canvas = page.locator('#game canvas')
  const canvasBox = (await canvas.boundingBox()) as { x: number; y: number; width: number }
  await clickStage(page, canvasBox, centreOf(RESULTS.share))

  await expect.poll(async () => (await uiShare(page)).notice).toBe('Link copied to the clipboard.')
  expect((await uiShare(page)).sheet).toBe(false)
  expect((await uiShare(page)).sheetError).toBeNull()
})
