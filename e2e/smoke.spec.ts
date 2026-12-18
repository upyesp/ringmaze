import { expect, test, type Page } from '@playwright/test'
import { createHandmadeMaze } from '../src/content/maze'
import { playedContent } from './played-content'
import type { RingMazeDebugUiState } from '../src/game'
import { SPOUT_HIT_RADIUS } from '../src/session/game-session'
import { PROGRESS_STORAGE_KEY } from '../src/session/progress'
import type { SessionSnapshot } from '../src/session/snapshot'
import { STAGE_HEIGHT, STAGE_WIDTH } from '../src/session/stage'
import { HUD, RESULTS, centreOf, onStage } from '../src/presentation/layout'

const { PLAYED_MAZES } = playedContent()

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
    await expect(cards.nth(i)).toHaveAttribute('data-maze', String(PLAYED_MAZES[i]!.number))
    await expect(cards.nth(i)).toHaveAttribute('data-tier', PLAYED_MAZES[i]!.tier)
  }
  // Tier sections in order, each named (spec: "Gallery — Tier sections
  // in order, each with its name"), ten Mazes numbered 1 to 10 inside
  // ("Warm-Up 3" style labels; the number stays in data-maze above).
  const sections = page.locator('#gallery .tier-section')
  await expect(sections).toHaveCount(6)
  await expect(sections.nth(0).locator('.tier-name')).toHaveText('Warm-Up')
  await expect(sections.nth(1).locator('.tier-name')).toHaveText('Traps')
  await expect(sections.nth(2).locator('.tier-name')).toHaveText('Against the Clock')
  await expect(sections.nth(3).locator('.tier-name')).toHaveText('Dense')
  await expect(sections.nth(4).locator('.tier-name')).toHaveText('Ramps')
  await expect(sections.nth(5).locator('.tier-name')).toHaveText('Black Hole')
  await expect(cards.nth(0).locator('.maze-name')).toHaveText('Warm-Up 1')
  await expect(cards.nth(9).locator('.maze-name')).toHaveText('Warm-Up 10')
  await expect(cards.nth(10).locator('.maze-name')).toHaveText('Traps 1')
  await expect(cards.nth(29).locator('.maze-name')).toHaveText('Against the Clock 10')
  await expect(cards.nth(30).locator('.maze-name')).toHaveText('Dense 1')
  await expect(cards.nth(39).locator('.maze-name')).toHaveText('Dense 10')
  await expect(cards.nth(40).locator('.maze-name')).toHaveText('Ramps 1')
  await expect(cards.nth(49).locator('.maze-name')).toHaveText('Ramps 10')
  await expect(cards.nth(50).locator('.maze-name')).toHaveText('Black Hole 1')
  await expect(cards.nth(59).locator('.maze-name')).toHaveText('Black Hole 10')
  await expect(page.locator('#gallery .maze-card svg.maze-preview').first()).toBeVisible()
  expect(await page.locator('#gallery svg.maze-preview image').count()).toBe(0)
  // The tagline tells the player what the game is and how it plays, and
  // the demo (GLOSSARY: Demo) under it shows it: Warm-Up 4 playing
  // itself, an animated reel — its Ball really moves.
  await expect(page.locator('#gallery .tagline')).toHaveText(
    'A maze of concentric rings. Guide the ball home.',
  )
  const demoBall = page.locator('#demo svg.maze-demo .demo-ball')
  await expect(demoBall).toBeVisible()
  const demoBallX = await demoBall.getAttribute('cx')
  await expect
    .poll(() => demoBall.getAttribute('cx'), { timeout: 9000 })
    .not.toBe(demoBallX)
  // A fresh device: the first Maze unlocked, everything else locked.
  await expect(cards.first()).toBeEnabled()
  for (let i = 1; i < PLAYED_MAZES.length; i++) {
    await expect(cards.nth(i)).toBeDisabled()
  }
  // The header lifetime total over the loaded set, three Stars each.
  await expect(lifetimeTotal(page)).toHaveText(`★ 0 / ${PLAYED_MAZES.length * 3}`)

  // Real buttons, keyboard operable: the header's menu button leads
  // the Tab order (it sits at the top), the first unlocked card follows,
  // and focus is visible (the :focus-visible outline).
  await page.keyboard.press('Tab')
  const firstStop = await page.evaluate(() => {
    const el = document.activeElement
    return el instanceof HTMLButtonElement ? { menu: el.dataset.galleryMenuOpen ?? null, maze: el.dataset.maze ?? null } : null
  })
  expect(firstStop).toEqual({ menu: '', maze: null })
  await page.keyboard.press('Tab')
  const focused = await page.evaluate(() => {
    const el = document.activeElement
    return el instanceof HTMLButtonElement ? { maze: el.dataset.maze, tier: el.dataset.tier, locked: el.disabled } : null
  })
  // The Puzzle of the Day card (ADR 0025) follows the menu: enabled,
  // carrying no campaign identity of its own.
  expect(focused).toEqual({ maze: undefined, tier: undefined, locked: false })
  await page.keyboard.press('Tab')
  const firstMaze = await page.evaluate(() => {
    const el = document.activeElement
    return el instanceof HTMLButtonElement ? { maze: el.dataset.maze, tier: el.dataset.tier, locked: el.disabled } : null
  })
  expect(firstMaze).toEqual({ maze: '1', tier: 'warm-up', locked: false })
  const outline = await card(page, 0).evaluate((el) => getComputedStyle(el).outlineStyle)
  expect(outline).not.toBe('none')

  // Phaser is mounted behind the gallery: the attempt screen's canvas.
  await expect(page.locator('#game canvas')).toBeVisible()

  // Relative base: every referenced URL resolves from the page directory,
  // so the same build works under the GitHub Pages sub-path. The SERVED
  // html is asserted, not the live DOM: after boot the theme controller
  // rewrites the manifest link's href to a blob URL (ticket #13).
  const html = await page.request.get('/').then((r) => r.text())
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

