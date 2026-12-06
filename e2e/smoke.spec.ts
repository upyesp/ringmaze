import { expect, test, type Page } from '@playwright/test'
import { createHandmadeMaze } from '../src/content/maze'
import type { SessionSnapshot } from '../src/session/snapshot'
import { STAGE_HEIGHT, STAGE_WIDTH } from '../src/session/stage'

const APP_TITLE = 'Ring Maze'
const maze = createHandmadeMaze()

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

  // Phaser is mounted: the placeholder scene rendered a canvas.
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
})

/** The read-only debug snapshot exposed by the running game. */
const debugSnapshot = async (page: Page): Promise<SessionSnapshot> => {
  const snapshot = await page.evaluate(
    (): SessionSnapshot | undefined => window.__ringmazeDebug?.getSnapshot(),
  )
  expect(snapshot, 'the debug snapshot hook must be exposed').toBeDefined()
  return snapshot as SessionSnapshot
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

test('dragging turns the Ring one-to-one (read from the debug snapshot)', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  await page.goto('/')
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

  expect(consoleErrors).toEqual([])
})

test('tapping the Spout releases the Ball into the Outer Ring', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  await page.goto('/')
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
  // The hand-made Maze opens aligned: the Spout advertises readiness in
  // the snapshot (it pulses in the scene), and a tap will release.
  expect(before.spoutReady).toBe(true)

  // The hand-made Maze starts with an Entry Gate under the Spout, so a tap
  // releases the Ball. This exercises the real pointer path: Phaser ->
  // stage coordinates -> Session -> Matter.js -> snapshot.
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
  // The lifecycle, read live: the release started the Attempt clock, and
  // with no Ring turned since, Rotation is still zero (spec: Rotation
  // counts turning after the release only).
  expect(after.solveTimeMs).toBeGreaterThan(0)
  expect(after.rotation).toBe(0)
  expect(consoleErrors).toEqual([])
})
