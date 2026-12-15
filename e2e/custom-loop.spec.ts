import { expect, test, type Page } from '@playwright/test'
import { loadMazeFile, radiansToDegrees, serializeMazeFile } from '../src/content/maze-file'
import { RESULTS, centreOf } from '../src/presentation/layout'
import { PROGRESS_STORAGE_KEY } from '../src/session/progress'
import { STAGE_WIDTH } from '../src/session/stage'
import { playedContent } from './played-content'
import { solveViaRoute } from './play-maze'
import type { StagePoint } from '../src/presentation/layout'

const { PLAYED_MAZES } = playedContent()

/**
 * The full Custom Maze loop, end to end on the built app (ADR 0022; spec
 * #41 Testing Decisions, device seam; ticket #52): author from a Template,
 * edit a part, save through the real Solver, play the custom to its
 * Results, share its file text, import it back as a duplicate, Replace,
 * and play again. Along the whole journey the played set stays exactly
 * as it was — the lifetime total counts only played Mazes, no played
 * unlock moves, and the custom's results land on its own Card alone.
 *
 * The Template is Warm-Up 1 and the edit moves one rim Gate a few whole
 * degrees: lightly tweaked, so the Solver verifies near-instantly and no
 * e2e ever waits out a budget (the ladder lives at the Session seam,
 * unit-tested with injected clocks). The solve itself replays the
 * verified Route through the real pointer path (e2e/play-maze.ts, the
 * browser twin of the headless route driver).
 *
 * User-visible assertions only: DOM (gallery, editor, dialogs) and the
 * canvas screens through the same read-only debug hooks the smoke suite
 * uses. Storage reads seed the device and hold Share/Import to their
 * contract — never a white-box check of internals.
 */

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

/** Click a stage point through the canvas's uniform scale (the layout's
 * stage is 9:16, drawn whole inside the canvas rect). */
const clickStage = async (page: Page, box: { x: number; y: number; width: number }, stage: StagePoint): Promise<void> => {
  const scale = box.width / STAGE_WIDTH
  await page.mouse.click(box.x + stage.x * scale, box.y + stage.y * scale)
}