/** A point in the Maze's own coordinates, at its drawn position on the
 * stage: the scene draws the Maze lower than its coordinates
 * (src/presentation/layout.ts), so Maze gestures are aimed there. */
const drawn = (mazePoint: { x: number; y: number }): { x: number; y: number } => onStage(mazePoint)

const stagePoint = (radius: number, angle: number): { x: number; y: number } =>
  drawn({
    x: maze.centre.x + radius * Math.cos(angle),
    y: maze.centre.y + radius * Math.sin(angle),
  })

/** The band between the two middle walls, where a drag turns the Outer Ring. */
const OUTER_BAND = (maze.inner.outerWall.radius + maze.outer.outerWall.radius) / 2

type CanvasBox = { x: number; y: number; width: number; height: number }

/** Drag the Outer Ring's band from one polar angle to another through
 * the real pointer path, pausing before the lift (a stopped drag is not
 * a flick). */
const dragOuterBand = async (page: Page, box: CanvasBox, from: number, to: number): Promise<void> => {
  const start = clientPoint(box, stagePoint(OUTER_BAND, from))
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  const end = clientPoint(box, stagePoint(OUTER_BAND, to))
  await page.mouse.move(end.x, end.y, { steps: 12 })
  await page.waitForTimeout(150)
  await page.mouse.up()
}

/** Half a CSS pixel: the tolerance between a measured box and Phaser's. */
const BOUNDS_TOLERANCE = 0.5

/** The canvas's own rect and the place Phaser maps pointers through, read
 * together: two reads would race a canvas that is still moving. */
const canvasPlace = async (page: Page): Promise<{ box: CanvasBox; offBy: number }> =>
  page.evaluate(() => {
    const canvas = document.querySelector('#game canvas') as HTMLCanvasElement | null
    if (canvas === null) {
      throw new Error('the canvas is not drawn')
    }
    const rect = canvas.getBoundingClientRect()
    const bounds = window.__ringmazeDebug!.getCanvasBounds()
    return {
      box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      offBy: Math.max(
        Math.abs(bounds.x - rect.x),
        Math.abs(bounds.y - rect.y),
        Math.abs(bounds.width - rect.width),
        Math.abs(bounds.height - rect.height),
      ),
    }
  })

/**
 * The canvas's box once it has stopped moving and Phaser maps pointers
 * through it. A transition outlives any fixed wait — it starts when the
 * style first applies, and every resize of the canvas restarts it — so
 * this waits for the transitions that can move the canvas to finish,
 * then for Phaser to believe the place measured. A mapping that never
 * catches up is this test's precondition failing, not a wrong angle
 * (issue #35).
 */
