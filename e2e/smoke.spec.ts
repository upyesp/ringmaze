import { expect, test, type Page } from '@playwright/test'
import { createHandmadeMaze } from '../src/content/maze'
import { PLAYED_MAZES } from '../src/content/played-mazes'
import type { RingMazeDebugUiState } from '../src/game'
import type { SessionSnapshot } from '../src/session/snapshot'
import { STAGE_HEIGHT, STAGE_WIDTH } from '../src/session/stage'

const APP_TITLE = 'Ring Maze'
const maze = createHandmadeMaze()

/** The gallery's lifetime-total element. */
const lifetimeTotal = (page: Page) => page.locator('#gallery [data-lifetime-total]')

/** The gallery card of the loaded Maze at an index. */
const card = (page: Page, index: number) => page.locator('#gallery .maze-card').nth(index)

test('the built Ring Maze app loads cleanly', async ({ page }) => {
  const consoleErrors: string[] = []
  const badResponses: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))
  page.on('response', (response) => {
    if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`)
  })

  await page.goto('/')

  await expect(page).toHaveTitle(APP_TITLE)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(APP_TITLE)

  // The gallery is the home screen: real DOM buttons, one per loaded
  // Maze, previews rendered as inline SVG from the model, never images.
  const gallery = page.locator('#gallery')
  await expect(gallery).toBeVisible()
  const cards = page.locator('#gallery .maze-card')
  await expect(cards).toHaveCount(PLAYED_MAZES.length)
  for (let i = 0; i < PLAYED_MAZES.length; i++) {
    await expect(cards.nth(i)).toHaveAttribute('data-seed', PLAYED_MAZES[i]!.seed)
  }
  // Tier sections in order, each named (spec: "Gallery — Tier sections
  // in order, each with its name"), ten Mazes numbered 1 to 10 inside
  // ("Warm-Up 3" style labels; the seed stays in data-seed above).
  const sections = page.locator('#gallery .tier-section')
  await expect(sections).toHaveCount(3)
  await expect(sections.nth(0).locator('.tier-name')).toHaveText('Warm-Up')
  await expect(sections.nth(1).locator('.tier-name')).toHaveText('Traps')
  await expect(sections.nth(2).locator('.tier-name')).toHaveText('Against the Clock')
  await expect(cards.nth(0).locator('.maze-name')).toHaveText('Warm-Up 1')
  await expect(cards.nth(9).locator('.maze-name')).toHaveText('Warm-Up 10')
  await expect(cards.nth(10).locator('.maze-name')).toHaveText('Traps 1')
  await expect(cards.nth(29).locator('.maze-name')).toHaveText('Against the Clock 10')
  await expect(page.locator('#gallery .maze-card svg.maze-preview').first()).toBeVisible()
  expect(await page.locator('#gallery svg.maze-preview image').count()).toBe(0)
  // A fresh device: the first Maze unlocked, everything else locked.
  await expect(cards.first()).toBeEnabled()
  for (let i = 1; i < PLAYED_MAZES.length; i++) {
    await expect(cards.nth(i)).toBeDisabled()
  }
  // The header lifetime total over the loaded set, three Stars each.
  await expect(lifetimeTotal(page)).toHaveText(`★ 0 / ${PLAYED_MAZES.length * 3}`)

  // Real buttons, keyboard operable: the first Tab stop is the first
  // unlocked card, and focus is visible (the :focus-visible outline).
  await page.keyboard.press('Tab')
  const focused = await page.evaluate(() => {
    const el = document.activeElement
    return el instanceof HTMLButtonElement ? { seed: el.dataset.seed, locked: el.disabled } : null
  })
  expect(focused).toEqual({ seed: PLAYED_MAZES[0]!.seed, locked: false })
  const outline = await card(page, 0).evaluate((el) => getComputedStyle(el).outlineStyle)
  expect(outline).not.toBe('none')

  // Phaser is mounted behind the gallery: the attempt screen's canvas.
  await expect(page.locator('#game canvas')).toBeVisible()

  // Relative base: every referenced URL resolves from the page directory,
  // so the same build works under the GitHub Pages sub-path.
  const html = await page.content()
  expect(html).toContain('href="./manifest.webmanifest"')
  expect(html).toMatch(/src="\.\/assets\//)

  // No 404s for scripts, styles, manifest or icons.
  expect(badResponses).toEqual([])

  // The generated service worker installs and activates.
  await page.evaluate(() => navigator.serviceWorker.ready)

  // The full build is precached; the hand-written worker's caches are gone.
  const cacheNames = await page.evaluate(() => caches.keys())
  expect(cacheNames.some((name) => name.includes('workbox-precache'))).toBe(true)
  for (const name of cacheNames) {
    expect(name.startsWith('ringmaze-'), `legacy cache "${name}" must be evicted`).toBe(false)
  }

  expect(consoleErrors).toEqual([])

  // Phones held landscape (ticket #15): a phone-sized landscape viewport
  // shows the rotate prompt instead of the game; portrait shows the
  // game; desktop-sized landscape letterboxes with no prompt. The
  // representative sizes are the same ones the headless classifier
  // tests pin (tests/viewport.test.ts); here the real overlay answers.
  const rotate = page.locator('#rotate')
  await expect(rotate).toBeHidden() // Desktop-sized landscape: the letterboxed game, no prompt.
  await page.setViewportSize({ width: 667, height: 375 }) // iPhone SE landscape.
  await expect(rotate).toBeVisible()
  await page.setViewportSize({ width: 375, height: 667 }) // iPhone SE portrait.
  await expect(rotate).toBeHidden()
  await expect(page.locator('#game canvas')).toBeVisible()

  // Gestures stay in the game (ticket #15), pinned on the computed
  // styles at this phone-sized viewport: the play surface takes no
  // touch actions (no double-tap zoom, no scroll gestures), text
  // selection is off, and the page cannot overscroll into
  // pull-to-refresh.
  const canvasStyle = await page.locator('#game canvas').evaluate((el) => {
    const cs = getComputedStyle(el)
    return { touchAction: cs.touchAction, userSelect: cs.userSelect }
  })
  expect(canvasStyle.touchAction).toBe('none')
  expect(canvasStyle.userSelect).toBe('none')
  const pageStyle = await page.evaluate(() => {
    const body = getComputedStyle(document.body)
    const html = getComputedStyle(document.documentElement)
    return { htmlOverscrollY: html.overscrollBehaviorY, bodyOverscrollY: body.overscrollBehaviorY, bodyUserSelect: body.userSelect }
  })
  expect(pageStyle.htmlOverscrollY).toBe('none')
  expect(pageStyle.bodyOverscrollY).toBe('none')
  expect(pageStyle.bodyUserSelect).toBe('none')

  // Safe-area insets are applied (ticket #15): every surface's padding
  // resolves through max(fallback, env(safe-area-inset-*)) to a real,
  // positive value — on a notched device the env() term is what wins.
  const safePaddings = (selector: string): Promise<number[]> =>
    page.locator(selector).evaluate((el) => {
      const cs = getComputedStyle(el)
      return [
        parseFloat(cs.paddingTop),
        parseFloat(cs.paddingRight),
        parseFloat(cs.paddingBottom),
        parseFloat(cs.paddingLeft),
      ]
    })
  for (const selector of ['main', '#gallery', '#coach', '#rotate']) {
    for (const padding of await safePaddings(selector)) {
      expect(padding, `${selector} safe-area padding`).toBeGreaterThan(0)
    }
  }
})

/** The read-only debug snapshot exposed by the running game. */
const debugSnapshot = async (page: Page): Promise<SessionSnapshot> => {
  const snapshot = await page.evaluate(
    (): SessionSnapshot | null | undefined => window.__ringmazeDebug?.getSnapshot(),
  )
  expect(snapshot, 'the debug snapshot hook must be exposed').toBeDefined()
  expect(snapshot, 'an Attempt must be open (the Gallery shows null)').not.toBeNull()
  return snapshot as SessionSnapshot
}

/** The HUD's Hint button and dialog, as drawn (the scene's debug state). */
const debugUiState = async (page: Page): Promise<RingMazeDebugUiState> => {
  const state = await page.evaluate((): RingMazeDebugUiState | undefined => window.__ringmazeDebug?.getUiState())
  expect(state, 'the debug UI-state hook must be exposed').toBeDefined()
  return state as RingMazeDebugUiState
}

/**
 * Open a Maze the way a player does: click its card in the gallery. Only
 * unlocked cards are clickable; this returns once the Attempt is live.
 */
const openMazeFromGallery = async (page: Page, index = 0): Promise<void> => {
  await card(page, index).click()
  await expect
    .poll(async () => page.evaluate(() => window.__ringmazeDebug?.getPhase()), { timeout: 3000 })
    .toBe('ready')
}

/** Map a stage point to client coordinates on the canvas. */
const clientPoint = (
  box: { x: number; y: number; width: number },
  stage: { x: number; y: number },
): { x: number; y: number } => {
  const scale = box.width / STAGE_WIDTH
  return { x: box.x + stage.x * scale, y: box.y + stage.y * scale }
}

const stagePoint = (radius: number, angle: number): { x: number; y: number } => ({
  x: maze.centre.x + radius * Math.cos(angle),
  y: maze.centre.y + radius * Math.sin(angle),
})

/** Shortest signed angular difference, in [-π, π). */
const wrapToPi = (angle: number): number => {
  const wrapped = angle % (2 * Math.PI)
  const adjusted = wrapped > Math.PI ? wrapped - 2 * Math.PI : wrapped < -Math.PI ? wrapped + 2 * Math.PI : wrapped
  return adjusted
}

/**
 * The generated Maze does not open with an Entry Gate under the Spout:
 * read the rim Gates from the debug snapshot and turn the Outer Ring by
 * exactly the sweep that brings the nearest one there (a one-to-one
 * drag through the real pointer path). A human player does the same
 * thing by eye.
 */
const alignSpout = async (page: Page): Promise<void> => {
  const snapshot = await debugSnapshot(page)
  const spoutPolar = Math.atan2(maze.spout.y - maze.centre.y, maze.spout.x - maze.centre.x)
  const current = snapshot.rings.outer.angle
  let best: { sweep: number } | null = null
  for (const gate of snapshot.maze.outer.outerWall.gates) {
    const sweep = wrapToPi(spoutPolar - (gate.angle + current))
    if (best === null || Math.abs(sweep) < Math.abs(best.sweep)) {
      best = { sweep }
    }
  }
  expect(best, 'the Maze must have an Entry Gate').not.toBeNull()
  const sweep = best!.sweep
  const canvas = page.locator('#game canvas')
  const box = (await canvas.boundingBox()) as { x: number; y: number; width: number }
  const band = (maze.inner.outerWall.radius + maze.outer.outerWall.radius) / 2
  const theta0 = 0
  const from = clientPoint(box, stagePoint(band, theta0))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  const to = clientPoint(box, stagePoint(band, theta0 + sweep))
  await page.mouse.move(to.x, to.y, { steps: 12 })
  // A pause before lifting: a stopped drag is not a flick.
  await page.waitForTimeout(150)
  await page.mouse.up()
  await expect
    .poll(async () => (await debugSnapshot(page)).spoutReady, { timeout: 3000 })
    .toBe(true)
}

test('dragging turns the Ring one-to-one (read from the debug snapshot)', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  await page.goto('/')
  // Enter the Maze through the gallery's real button, as a player does.
  await openMazeFromGallery(page)
  const canvas = page.locator('#game canvas')
  await expect(canvas).toBeVisible()

  // Uniform scaling, centred and letterboxed: the canvas fills the full
  // height of its box, keeps the exact 9:16 aspect (never stretched), and
  // the remainder of the box's width is letterboxed evenly around it.
  const box = await canvas.boundingBox()
  expect(box).not.toBeNull()
  const canvasBox = box as { x: number; y: number; width: number; height: number }
  const parentBox = await canvas.evaluate((el) => {
    const parent = el.parentElement
    if (!parent) throw new Error('canvas has no parent')
    const rect = parent.getBoundingClientRect()
    return { x: rect.x, width: rect.width, height: rect.height }
  })
  expect(canvasBox.height).toBeCloseTo(parentBox.height, 0)
  expect(canvasBox.width / canvasBox.height).toBeCloseTo(STAGE_WIDTH / STAGE_HEIGHT, 2)
  // On this landscape viewport the stage is height-bound, so the letterbox
  // bars are left and right; they must be equal (centred) to within a pixel
  // or two (Phaser rounds the centring margins).
  expect(canvasBox.width).toBeLessThan(parentBox.width)
  const leftBar = canvasBox.x - parentBox.x
  const rightBar = parentBox.width - leftBar - canvasBox.width
  expect(Math.abs(leftBar - rightBar)).toBeLessThan(4)

  const before = await debugSnapshot(page)
  expect(before.rings.outer.angle).toBe(0)
  expect(before.rings.inner.angle).toBe(0)

  // The first-run coach (ticket #15): a fresh device sees it on the
  // first Maze, showing the drag prompt. Its bob is non-essential
  // animation: still under the reduced-motion preference, moving
  // without it (the coach's DOM half carries the CSS media query; this
  // pins the real computed animation both ways).
  const coach = page.locator('#coach')
  await expect(coach).toBeVisible()
  await expect(coach).toHaveAttribute('data-step', 'drag')
  await expect(coach.locator('.coach-prompt')).toHaveText('Drag to turn')
  const coachAnimation = () =>
    coach.locator('.coach-prompt').evaluate((el) => getComputedStyle(el).animationName)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await coachAnimation()).toBe('none')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  expect(await coachAnimation()).toBe('coach-bob')

  // A synthetic drag in the band between the Inner Ring and the rim:
  // from polar angle -π/4 to +π/2 around the Maze centre.
  const band = (maze.inner.outerWall.radius + maze.outer.outerWall.radius) / 2
  const theta0 = -Math.PI / 4
  const theta1 = Math.PI / 2
  const from = clientPoint(canvasBox, stagePoint(band, theta0))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  const to = clientPoint(canvasBox, stagePoint(band, theta1))
  await page.mouse.move(to.x, to.y, { steps: 12 })
  // Pause before lifting: a human drag that stops still is not a flick.
  await page.waitForTimeout(150)
  await page.mouse.up()

  const after = await debugSnapshot(page)
  // One-to-one: the Ring swept exactly the pointer's polar angle.
  expect(after.rings.outer.angle).toBeCloseTo(theta1 - theta0, 1)
  // The drag stayed in the band, so the Inner Ring never moved.
  expect(after.rings.inner.angle).toBe(0)
  expect(after.activeRing).toBeNull()

  // The drag was real, and the coach saw it: it advanced to the
  // release-tap prompt (ticket #15).
  await expect(coach).toBeVisible()
  await expect(coach).toHaveAttribute('data-step', 'tap')
  await expect(coach.locator('.coach-prompt')).toHaveText('Tap the Spout to drop')

  // The same input path turns the Inner Ring from inside its outer wall.
  const inside = (maze.inner.innerWall.radius + maze.inner.outerWall.radius) / 2
  const innerTheta0 = 0
  const innerTheta1 = Math.PI / 3
  const innerFrom = clientPoint(canvasBox, stagePoint(inside, innerTheta0))
  await page.mouse.move(innerFrom.x, innerFrom.y)
  await page.mouse.down()
  const innerTo = clientPoint(canvasBox, stagePoint(inside, innerTheta1))
  await page.mouse.move(innerTo.x, innerTo.y, { steps: 12 })
  await page.waitForTimeout(150)
  await page.mouse.up()

  const final = await debugSnapshot(page)
  expect(final.rings.inner.angle).toBeCloseTo(innerTheta1 - innerTheta0, 1)
  expect(final.rings.outer.angle).toBeCloseTo(theta1 - theta0, 1)

  // A further drag does not skip the tap prompt: only a release tap
  // completes the coach (ticket #15).
  await expect(coach).toHaveAttribute('data-step', 'tap')

  expect(consoleErrors).toEqual([])
})

test('tapping the Spout releases the Ball into the Outer Ring', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  await page.goto('/')
  await openMazeFromGallery(page)
  const canvas = page.locator('#game canvas')
  await expect(canvas).toBeVisible()
  const box = await canvas.boundingBox()
  expect(box).not.toBeNull()
  const canvasBox = box as { x: number; y: number; width: number; height: number }

  const before = await debugSnapshot(page)
  expect(before.phase).toBe('ready')
  expect(before.ball.state).toBe('held')
  // The Attempt clocks are at zero before the release (spec: clocks start
  // at release; planning time is free).
  expect(before.solveTimeMs).toBe(0)
  expect(before.rotation).toBe(0)
  // Real content plays: the generated Maze carries its margined pars and
  // a fresh device has recorded nothing yet.
  expect(before.pars).not.toBeNull()
  expect(before.bestStars).toBeNull()
  expect(before.bestSolveTimeMs).toBeNull()
  // The live star-pace before the release: nothing spent, both Pars
  // unmet — the Attempt would earn three.
  expect(before.starPace).toBe(3)

  // Bring an Entry Gate under the Spout (the generated Maze does not open
  // aligned), then tap to release. This exercises the real pointer path:
  // Phaser -> stage coordinates -> Session -> Matter.js -> snapshot.
  await alignSpout(page)
  const spout = clientPoint(canvasBox, { x: maze.spout.x, y: maze.spout.y })
  await page.mouse.click(spout.x, spout.y)

  await expect
    .poll(async () => (await debugSnapshot(page)).ball.state, { timeout: 3000 })
    .toBe('free')
  // The Ball physically falls from the Spout into the Outer Ring and the
  // rim Pocket catches it (about 90 units below the Spout).
  await expect
    .poll(async () => (await debugSnapshot(page)).ball.y, { timeout: 5000 })
    .toBeGreaterThan(maze.spout.y + 60)
  await expect
    .poll(
      async () => {
        const ball = (await debugSnapshot(page)).ball
        return Math.hypot(ball.vx, ball.vy)
      },
      { timeout: 5000 },
    )
    .toBeLessThan(5)

  const after = await debugSnapshot(page)
  expect(after.phase).toBe('running')
  expect(after.ball.region).toBe('outer')

  // The release tap was real too: the coach is done for good (ticket
  // #15) — hidden now, its completion persisted under the versioned
  // progress key.
  const coach = page.locator('#coach')
  await expect(coach).toBeHidden()
  await expect
    .poll(async () =>
      page.evaluate(() => JSON.parse(window.localStorage.getItem('ringmaze.progress.v1') ?? '{}').coachSeen),
    )
    .toBe(true)
  // The lifecycle, read live: the release started the Attempt clock, and
  // with no Ring turned since, Rotation is still zero (spec: Rotation
  // counts turning after the release only).
  expect(after.solveTimeMs).toBeGreaterThan(0)
  expect(after.rotation).toBe(0)
  // The live star-pace, read live: a real number in the award range while
  // the Attempt runs (both pars are still comfortably ahead of a settling
  // Ball).
  expect(after.starPace).toBeGreaterThanOrEqual(1)
  expect(after.starPace).toBeLessThanOrEqual(3)
  expect(after.stars).toBeNull()
  // The played Maze is a Warm-Up one: its Tier has no Timer, so no
  // countdown exists anywhere end to end (content → Session → HUD).
  expect(after.timerRemainingMs).toBeNull()
  expect(consoleErrors).toEqual([])

  // The coach never returns, including after a reload (ticket #15): the
  // same device reopens the first Maze through the gallery and no
  // prompt appears.
  await page.reload()
  await openMazeFromGallery(page)
  await expect(page.locator('#coach')).toBeHidden()
})

test('the Hint button spends through the first-use cost confirmation', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  await page.goto('/')
  const canvas = page.locator('#game canvas')
  await expect(canvas).toBeVisible()
  // The gallery is the home screen: open the first Maze the way a
  // player does, then the Attempt's HUD is on screen.
  await openMazeFromGallery(page)
  const box = (await canvas.boundingBox()) as { x: number; y: number; width: number }
  const clickStage = async (stage: { x: number; y: number }): Promise<void> => {
    const point = clientPoint(box, stage)
    await page.mouse.click(point.x, point.y)
  }

  // A fresh device: three Hints, none spent, confirmation still owed.
  await expect.poll(async () => (await debugUiState(page)).hintButton.label, { timeout: 5000 }).toBe('Hint 3')
  expect((await debugUiState(page)).hintButton.disabled).toBe(false)
  const fresh = await debugSnapshot(page)
  expect(fresh.hint).toBeNull()
  expect(fresh.hintConfirmationNeeded).toBe(true)
  expect(fresh.hintsRemaining).toBe(3)

  // First press: the cost dialog opens and nothing is spent yet.
  await clickStage(HINT_BUTTON_POINT)
  await expect.poll(async () => (await debugUiState(page)).hintDialog.visible).toBe(true)
  expect((await debugUiState(page)).hintDialog.confirmLabel).toBe('Use Hint')
  expect((await debugSnapshot(page)).hintsRemaining).toBe(3)

  // Confirming acknowledges the −1 Star cost and spends the Hint: the
  // reveal shows the route's Entry step, aimed from where the Gate is.
  await clickStage(DIALOG_CONFIRM_POINT)
  await expect.poll(async () => (await debugSnapshot(page)).hintsRemaining, { timeout: 3000 }).toBe(2)
  expect((await debugUiState(page)).hintDialog.visible).toBe(false)
  const spent = await debugSnapshot(page)
  expect(spent.hintConfirmationNeeded).toBe(false)
  expect(spent.hint?.ring).toBe('outer')
  expect(spent.hint?.wall).toBe('entry')
  expect(spent.hint?.rotationToTarget).not.toBe(0)
  // The generated Maze does not open with an Entry Gate under the Spout,
  // so the reveal points somewhere other than straight up.
  expect(Math.abs(spent.hint!.rotationToTarget)).toBeGreaterThan(0.01)

  // Second press: asked once per device — no dialog, straight spend.
  await clickStage(HINT_BUTTON_POINT)
  await expect.poll(async () => (await debugSnapshot(page)).hintsRemaining, { timeout: 3000 }).toBe(1)
  expect((await debugUiState(page)).hintDialog.visible).toBe(false)

  // Spend the last one; the button shows the empty count and disables.
  await clickStage(HINT_BUTTON_POINT)
  await expect.poll(async () => (await debugUiState(page)).hintButton.label, { timeout: 3000 }).toBe('Hint 0')
  expect((await debugUiState(page)).hintButton.disabled).toBe(true)

  // A press at zero changes nothing.
  await clickStage(HINT_BUTTON_POINT)
  await page.waitForTimeout(250)
  expect((await debugSnapshot(page)).hintsRemaining).toBe(0)
  expect((await debugUiState(page)).hintDialog.visible).toBe(false)

  expect(consoleErrors).toEqual([])
})

test('solved state and unlocks persist across reloads', async ({ page }) => {
  const first = PLAYED_MAZES[0]!
  const firstKey = `${first.tier}:${first.seed}`
  // A device that has solved the first Maze: stored under the versioned
  // progress key before the app boots, as a previous session left it.
  await page.addInitScript(
    (stored) => {
      window.localStorage.setItem('ringmaze.progress.v1', stored)
    },
    JSON.stringify({
      version: 1,
      bestStars: { [firstKey]: 2 },
      bestSolveTimeMs: { [firstKey]: 3210 },
    }),
  )

  await page.goto('/')
  const cards = page.locator('#gallery .maze-card')
  // The solve persisted: its card shows the Stars and the best Solve Time.
  await expect(cards.first()).toContainText('★★☆')
  await expect(cards.first()).toContainText('best 3.2 s')
  // ...and the unlock it earned: the second Maze opens, the third does not.
  await expect(cards.nth(1)).toBeEnabled()
  await expect(cards.nth(2)).toBeDisabled()
  await expect(lifetimeTotal(page)).toHaveText(`★ 2 / ${PLAYED_MAZES.length * 3}`)

  // Opening the unlocked Maze works through its real card button.
  await card(page, 1).click()
  await expect
    .poll(async () => page.evaluate(() => window.__ringmazeDebug?.getPhase()), { timeout: 3000 })
    .toBe('ready')
  expect(await page.evaluate(() => window.__ringmazeDebug?.getOpenIndex())).toBe(1)
})

/** The stage rectangles the Hint UI is drawn in (the scene's layout). */
const HINT_BUTTON_POINT = { x: 170 + 75, y: 16 + 32 }
const DIALOG_CONFIRM_POINT = { x: STAGE_WIDTH / 2 - 180 + 85, y: 540 + 32 }