test('the full Custom Maze loop: author, verify, play, share, import, replace, replay', async ({ page }) => {
  test.setTimeout(420_000)
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  // A device that has played before (the coach and the Hint dialog are
  // done), with no Customs yet: the loop starts from the Gallery a real
  // author starts from. The played set is untouched baseline: Maze 1
  // open, Maze 2 locked, nothing earned.
  await page.addInitScript(({ key, stored }) => {
    window.localStorage.setItem(key, stored)
  }, { key: PROGRESS_STORAGE_KEY, stored: JSON.stringify({ version: 5, bestStars: {}, bestSolveTimeMs: {}, hintConfirmed: true, coachSeen: true, tierUnlocksSeen: 0, customs: {} }) })
  await page.goto('/')

  const lifetimeTotal = page.locator('#gallery [data-lifetime-total]')
  const playedCards = page.locator('#gallery .maze-card')
  const customCard = page.locator('#gallery .custom-card').filter({ hasText: 'Loop Test' })
  const guardPlayedSet = async (): Promise<void> => {
    // The lifetime total stays the played set's (story 31): authoring and
    // playing customs cannot dilute it.
    await expect(lifetimeTotal).toHaveText(`★ 0 / ${PLAYED_MAZES.length * 3}`)
    // No played Maze shows a Star or moves an unlock because of anything
    // the loop did (stories 6, 29–30: customs keep their own record).
    await expect(playedCards.nth(0).locator('.maze-stars')).toHaveText('☆☆☆')
    await expect(playedCards.nth(0).locator('.maze-best')).toHaveText('best —')
    await expect(playedCards.nth(1)).toBeDisabled()
  }
  await expect(playedCards).toHaveCount(PLAYED_MAZES.length)
  await page.locator('#gallery [data-gallery-menu-open]').click()
  const newItem = page.locator('[data-gallery-menu] [data-menu-action="new"]')
  await expect(newItem).toBeVisible()
  await expect(page.locator('#gallery .custom-card')).toHaveCount(0)
  await guardPlayedSet()

  // --- Author: New Custom Maze → Template picker → Warm-Up 1 -----------
  await newItem.click()
  await expect(page.locator('#editor .editor-templates')).toBeVisible()
  await page.locator('#editor .editor-template[data-template-id="warm-up:1"]').click()
  await expect(page.locator('#editor [data-editor-board]')).toBeVisible()

  // The clone defaults to the store's next free name, never the
  // Template's (stories 19–20); naming is the author's to change (18).
  const name = page.locator('#editor [data-editor-name]')
  await expect(name).toHaveValue('Custom 1')

  // --- Edit one part: a drag lands whole-degree ------------------------
  // Warm-Up 1's rim Gates serialize first: index 1 is the one at 93°.
  // Drag it a few degrees round the clock: target screen angle 0.2618 rad
  // is file degree 105 (the file's 12-o'clock convention), and no whole
  // degree sits exactly under the pointer's arc, so the snap must round.
  const target = 0.2618
  const landed = await page.evaluate(
    ({ targetAngle }) => {
      const svg = document.querySelector('#editor svg[data-editor-board]')
      if (!(svg instanceof SVGSVGElement)) throw new Error('no board svg')
      const view = svg.viewBox.baseVal
      const rect = svg.getBoundingClientRect()
      const toPage = (x: number, y: number): { x: number; y: number } => ({
        x: rect.left + ((x - view.x) / view.width) * rect.width,
        y: rect.top + ((y - view.y) / view.height) * rect.height,
      })
      const marker = document.querySelector('#editor .editor-marker[data-part-kind="gate"][data-part-index="1"]')
      if (!(marker instanceof SVGCircleElement)) throw new Error('no gate marker')
      const cx = Number(marker.getAttribute('cx'))
      const cy = Number(marker.getAttribute('cy'))
      const radius = Math.hypot(cx - (view.x + view.width / 2), cy - (view.y + view.height / 2))
      const centreX = view.x + view.width / 2
      const centreY = view.y + view.height / 2
      return {
        start: toPage(cx, cy),
        end: toPage(centreX + radius * Math.cos(targetAngle), centreY + radius * Math.sin(targetAngle)),
      }
    },
    { targetAngle: target },
  )
  await page.mouse.move(landed.start.x, landed.start.y)
  await page.mouse.down()
  await page.mouse.move(landed.end.x, landed.end.y, { steps: 10 })
  await page.mouse.up()

  // The gate landed on the whole degree under the pointer (story 14),
  // and the editor's file text is still a file the game can load, byte
  // for byte (ADR 0020 — the file is the truth).
  const draft = await page.evaluate(() => window.__ringmazeDebug!.getEditorState())
  expect(draft.fileText).not.toBeNull()
  const draftFile = loadMazeFile(draft.fileText!)
  expect(serializeMazeFile(draftFile)).toBe(draft.fileText)
  const rimIndex = draftFile.content.gates.findIndex((gate) => gate.wall === 'rim' && gate.degree !== 0 && gate.degree !== 314)
  expect(draftFile.content.gates[rimIndex]!.degree).toBe(radiansToDegrees(target))

  // --- Name it, Save — "Verifying…" — verified -------------------------
  await name.fill('Loop Test')
  await name.press('Tab')
  await page.locator('#editor [data-editor-action="save"]').click()
  const saveDialog = page.locator('#editor [data-editor-save]')
  await expect(saveDialog).toBeVisible()
  // The Solver runs ("Verifying…"), cancelable while it works (22–23);
  // a lightly tweaked Warm-Up verifies in moments, so the verdict lands
  // without ever exercising the budget ladder here.
  await expect(page.locator('#editor [data-editor-save-state="verifying"]')).toBeVisible()
  await expect(page.locator('#editor [data-editor-save-action="cancel"]')).toBeEnabled()

  // The verified verdict closes the editor: back at the gallery, the
  // new Card carries the Maze name.
  await expect(page.locator('#editor')).toBeHidden({ timeout: 60_000 })
  await expect(customCard).toHaveCount(1)
  await expect(customCard.locator('.maze-name')).toHaveText('Loop Test')
  await guardPlayedSet()

  // Stored under its own minted identity, with a verified Route and Pars
  // — playing it will be instant (stories 21, 26).
  const stored = async (): Promise<{ id: string; fileText: string; best: number | null }> =>
    page.evaluate((storageKey) => {
      const payload = JSON.parse(window.localStorage.getItem(storageKey) ?? '{}')
      const customs = payload.customs ?? {}
      const id = Object.keys(customs)[0]!
      return { id, fileText: customs[id]!.fileText, best: payload.bestSolveTimeMs[id] ?? null }
    }, PROGRESS_STORAGE_KEY)
  const { id: customId, fileText, best: bestBefore } = await stored()
  expect(customId).toMatch(/^[a-z0-9]{6,16}$/)
  const route = await page.evaluate(
    ({ storageKey, id }) => JSON.parse(window.localStorage.getItem(storageKey) ?? '{}').customs[id]!.route,
    { storageKey: PROGRESS_STORAGE_KEY, id: customId },
  )

  // --- Play the custom: its file, its name, its own results -----------
  await customCard.locator('[data-custom-action="play"]').click()
  await expect.poll(async () => page.evaluate(() => window.__ringmazeDebug?.getPhase()), { timeout: 5000 }).toBe('ready')
  // The open Maze is the custom: named as its Card names it (story 15 —
  // what the author saw is what plays).
  const uiState = async (): Promise<{ mazeTitle: string }> =>
    page.evaluate(() => {
      const state = window.__ringmazeDebug!.getUiState()
      return { mazeTitle: state.mazeTitle }
    })
  await expect.poll(async () => (await uiState()).mazeTitle).toBe('Loop Test')

  // Solve it through its verified Route — the same replay a friend's
  // first open is promised (story 39), through the real pointer path.
  await solveViaRoute(page, route)

  // Home shows the Results; the Gallery button returns to the Gallery.
  const canvas = page.locator('#game canvas')
  const canvasBox = (await canvas.boundingBox()) as { x: number; y: number; width: number; height: number }
  await clickStage(page, canvasBox, centreOf(RESULTS.gallery))
  await expect.poll(async () => page.evaluate(() => window.__ringmazeDebug?.getPhase()), { timeout: 5000 }).toBe('gallery')

  // The Attempt's results landed on the Custom Maze's own Card (stories
  // 29–30) — Stars earned, a best Solve Time recorded.
  await expect(customCard.locator('.maze-stars')).toHaveText(/^[★][★☆]{2}$/)
  await expect(customCard.locator('.maze-best')).toHaveText(/^best \d+(\.\d+)? s$/)
  await guardPlayedSet()

  // --- Share: the file text itself (story 37) --------------------------
  await customCard.locator('[data-custom-action="share"]').click()
  // The clipboard carries exactly the stored Maze file text — the same
  // human-readable format the played set ships, custom line included.
  await expect.poll(async () => page.evaluate(() => navigator.clipboard.readText())).toBe(fileText)
  await expect(page.locator('#gallery [data-share-status]')).toContainText('Copied')
  await expect(page.locator('#gallery [data-share-status]')).toContainText('Loop Test')

  // --- Import the paste back: duplicate → Replace (stories 38, 43) -----
  await page.locator('#gallery [data-gallery-menu-open]').click()
  await page.locator('[data-gallery-menu] [data-menu-action="import"]').click()
  const importDialog = page.locator('#gallery [data-custom-import]')
  await expect(importDialog).toBeVisible()
  await expect(importDialog.locator('[data-custom-import-paste]')).toBeFocused()
  await importDialog.locator('[data-custom-import-paste]').fill(fileText)
  await importDialog.locator('[data-custom-import-action="import"]').click()

  // The identity is already here — the decision names the stored Maze,
  // and both choices are real buttons.
  await expect(importDialog.locator('[data-custom-import-status]')).toContainText('already here')
  await expect(importDialog.locator('[data-custom-import-status]')).toContainText('Loop Test')
  await expect(importDialog.locator('[data-custom-import-action="replace"]')).toBeVisible()
  await expect(importDialog.locator('[data-custom-import-action="keep-both"]')).toBeVisible()

  // Replace: the shared file takes its identity's place — still one
  // Custom Maze, the same name, nothing doubled.
  await importDialog.locator('[data-custom-import-action="replace"]').click()
  await expect(importDialog.locator('[data-custom-import-status]')).toContainText('verified and ready to play')
  await importDialog.locator('[data-custom-import-action="close"]').click()
  await expect(importDialog).toBeHidden()
  await expect(page.locator('#gallery .custom-card')).toHaveCount(1)
  await expect(customCard.locator('.maze-name')).toHaveText('Loop Test')
  const afterReplace = await stored()
  expect(afterReplace.id).toBe(customId)

  // --- Play again (results follow the identity, story 21) --------------
  await customCard.locator('[data-custom-action="play"]').click()
  await expect.poll(async () => page.evaluate(() => window.__ringmazeDebug?.getPhase()), { timeout: 5000 }).toBe('ready')
  await expect.poll(async () => (await uiState()).mazeTitle).toBe('Loop Test')
  await solveViaRoute(page, route)
  const box2 = (await canvas.boundingBox()) as { x: number; y: number; width: number; height: number }
  await clickStage(page, box2, centreOf(RESULTS.gallery))
  await expect.poll(async () => page.evaluate(() => window.__ringmazeDebug?.getPhase()), { timeout: 5000 }).toBe('gallery')

  // The best Solve Time only improves: the second Attempt's time joins
  // the first under the same identity, and the Card shows the better.
  const { best: bestAfter } = await stored()
  expect(bestAfter).not.toBeNull()
  if (bestBefore !== null) {
    expect(bestAfter!).toBeLessThanOrEqual(bestBefore)
  }
  await expect(customCard.locator('.maze-stars')).toHaveText(/^[★][★☆]{2}$/)
  await expect(customCard.locator('.maze-best')).toHaveText(/^best \d+(\.\d+)? s$/)
  await guardPlayedSet()

  // The whole journey ran clean: no console errors, no page errors.
  expect(consoleErrors).toEqual([])
})