const stillCanvasBox = async (page: Page): Promise<CanvasBox> => {
  await page.waitForFunction(
    () => {
      const canvas = document.querySelector('#game canvas')
      if (canvas === null) {
        return false
      }
      return document.getAnimations().every((animation) => {
        // A CSSAnimation's effect is a KeyframeEffect, which has a target.
        const target = (animation.effect as KeyframeEffect | null)?.target
        if (!(target instanceof Element) || (target !== canvas && !target.contains(canvas))) {
          return true
        }
        return animation.playState === 'finished' || animation.playState === 'idle'
      })
    },
    undefined,
    { timeout: 5000, polling: 100 },
  )
  await expect
    .poll(async () => (await canvasPlace(page)).offBy, { timeout: 5000, intervals: [50] })
    .toBeLessThanOrEqual(BOUNDS_TOLERANCE)
  return (await canvasPlace(page)).box
}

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
  // The settle poll runs under CI's two-worker load, where a drag's
  // frames arrive in bursts; three seconds flaked there while the same
  // drag passed locally, and eight flaked once more (a loaded runner
  // stretches the paced drag itself). Sixteen covers the loaded case
  // without slowing the passing path (the poll returns as soon as
  // spoutReady flips).
  await expect
    .poll(async () => (await debugSnapshot(page)).spoutReady, { timeout: 16000 })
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
  // The landing demo rides the gallery: opening a Maze takes it away too,
  // so nothing animates behind the play surface.
  await expect(page.locator('#demo')).toBeHidden()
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
  // The tap lands just above the Spout's centre, as a real one often
  // does: inside the generous target, and — in the old layout — inside
  // the Hint button's hit area, where after the first-run confirmation
  // it silently spent a Hint instead of releasing. It is the Spout's.
  const aboveSpout = { x: maze.spout.x, y: maze.spout.y - 24 }
  expect(24).toBeLessThan(SPOUT_HIT_RADIUS)
  const spout = clientPoint(canvasBox, drawn(aboveSpout))
  expect(await debugUiState(page)).toMatchObject({ hintDialog: { visible: false } })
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
  // progress key (v5 since the Custom Mazes update, ADR 0022).
  const coach = page.locator('#coach')
  await expect(coach).toBeHidden()
  await expect
    .poll(async () =>
      page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? '{}').coachSeen, PROGRESS_STORAGE_KEY),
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

  // On a phone, where the dialog has the least room.
  await page.setViewportSize({ width: 390, height: 844 })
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

  // The stage accent is the Maze's Tier's accent: this opened Maze is a
  // Warm-Up one, drawn with the System-resolved palette's warm-up green
  // (headless Chrome defaults to the light scheme, so System → light).
  expect((await debugUiState(page)).accent).toBe('#15803d')

  // First press: the cost dialog opens and nothing is spent yet. The
  // button's centre is inside its drawn frame (the layout's hit area).
  await clickStage(centreOf(HUD.hint))
  await expect.poll(async () => (await debugUiState(page)).hintDialog.visible).toBe(true)
  const dialog = (await debugUiState(page)).hintDialog
  expect(dialog.confirmLabel).toBe('Use Hint')
  expect((await debugSnapshot(page)).hintsRemaining).toBe(3)

  // The panel is sized from its text as this browser really renders it:
  // the body clears the buttons, the buttons sit inside the panel, and
  // the panel stays on the stage — the overflows the fixed panel had.
  const panel = dialog.panel!
  const confirm = dialog.confirm!
  const cancel = dialog.cancel!
  expect(dialog.bodyBottom!).toBeLessThanOrEqual(confirm.y)
  expect(confirm.y + confirm.height).toBeLessThanOrEqual(panel.bottom)
  expect(cancel.y + cancel.height).toBeLessThanOrEqual(panel.bottom)
  expect(panel.top).toBeGreaterThanOrEqual(0)
  expect(panel.bottom).toBeLessThanOrEqual(STAGE_HEIGHT)
  // Both buttons are phone-sized targets.
  expect(confirm.height).toBe(RESULTS.next.height)
  expect(cancel.height).toBe(RESULTS.next.height)

  // Confirming acknowledges the −1 Star cost and spends the Hint: the
  // reveal shows the route's Entry step, aimed from where the Gate is.
  await clickStage(centreOf(confirm))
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
  await clickStage(centreOf(HUD.hint))
  await expect.poll(async () => (await debugSnapshot(page)).hintsRemaining, { timeout: 3000 }).toBe(1)
  expect((await debugUiState(page)).hintDialog.visible).toBe(false)

  // Spend the last one; the button shows the empty count and disables.
  await clickStage(centreOf(HUD.hint))
  await expect.poll(async () => (await debugUiState(page)).hintButton.label, { timeout: 3000 }).toBe('Hint 0')
  expect((await debugUiState(page)).hintButton.disabled).toBe(true)

  // A press at zero changes nothing.
  await clickStage(centreOf(HUD.hint))
  await page.waitForTimeout(250)
  expect((await debugSnapshot(page)).hintsRemaining).toBe(0)
  expect((await debugUiState(page)).hintDialog.visible).toBe(false)

  expect(consoleErrors).toEqual([])
})

