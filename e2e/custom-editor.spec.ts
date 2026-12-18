import { expect, test, type Page } from '@playwright/test'
import { degreeToRadians, radiansToDegrees, loadMazeFile, serializeMazeFile } from '../src/content/maze-file'
import { cloneCustomText } from '../src/session/custom-mazes'
import { PROGRESS_STORAGE_KEY } from '../src/session/progress'
import { playedContent } from './played-content'

const { PLAYED_MAZES, mazeFileFor, routeFor } = playedContent()

/**
 * The Custom Maze editor (ADR 0022; spec #41 stories 2–5, 7–24, 48;
 * ticket #50), driven in the built app: the Template picker off the
 * gallery's New card, the naming field with the store's default, the
 * rules read-only, a real pointer drag landing whole-degree-snapped
 * with the draft still parse-valid, and a save through the real
 * verifier landing back in the gallery. The device is seeded with one
 * stored Custom Maze — "Spiral", a Warm-Up 1 clone — the same way the
 * custom-gallery spec seeds it.
 */

const CUSTOM_ID = 'ab12cd34'

const seededProgress = (): string => {
  const first = PLAYED_MAZES[0]!
  return JSON.stringify({
    version: 6,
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

/** A page whose device stores the seeded Custom Maze. */
const pageWithCustom = async (page: Page): Promise<Page> => {
  await page.addInitScript(({ stored, key }) => {
    window.localStorage.setItem(key, stored)
  }, { key: PROGRESS_STORAGE_KEY, stored: seededProgress() })
  await page.goto('/')
  return page
}

const openPicker = async (page: Page): Promise<void> => {
  await page.locator('#gallery [data-gallery-menu-open]').click()
  await page.locator('[data-gallery-menu] [data-menu-action="new"]').click()
  await expect(page.locator('#editor .editor-templates')).toBeVisible()
}

const editorState = async (page: Page): Promise<{ phase: string; name: string | null; fileText: string | null }> =>
  page.evaluate(() => {
    const state = window.__ringmazeDebug!.getEditorState()
    return { phase: state.phase, name: state.name, fileText: state.fileText }
  })

test('the picker lists every template, and a clone defaults to its own name — never the template’s', async ({ page }) => {
  await pageWithCustom(page)

  // The New card opens the picker (spec story 1 → 3): all sixty played
  // Mazes plus the stored Custom.
  await openPicker(page)
  const templates = page.locator('#editor .editor-template')
  await expect(templates).toHaveCount(PLAYED_MAZES.length + 1)
  await expect(templates.first()).toHaveText(/Warm-Up 1/)
  const custom = page.locator('#editor .editor-template[data-template-kind="custom"]')
  await expect(custom).toHaveCount(1)
  await expect(custom).toHaveAttribute('data-template-id', CUSTOM_ID)
  await expect(custom).toContainText('Spiral')

  // Picking the Custom template clones it: the naming field defaults to
  // the store's next free "Custom N" — never the template's own name
  // (spec stories 19–20).
  await custom.click()
  await expect(page.locator('#editor [data-editor-board]')).toBeVisible()
  const name = page.locator('#editor [data-editor-name]')
  await expect(name).toHaveValue('Custom 1')
  const state = await editorState(page)
  expect(state.name).toBe('Custom 1')

  // The rules are displayed read-only (story 16): text, no inputs.
  const rules = page.locator('#editor [data-editor-rules]')
  await expect(rules.locator('[data-editor-rule="timer"]')).toHaveText('Timer: off')
  await expect(rules.locator('[data-editor-rule="gravity"]')).toHaveText('Black Hole pull: off')
  await expect(rules.locator('input')).toHaveCount(0)

  // Back returns to the gallery, draft discarded.
  await page.locator('#editor [data-editor-action="back"]').click()
  await expect(page.locator('#editor')).toBeHidden()
  await page.locator('#gallery [data-gallery-menu-open]').click()
  await expect(page.locator('[data-gallery-menu] [data-menu-action="new"]')).toBeVisible()
  await page.keyboard.press('Escape')
})

test('a dragged gate lands whole-degree-snapped and the draft stays parse-valid', async ({ page }) => {
  await pageWithCustom(page)
  await openPicker(page)
  await page.locator('#editor .editor-template[data-template-id="warm-up:1"]').click()
  await expect(page.locator('#editor [data-editor-board]')).toBeVisible()

  // Warm-Up 1's rim Gates serialize first: index 0 is the Entry Gate
  // (0°, under the Spout) — structural, no marker, no grab — and index
  // 1 is the one at 93°, draggable.
  await expect(page.locator('#editor .editor-marker[data-part-kind="gate"][data-part-index="1"]')).toBeVisible()
  await expect(page.locator('#editor .editor-marker[data-part-kind="gate"][data-part-index="0"]')).toHaveCount(0)
  await expect(page.locator('#editor .editor-marker[data-part-kind="pocket"]')).toHaveCount(0)

  // The marker for the 93° gate is the drag geometry: its centre is
  // where the pointer grabs.

  // Drag it a third of the way round the clock — an angle no whole
  // degree is exactly, so the snap must round (2.5 rad → degree 233
  // in the file's 12-o'clock convention).
  const target = 2.5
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
      const start = toPage(cx, cy)
      const end = toPage(centreX + radius * Math.cos(targetAngle), centreY + radius * Math.sin(targetAngle))
      return { start, end }
    },
    { targetAngle: target },
  )

  await page.mouse.move(landed.start.x, landed.start.y)
  await page.mouse.down()
  await page.mouse.move(landed.end.x, landed.end.y, { steps: 10 })
  await page.mouse.up()

  // The gate landed on the whole degree under the pointer, and the
  // editor's file text is still a file the game can load, byte for
  // byte (spec acceptance; ADR 0020 — the file is the truth).
  const state = await editorState(page)
  expect(state.fileText).not.toBeNull()
  const file = loadMazeFile(state.fileText!)
  expect(serializeMazeFile(file)).toBe(state.fileText)
  const rimIndex = file.content.gates.findIndex((gate) => gate.wall === 'rim' && gate.degree !== 0 && gate.degree !== 314)
  expect(file.content.gates[rimIndex]!.degree).toBe(radiansToDegrees(target))
  expect(Number.isInteger(file.content.gates[rimIndex]!.degree)).toBe(true)

  // The selected part offers Remove (a real button — the drag's
  // keyboard-reachable companions are add/remove/naming).
  await expect(page.locator('#editor [data-editor-action="remove"]')).toBeEnabled()

  // A tap dead on the hub Pocket — C in Pete's review — is open water:
  // the structural parts take no grab, so the tap clears the
  // selection and Remove goes back to disabled. Same for the Entry
  // Gate's spot under the Spout.
  const hub = file.maze.pockets[file.maze.pockets.length - 1]!
  const structuralTaps = [
    { radius: (hub.innerRadius + hub.outerRadius) / 2, angle: degreeToRadians(file.content.pocket!.degree) },
    { radius: file.maze.outer.outerWall.radius, angle: degreeToRadians(0) },
  ]
  for (const tap of structuralTaps) {
    const spot = await page.evaluate(
      ({ radius, angle }) => {
        const svg = document.querySelector('#editor svg[data-editor-board]')
        if (!(svg instanceof SVGSVGElement)) throw new Error('no board svg')
        const view = svg.viewBox.baseVal
        const rect = svg.getBoundingClientRect()
        const centreX = view.x + view.width / 2
        const centreY = view.y + view.height / 2
        return {
          x: rect.left + ((centreX + radius * Math.cos(angle) - view.x) / view.width) * rect.width,
          y: rect.top + ((centreY + radius * Math.sin(angle) - view.y) / view.height) * rect.height,
        }
      },
      { radius: tap.radius, angle: tap.angle },
    )
    await page.mouse.click(spot.x, spot.y)
    await expect(page.locator('#editor [data-editor-action="remove"]')).toBeDisabled()
  }
})

test('saving runs the Solver, stores the Custom Maze, and returns to the gallery under its own name', async ({ page }) => {
  await pageWithCustom(page)
  await openPicker(page)
  await page.locator('#editor .editor-template[data-template-id="warm-up:1"]').click()
  await expect(page.locator('#editor [data-editor-board]')).toBeVisible()

  // Name it (spec story 18) and save (story 22): "Verifying…" shows
  // while the real Solver runs, cancelable (story 23).
  const name = page.locator('#editor [data-editor-name]')
  await name.fill('My Variant')
  await name.press('Tab')
  await expect(name).toHaveValue('My Variant')
  await page.locator('#editor [data-editor-action="save"]').click()
  const dialog = page.locator('#editor [data-editor-save]')
  await expect(dialog).toBeVisible()
  await expect(page.locator('#editor [data-editor-save-state="verifying"]')).toBeVisible()
  await expect(page.locator('#editor [data-editor-save-action="cancel"]')).toBeEnabled()

  // The verified verdict closes the editor (story 22's payoff): back at
  // the gallery, the new Card carries the Maze name.
  await expect(page.locator('#editor')).toBeHidden({ timeout: 60_000 })
  await page.locator('#gallery [data-gallery-menu-open]').click()
  await expect(page.locator('[data-gallery-menu] [data-menu-action="new"]')).toBeVisible()
  await page.keyboard.press('Escape')
  const card = page.locator('#gallery .custom-card', { hasText: 'My Variant' })
  await expect(card).toHaveCount(1)
  await expect(card.locator('.maze-name')).toHaveText('My Variant')

  // Stored under its own custom id, with its Maze name (the round trip
  // the language demands).
  const stored = await page.evaluate((key) => window.localStorage.getItem(key) ?? '', PROGRESS_STORAGE_KEY)
  expect(stored).toContain('My Variant')
  const ids = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? '{}').customs ?? {}, PROGRESS_STORAGE_KEY)
  expect(Object.keys(ids)).toHaveLength(2)
})