test('solved state and unlocks persist across reloads', async ({ page }) => {
  const first = PLAYED_MAZES[0]!
  const firstKey = `${first.tier}:${first.number}`
  // A device that has solved the first Maze: stored under the versioned
  // progress key before the app boots, as a previous session left it.
  // This seed is deliberately a v4 payload — a device from before the
  // Custom Mazes update (ADR 0022) — so the built app's one-time
  // migration read stays exercised end to end; current seeds write v6.
  await page.addInitScript(
    (stored) => {
      window.localStorage.setItem('ringmaze.progress.v4', stored)
    },
    JSON.stringify({
      version: 4,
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

/** The gallery header's menu button, Settings one tap behind it, and
 * the settings sheet. */
const menuButton = (page: Page) => page.locator('#gallery [data-gallery-menu-open]')
const openSettings = async (page: Page): Promise<void> => {
  await menuButton(page).click()
  await page.locator('[data-gallery-menu] [data-menu-action="settings"]').click()
}
const settingsSheet = (page: Page) => page.locator('dialog.settings-sheet')

test('the built manifest serves the curated Ring Maze contract', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  await page.goto('/')

  // Read the manifest the way an installer does: fetched from the BUILT
  // app, not the source file. Regression: vite-plugin-pwa generated its
  // own manifest.webmanifest (package-name defaults, Vue-green
  // theme_color, no icons) and silently overwrote the curated public
  // copy in dist/ — the unit test on the source file could not see it.
  // The curated literals below are the independent contract from
  // public/manifest.webmanifest (pinned in tests/manifest.test.ts).
  const manifest = await page.evaluate(async () => {
    const response = await fetch('./manifest.webmanifest')
    return { status: response.status, body: (await response.json()) as Record<string, unknown> }
  })
  expect(manifest.status).toBe(200)
  expect(manifest.body.name).toBe('Ring Maze')
  expect(manifest.body.short_name).toBe('Ring Maze')
  expect(manifest.body.description).toBe('A maze of concentric rings — a circular maze game.')
  expect(manifest.body.start_url).toBe('./')
  expect(manifest.body.scope).toBe('./')
  expect(manifest.body.display).toBe('standalone')
  expect(manifest.body.orientation).toBe('any')
  expect(manifest.body.background_color).toBe('#0b1317')
  expect(manifest.body.theme_color).toBe('#0b1317')
  const icons = manifest.body.icons as Array<{ src: string; sizes: string; type: string; purpose: string }>
  expect(icons).toEqual([
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ])
  // Every icon the manifest names must actually ship in the build.
  for (const icon of icons) {
    expect(await page.request.get(`/${icon.src}`).then((r) => r.status()), icon.src).toBe(200)
  }

  // Exactly one manifest link in the built page: the handwritten one in
  // index.html. Regression: the plugin injected a second, duplicate
  // link whenever it generated its own manifest.
  expect(await page.locator('link[rel="manifest"]').count()).toBe(1)

  expect(consoleErrors).toEqual([])
})

/** The theme picker button for a choice inside the settings sheet. */
const themeChoice = (page: Page, choice: 'system' | 'light' | 'dark') =>
  settingsSheet(page).locator(`[data-theme-choice="${choice}"]`)

/** The document-level theme surfaces: root attribute and tab colour. */
const domTheme = async (page: Page): Promise<{ attr: string | null; tabColour: string | null }> =>
  page.evaluate(() => ({
    attr: document.documentElement.dataset.theme ?? null,
    tabColour: document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.getAttribute('content') ?? null,
  }))

test('the gallery menu clears the 48px targets, groups behind a divider, and is elevated', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  await page.goto('/')
  await menuButton(page).click()
  const menu = page.locator('[data-gallery-menu]')
  await expect(menu).toBeVisible()

  // One number governs the menu: 48 CSS px — the 96 stage units ≈
  // 48 px floor of ADR 0013, extended to the DOM menu by its rationale
  // (the ADR governs the in-scene buttons) — so the header trigger and
  // all three items measure at least 48 CSS px tall in the built app.
  const heights = await page.evaluate(() =>
    [...document.querySelectorAll('.menu-button, .gallery-menu-item')].map((el) => el.getBoundingClientRect().height),
  )
  expect(heights).toHaveLength(4)
  for (const height of heights) {
    expect(height, JSON.stringify(heights)).toBeGreaterThanOrEqual(48)
  }

  // The divider separates Settings from the Custom-maze pair: rendered
  // between items 1 and 2 — and it is not a control, so the focus walk
  // through the open dialog visits the three buttons and never it.
  const order = await page.evaluate(() => [...document.querySelector('.gallery-menu-items')!.children].map((el) => el.tagName))
  expect(order).toEqual(['BUTTON', 'HR', 'BUTTON', 'BUTTON'])
  // Focus starts on the first item (UA default for showModal) and the
  // tab walk cycles the three buttons — the divider never takes focus.
  // (The UA may briefly park on body between wraps; that is browser
  // behaviour, not the menu's.)
  const walk: Array<{ tag: string; action: string | null }> = []
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab')
    walk.push(
      await page.evaluate(() => ({
        tag: document.activeElement?.tagName ?? 'null',
        action: document.activeElement?.getAttribute('data-menu-action') ?? null,
      })),
    )
  }
  expect(walk.filter((step) => step.tag === 'HR')).toEqual([])
  expect(new Set(walk.map((step) => step.action).filter((action) => action !== null))).toEqual(
    new Set(['settings', 'new', 'import']),
  )

  // Elevation: the panel carries its soft shadow in the computed styles.
  const shadow = await menu.evaluate((el) => getComputedStyle(el).boxShadow)
  expect(shadow).not.toBe('none')

  expect(consoleErrors).toEqual([])
})

test('the settings sheet switches themes live and remembers the choice', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  // System (the default) resolves to the OS choice, at the root and the tab.
  let theme = await domTheme(page)
  expect(theme.attr).toBe('light')
  expect(theme.tabColour).toBe('#f1f5f6')

  // The sheet opens from the gallery header, as a real dialog.
  await openSettings(page)
  const sheet = settingsSheet(page)
  await expect(sheet).toBeVisible()
  // Three choices; System is the picked one on a fresh device.
  for (const choice of ['system', 'light', 'dark'] as const) {
    await expect(themeChoice(page, choice)).toBeVisible()
  }
  await expect(themeChoice(page, 'system')).toHaveAttribute('aria-pressed', 'true')

  // Picking Dark restyles the document live: root attribute, tab colour
  // and the manifest's theme_colour — no reload anywhere.
  await themeChoice(page, 'dark').click()
  await expect(themeChoice(page, 'dark')).toHaveAttribute('aria-pressed', 'true')
  await expect(themeChoice(page, 'system')).toHaveAttribute('aria-pressed', 'false')
  theme = await domTheme(page)
  expect(theme.attr).toBe('dark')
  expect(theme.tabColour).toBe('#0b1317')
  const manifestColour = await page.evaluate(async () => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
    if (link === null) return null
    const manifest = (await fetch(link.href).then((r) => r.json())) as { theme_color?: string }
    return manifest.theme_color ?? null
  })
  expect(manifestColour).toBe('#0b1317')

  // The scene restyled without a reload: the same running game now
  // reports the dark palette through the debug hook.
  await expect
    .poll(async () => (await debugUiState(page)).theme, { timeout: 3000 })
    .toBe('dark')

  // The gallery's Tier sections wear their Tier's accent from the active
  // palette: three loaded sections, three distinct header colours.
  const tierHeaderColours = await page.evaluate(() =>
    [...document.querySelectorAll('#gallery .tier-name')].map((el) => getComputedStyle(el).color),
  )
  expect(new Set(tierHeaderColours).size).toBe(tierHeaderColours.length)

  // The choice persists: a reload comes back Dark.
  await page.reload()
  await expect(page.locator('#gallery')).toBeVisible()
  theme = await domTheme(page)
  expect(theme.attr).toBe('dark')
  expect(theme.tabColour).toBe('#0b1317')
  await openSettings(page)
  await expect(themeChoice(page, 'dark')).toHaveAttribute('aria-pressed', 'true')

  // Back to System: it follows the OS, live — flipping the OS scheme
  // re-resolves without anyone touching the sheet.
  await themeChoice(page, 'system').click()
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect
    .poll(async () => (await domTheme(page)).attr, { timeout: 3000 })
    .toBe('dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect
    .poll(async () => (await domTheme(page)).attr, { timeout: 3000 })
    .toBe('light')

  expect(consoleErrors).toEqual([])
})

test('reset progress asks for confirmation, then clears results and keeps preferences', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  // A device with solved progress, a spent Hint acknowledgement, the
  // coach completed and a chosen theme: exactly what a reset must
  // separate. (Stored under the current v6 key, the shape a previous
  // session of this build leaves.)
  const first = PLAYED_MAZES[0]!
  const firstKey = `${first.tier}:${first.number}`
  await page.addInitScript(
    (stored) => {
      window.localStorage.setItem(stored.key, stored.progress!)
      window.localStorage.setItem('ringmaze.preferences.v1', stored.preferences!)
    },
    {
      key: PROGRESS_STORAGE_KEY,
      progress: JSON.stringify({
        version: 6,
        bestStars: { [firstKey]: 3 },
        bestSolveTimeMs: { [firstKey]: 4210 },
        hintConfirmed: true,
        coachSeen: true,
        tierUnlocksSeen: 0,
        customs: {},
      }),
      preferences: JSON.stringify({ version: 1, theme: 'dark', sound: true }),
    },
  )
  await page.goto('/')
  const cards = page.locator('#gallery .maze-card')
  await expect(lifetimeTotal(page)).toHaveText(`★ 3 / ${PLAYED_MAZES.length * 3}`)

  // Reset asks first: the confirmation view appears, nothing is wiped.
  await openSettings(page)
  const sheet = settingsSheet(page)
  await expect(sheet).toBeVisible()
  await sheet.locator('[data-settings-action="reset"]').click()
  const confirmView = sheet.locator('[data-settings-view="reset-confirm"]')
  await expect(confirmView).toBeVisible()
  await expect(lifetimeTotal(page)).toHaveText(`★ 3 / ${PLAYED_MAZES.length * 3}`)

  // Cancelling wipes nothing.
  await sheet.locator('[data-settings-action="reset-cancel"]').click()
  await expect(sheet).not.toBeVisible()
  await expect(lifetimeTotal(page)).toHaveText(`★ 3 / ${PLAYED_MAZES.length * 3}`)

  // Confirming wipes the results and the device flags…
  await openSettings(page)
  await sheet.locator('[data-settings-action="reset"]').click()
  await sheet.locator('[data-settings-action="reset-confirm"]').click()
  await expect(lifetimeTotal(page)).toHaveText(`★ 0 / ${PLAYED_MAZES.length * 3}`)
  await expect(cards.first()).toBeEnabled()
  await expect(cards.nth(1)).toBeDisabled()
  const progress = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? '{}'), PROGRESS_STORAGE_KEY)
  expect(progress.bestStars).toEqual({})
  // The coach flag clears with the results: the first-run coach would
  // show again on Maze 1.
  expect(progress.coachSeen).toBe(false)
  // …while keeping the Hint acknowledgement and the theme.
  expect(progress.hintConfirmed).toBe(true)
  const preferences = await page.evaluate(() => JSON.parse(window.localStorage.getItem('ringmaze.preferences.v1') ?? '{}'))
  expect(preferences.theme).toBe('dark')
  expect((await domTheme(page)).attr).toBe('dark')

  expect(consoleErrors).toEqual([])
})

test('the reduced-motion preference reaches the scene as a flag', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect
    .poll(async () => (await debugUiState(page)).reducedMotion, { timeout: 3000 })
    .toBe(true)
  // The OS preference changing live reaches the running scene too.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect
    .poll(async () => (await debugUiState(page)).reducedMotion, { timeout: 3000 })
    .toBe(false)
})

/** The settings sheet's sound row (ticket #14). */
const soundToggle = (page: Page) => settingsSheet(page).locator('[data-settings-action="sound"]')

test('sound unlocks on the first gesture and the toggle persists', async ({ page }) => {
  const consoleProblems: string[] = []
  page.on('console', (msg) => {
    // The autoplay acceptance criterion: no blocked-autoplay or audio
    // warnings of any kind, alongside the usual clean-console bar.
    if (msg.type() === 'error' || /autoplay|audiocontext|play\(\)/i.test(msg.text())) {
      consoleProblems.push(`${msg.type()}: ${msg.text()}`)
    }
  })
  page.on('pageerror', (error) => consoleProblems.push(error.message))

  await page.goto('/')
  // A fresh device: sound is on, but no AudioContext exists yet — audio
  // waits for the first user gesture (spec), so no browser could warn
  // about blocked autoplay.
  let sound = (await debugUiState(page)).sound
  expect(sound.enabled).toBe(true)
  expect(sound.unlocked).toBe(false)
  expect(sound.contextState).toBe('unavailable')

  // The first gesture (a drag on the canvas, coach showing as on a
  // fresh device): the context is created inside the gesture and runs.
  await openMazeFromGallery(page)
  const canvas = page.locator('#game canvas')
  const box = (await canvas.boundingBox()) as { x: number; y: number; width: number }
  const band = (maze.inner.outerWall.radius + maze.outer.outerWall.radius) / 2
  const from = clientPoint(box, stagePoint(band, -Math.PI / 6))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  const to = clientPoint(box, stagePoint(band, Math.PI / 3))
  await page.mouse.move(to.x, to.y, { steps: 10 })
  await page.mouse.up()
  await expect
    .poll(async () => (await debugUiState(page)).sound.contextState, { timeout: 3000 })
    .toBe('running')
  sound = (await debugUiState(page)).sound
  expect(sound.enabled).toBe(true)
  expect(sound.unlocked).toBe(true)

  // Release the Ball (aligning an Entry Gate first, as a player does):
  // the release cue, and the gate cue once the Ball passes the Entry
  // Gate, now run for real through the Web Audio backend — any synthesis
  // error would surface as a page error below.
  await alignSpout(page)
  const spout = clientPoint(box, drawn({ x: maze.spout.x, y: maze.spout.y }))
  await page.mouse.click(spout.x, spout.y)
  await expect
    .poll(async () => (await debugSnapshot(page)).ball.state, { timeout: 3000 })
    .toBe('free')
  // The cues play while the Ball flies; wait for it to come to rest
  // before leaving the Attempt.
  await expect
    .poll(
      async () => {
        const ball = (await debugSnapshot(page)).ball
        return Math.hypot(ball.vx, ball.vy)
      },
      { timeout: 8000 },
    )
    .toBeLessThan(20)

  // Back out to the Gallery through the HUD back button, then flip the
  // toggle in the settings sheet: pressed means on, the click persists
  // the preference, and the engine mutes live.
  const back = clientPoint(box, centreOf(HUD.back))
  await page.mouse.click(back.x, back.y)
  await expect
    .poll(async () => page.evaluate(() => window.__ringmazeDebug?.getPhase()), { timeout: 3000 })
    .toBe('gallery')
  await openSettings(page)
  await expect(soundToggle(page)).toBeVisible()
  await expect(soundToggle(page)).toHaveAttribute('aria-pressed', 'true')
  await soundToggle(page).click()
  await expect(soundToggle(page)).toHaveAttribute('aria-pressed', 'false')
  expect((await debugUiState(page)).sound.enabled).toBe(false)
  const stored = await page.evaluate(() =>
    JSON.parse(window.localStorage.getItem('ringmaze.preferences.v1') ?? '{}'),
  )
  expect(stored.sound).toBe(false)

  expect(consoleProblems).toEqual([])
})

test('on a phone the stage fills the width, sits centred, and every target clears the minimum', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await openMazeFromGallery(page)
  const box = (await page.locator('#game canvas').boundingBox()) as CanvasBox

  // The page's own padding aside, the stage is the phone's width —
  // centred, so what is letterboxed is even — at the exact 9:16 ratio.
  expect(box.width).toBeGreaterThan(390 * 0.95)
  expect(Math.abs(box.x - (390 - box.width) / 2)).toBeLessThan(2)
  expect(box.width / box.height).toBeCloseTo(STAGE_WIDTH / STAGE_HEIGHT, 2)
  // What that makes of the targets, read from the real canvas: every
  // button is at least 44 CSS px tall and the Spout's tap target at least
  // 48 px across (Apple's 44 pt, Material's 48 dp).
  const scale = box.width / STAGE_WIDTH
  for (const button of [HUD.back, HUD.hint, RESULTS.next, RESULTS.replay, RESULTS.gallery]) {
    expect(button.height * scale, JSON.stringify(button)).toBeGreaterThanOrEqual(44)
  }
  expect(2 * SPOUT_HIT_RADIUS * scale).toBeGreaterThanOrEqual(48)
  // The Maze is drawn in the middle band of the screen — not its top
  // third — and its name sits under the HUD: the same name its Gallery
  // card carries.
  const mazeCentreY = box.y + drawn(maze.centre).y * (box.height / STAGE_HEIGHT)
  expect(mazeCentreY / 844).toBeGreaterThan(0.38)
  expect(mazeCentreY / 844).toBeLessThan(0.52)
  // (The scene draws it on its next frame.)
  await expect.poll(async () => (await debugUiState(page)).mazeTitle).toBe('Warm-Up 1')

  expect(consoleErrors).toEqual([])
})

test.describe('with the reduced-motion preference on', () => {
  test.use({ reducedMotion: 'reduce' })

  test('the first gesture after opening a Maze lands where the Maze is drawn', async ({ page }) => {
    // Regression. The reduced-motion stylesheet used to shorten
    // transitions to 0.01ms rather than remove them, which created one on
    // every property; Phaser placed its canvas and measured it in the
    // same frame — before the transition had moved it — then mapped every
    // pointer to where the canvas had been. In headless Chromium the drag
    // below was dead for the first 1.5–3.5 s after the Maze opened.
    await page.goto('/')
    await openMazeFromGallery(page)
    expect((await debugUiState(page)).reducedMotion).toBe(true)
    // No settling pause: the very first gesture, at once.
    const box = (await page.locator('#game canvas').boundingBox()) as CanvasBox
    const from = -Math.PI / 6
    const to = Math.PI / 3
    await dragOuterBand(page, box, from, to)
    const after = await debugSnapshot(page)
    expect(after.rings.outer.angle).toBeCloseTo(to - from, 1)
    expect(after.rings.inner.angle).toBe(0)
  })
})

test('a gesture lands where the canvas is drawn, even after a style moved it under Phaser', async ({ page }) => {
  // Phaser maps pointers through the canvas's place on the page, which it
  // measures as it resizes. Give the canvas the kind of transition a page
  // style or a browser extension might, so the measurement runs while the
  // canvas is still moving, then resize: Phaser's own re-check only acts
  // when the parent box changes again, so without the scene re-reading
  // the bounds, every gesture from here on would land where the canvas
  // was.
  await page.goto('/')
  await page.addStyleTag({
    content: '#game canvas { transition: margin 600ms linear, width 600ms linear, height 600ms linear !important; }',
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await openMazeFromGallery(page)
  // The canvas keeps moving well past the 900 ms a fixed wait allowed —
  // dragging it while it moves sweeps less than the chord's angle, which
  // is the flake this replaces (issue #35). Wait for the place instead,
  // and for Phaser to believe it.
  const box = await stillCanvasBox(page)
  const from = -Math.PI / 4
  const to = Math.PI / 4
  await dragOuterBand(page, box, from, to)
  const after = await debugSnapshot(page)
  expect(after.rings.outer.angle).toBeCloseTo(to - from, 1)
  expect(after.rings.inner.angle).toBe(0)
})

test('a mouse press on Back does not swallow the next gesture', async ({ page }) => {
  // Regression. Back acts on the press, which puts the Gallery under the
  // pointer; the mouse-up then lands on the Gallery, so Phaser reports it
  // as POINTER_UP_OUTSIDE. The scene's "a button owns this gesture" flag
  // was cleared on POINTER_UP only: it stayed set, and the next tap or
  // drag in the next Maze did nothing.
  await page.goto('/')
  await openMazeFromGallery(page)
  const box = (await page.locator('#game canvas').boundingBox()) as CanvasBox
  const back = clientPoint(box, centreOf(HUD.back))
  await page.mouse.move(back.x, back.y)
  await page.mouse.down()
  await page.mouse.up()
  await expect
    .poll(async () => page.evaluate(() => window.__ringmazeDebug?.getPhase()), { timeout: 3000 })
    .toBe('gallery')

  // Back in: the very next gesture counts…
  await openMazeFromGallery(page)
  const reopened = (await page.locator('#game canvas').boundingBox()) as CanvasBox
  const from = -Math.PI / 6
  const to = Math.PI / 6
  await dragOuterBand(page, reopened, from, to)
  expect((await debugSnapshot(page)).rings.outer.angle).toBeCloseTo(to - from, 1)
  // …and so does the one after it: the release tap.
  await alignSpout(page)
  const spout = clientPoint(reopened, drawn({ x: maze.spout.x, y: maze.spout.y }))
  await page.mouse.click(spout.x, spout.y)
  await expect
    .poll(async () => (await debugSnapshot(page)).ball.state, { timeout: 3000 })
    .toBe('free')
})

test('a drag released off the canvas ends there: the Ring does not follow the mouse back', async ({ page }) => {
  // With a mouse the pointer can leave the canvas mid-drag and be
  // released beside it (the letterbox bar on a desktop). That release is
  // a POINTER_UP_OUTSIDE too; it must end the Maze's gesture as a release
  // on the canvas would, or the Ring keeps turning under a mouse that is
  // no longer held down.
  await page.goto('/')
  await openMazeFromGallery(page)
  const box = (await page.locator('#game canvas').boundingBox()) as CanvasBox
  const start = clientPoint(box, stagePoint(OUTER_BAND, -Math.PI / 6))
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  // Sweep to the canvas's right edge and 60 px past it, and lift there.
  const outside = { x: box.x + box.width + 60, y: start.y }
  await page.mouse.move(outside.x, outside.y, { steps: 8 })
  await page.mouse.up()
  const released = await debugSnapshot(page)
  expect(released.activeRing).toBeNull()
  expect(released.rings.outer.angle).not.toBe(0)
  // The pointer comes back over the Maze with no button held: nothing turns.
  await page.mouse.move(start.x, start.y, { steps: 6 })
  await page.waitForTimeout(100)
  expect((await debugSnapshot(page)).rings.outer.angle).toBeCloseTo(released.rings.outer.angle, 5)
})
