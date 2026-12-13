import { expect, type Page } from '@playwright/test'
import { planFromRoute } from '../tests/helpers/routes'
import type { Route } from '../src/content/solver'
import { onStage } from '../src/presentation/layout'
import { STAGE_WIDTH } from '../src/session/stage'

/**
 * The browser twin of the headless route driver (src/content/simulate.ts),
 * scoped to what the Custom Maze loop e2e drives: a Warm-Up-shaped custom —
 * the checked-in Warm-Up 1 clone the spec's device-seed decision names —
 * played to Home through the real pointer path, from its verified Route.
 *
 * The prior art is glossary-shots.spec.ts's solveViaRoute, which plays all
 * sixty played Mazes this way (including the Black Hole orbit ending and
 * the Moat recovery this helper omits: a Warm-Up clone validated by the
 * solver never needs them, and a stall here must fail loudly, not be
 * papered over with a recovery turn).
 *
 * No wall-clock waits on the game: every wait polls the debug snapshot
 * for a condition, with a generous-but-bounded timeout. The pacing drags
 * run at the reference turning speed, one-to-one, so no flick velocity
 * is injected — exactly the driver the Routes were validated with.
 */

/** The hub Pocket sits at 12 o'clock (the generator's fixed seat). */
const HUB_POCKET_ANGLE = -Math.PI / 2

/** Drag radius inside each Ring's band (stage units — the driver's values). */
const DRAG_RADIUS = { inner: 100, outer: 185 } as const
/** Pointer polar starting angle per Ring. */
const DRAG_START_POLAR = { inner: Math.PI / 4, outer: 0 } as const
/** Pointer arc per move; small enough to stay one-to-one. */
const MOVE_STEP_RAD = 0.1
/** Settling time after a drag's last move (a stopped drag is not a flick). */
const HOLD_MS = 260
/** The reference pace the Routes were validated at (rad/s). */
const REFERENCE_RAD_PER_S = 2
/** Below this speed (stage units/s) the Ball counts as at rest. */
const CALM_SPEED = 15
/** The route driver's seat test (shared with session/hints by import). */
const SEAT_TOLERANCE = 6

/** The slice of the app's Maze model the driver aims with. */
interface LiteMaze {
  centre: { x: number; y: number }
  spout: { x: number; y: number }
  inner: { innerWall: { radius: number } }
  pockets: { angle: number; halfAngle: number }[]
}

interface LiteSnapshot {
  phase: string
  result: string | null
  outerAngle: number
  innerAngle: number
  ball: { x: number; y: number; vx: number; vy: number; radius: number; state: string; region: string }
  spoutReady: boolean
  maze: LiteMaze
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

const wrapToPi = (angle: number): number => {
  const wrapped = angle % (Math.PI * 2)
  return wrapped > Math.PI ? wrapped - Math.PI * 2 : wrapped < -Math.PI ? wrapped + Math.PI * 2 : wrapped
}

const snap = (page: Page): Promise<LiteSnapshot> =>
  page.evaluate(() => {
    const hook = window.__ringmazeDebug
    if (!hook) throw new Error('no debug hook')
    const s = hook.getSnapshot()
    if (!s) throw new Error('no open Attempt (the Gallery is showing)')
    return {
      phase: s.phase,
      result: s.result,
      outerAngle: s.rings.outer.angle,
      innerAngle: s.rings.inner.angle,
      ball: { ...s.ball },
      spoutReady: s.spoutReady,
      maze: s.maze as unknown as LiteMaze,
    }
  })

const phase = async (page: Page): Promise<string> =>
  (await page.evaluate(() => window.__ringmazeDebug?.getPhase())) ?? 'none'

/** Wait until a snapshot predicate holds, or fail naming what stalled. */
const waitFor = async (
  page: Page,
  done: (s: LiteSnapshot) => boolean,
  timeoutMs: number,
  what: string,
): Promise<LiteSnapshot> => {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const s = await snap(page)
    if (done(s)) return s
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}: ball ${JSON.stringify(s.ball)}`)
    await page.waitForTimeout(120)
  }
}

const speedOf = (s: LiteSnapshot): number => Math.hypot(s.ball.vx, s.ball.vy)
const ballPolar = (s: LiteSnapshot): number => Math.atan2(s.ball.y - s.maze.centre.y, s.ball.x - s.maze.centre.x)
const ballRadius = (s: LiteSnapshot): number => Math.hypot(s.ball.x - s.maze.centre.x, s.ball.y - s.maze.centre.y)

/** A paced one-to-one drag turning `ring` by signed radians `delta`: the
 * browser twin of the headless driver's turnBy — reference pace, hold
 * before the lift. `watched` stops the drag the moment its condition
 * holds (a careful player stops turning when the Ball responds). */
const pacedTurn = async (
  page: Page,
  box: Box,
  maze: LiteMaze,
  ring: 'outer' | 'inner',
  delta: number,
  watched?: (s: LiteSnapshot) => boolean,
  budgetMs = 30_000,
  radPerS = REFERENCE_RAD_PER_S,
): Promise<void> => {
  if (delta === 0) return
  const scale = box.width / STAGE_WIDTH
  const radius = ring === 'outer' ? DRAG_RADIUS.outer : DRAG_RADIUS.inner
  const startPolar = DRAG_START_POLAR[ring]
  const pointAtPolar = (polar: number): { x: number; y: number } => {
    // The scene draws the Maze lower than its coordinates (ADR 0013); the
    // drag aims at the drawn position, through the same onStage mapping
    // the layout and the scene share.
    const drawn = onStage({
      x: maze.centre.x + radius * Math.cos(polar),
      y: maze.centre.y + radius * Math.sin(polar),
    })
    return { x: box.x + drawn.x * scale, y: box.y + drawn.y * scale }
  }
  const start = pointAtPolar(startPolar)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  let done = 0
  let spentMs = 0
  while (Math.abs(done) < Math.abs(delta) - 1e-9 && spentMs < budgetMs) {
    if (watched) {
      const s = await snap(page)
      if (watched(s)) break
    }
    const step = Math.sign(delta) * Math.min(Math.abs(delta) - Math.abs(done), MOVE_STEP_RAD)
    const moveMs = (Math.abs(step) / radPerS) * 1000
    const next = pointAtPolar(startPolar + done + step)
    await page.mouse.move(next.x, next.y)
    await page.waitForTimeout(moveMs)
    done += step
    spentMs += moveMs
  }
  await page.waitForTimeout(HOLD_MS)
  const end = pointAtPolar(startPolar + done)
  await page.mouse.move(end.x, end.y)
  await page.mouse.up()
}

/** Half a CSS pixel: the tolerance between a measured box and Phaser's. */
const BOUNDS_TOLERANCE = 0.5

/** The canvas's own rect and the place Phaser maps pointers through, read
 * together: two reads would race a canvas that is still moving. */
const canvasPlace = async (page: Page): Promise<{ box: Box; offBy: number }> =>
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
 * then for Phaser to believe the place measured (issue #35). Without
 * it, the release tap lands next to the Spout and the Attempt never
 * starts.
 */
const stillCanvasBox = async (page: Page): Promise<Box> => {
  await page.waitForFunction(
    () => {
      const canvas = document.querySelector('#game canvas')
      if (canvas === null) {
        return false
      }
      return document.getAnimations().every((animation) => {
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

/**
 * Play the open Maze to Home through its verified Route, then wait for
 * the Results card. `route` is the Maze's checked-in or verified Route —
 * content, exactly as the storage seam or the played set holds it.
 */
export const solveViaRoute = async (page: Page, route: Route): Promise<void> => {
  const p = planFromRoute(route)
  const box = await stillCanvasBox(page)
  const s0 = await snap(page)
  const maze = s0.maze
  const chuteHalf = maze.pockets.find((c) => Math.abs(wrapToPi(c.angle - HUB_POCKET_ANGLE)) < 1e-6)?.halfAngle ?? 0.35
  const isHome = (cur: LiteSnapshot): boolean => cur.ball.state === 'home'
  const seated = (cur: LiteSnapshot): boolean =>
    cur.ball.region === 'inner' &&
    ballRadius(cur) <= maze.inner.innerWall.radius + cur.ball.radius + SEAT_TOLERANCE &&
    Math.abs(wrapToPi(ballPolar(cur) - HUB_POCKET_ANGLE)) <= chuteHalf - 0.02

  // Pre-release alignments (free and uncounted).
  {
    const probe = {
      box,
      scale: box.width / STAGE_WIDTH,
      spout: maze.spout,
      centre: maze.centre,
      angles: { outer: s0.outerAngle, inner: s0.innerAngle },
      spoutReady: s0.spoutReady,
      plan: { entry: p.entry.rotation, transfer: p.transfer.rotation, drop: p.drop.rotation, carry: p.carry?.rotation ?? null },
    }
    console.log(`[loop] start: ${JSON.stringify(probe)}`)
  }
  await pacedTurn(page, box, maze, 'outer', p.entry.rotation)
  await pacedTurn(page, box, maze, 'inner', p.transfer.rotation)
  const aligned = await snap(page)
  console.log(`[loop] aligned: outer ${aligned.outerAngle.toFixed(4)} inner ${aligned.innerAngle.toFixed(4)} spoutReady ${aligned.spoutReady} phase ${aligned.phase}`)

  // Release through the real pointer path — aimed at the Spout as DRAWN
  // (the layout's onStage offset), the way the smoke suite aims it.
  const scale = box.width / STAGE_WIDTH
  const drawn = onStage({ x: maze.spout.x + 6, y: maze.spout.y - 4 })
  const releasePoint = { x: box.x + drawn.x * scale, y: box.y + drawn.y * scale }
  await page.mouse.move(releasePoint.x, releasePoint.y)
  await page.mouse.down()
  await page.waitForTimeout(80)
  await page.mouse.up()
  await expect.poll(async () => phase(page), { timeout: 4000 }).toBe('running')

  // Settle into the rim Pocket (or through, when a Gate covers it).
  await waitFor(
    page,
    (cur) =>
      isHome(cur) || cur.ball.region === 'moat' || cur.ball.region === 'inner' || (cur.ball.region === 'outer' && speedOf(cur) < 6 && ballRadius(cur) < 215),
    8000,
    'the rim Pocket',
  )
  console.log(`[loop] pocket: ${JSON.stringify((await snap(page)).ball)}`)
  if (isHome(await snap(page))) {
    await expectResultsSolved(page)
    return
  }

  // Drop: sweep the first moat-wall Gate under the Pocketed Ball — the
  // full planned sweep, so the Gate cannot stop half-open.
  let s = await snap(page)
  if (s.ball.region === 'outer' && p.drop.rotation !== 0) {
    await pacedTurn(page, box, maze, 'outer', p.drop.rotation, undefined, 30_000)
  }
  s = await waitFor(
    page,
    (cur) => isHome(cur) || cur.ball.region === 'inner' || (cur.ball.region === 'moat' && speedOf(cur) < 8),
    9000,
    'the Transfer',
  )
  console.log(`[loop] transfer: ${JSON.stringify(s.ball)}`)
  if (isHome(s)) {
    await expectResultsSolved(page)
    return
  }
  if (s.ball.region === 'moat') {
    throw new Error(`the drop left the Ball resting in the Moat — not a Warm-Up-shaped solve: ${JSON.stringify(s.ball)}`)
  }

  // Let the Ball come to rest in the Inner Ring.
  s = await waitFor(page, (cur) => isHome(cur) || speedOf(cur) < CALM_SPEED, 6000, 'the Inner Ring settle')
  console.log(`[loop] settle: ${JSON.stringify(s.ball)}`)
  if (isHome(s)) {
    await expectResultsSolved(page)
    return
  }

  // Carry: the Paddle sweeps the Ball into the chute — the validated
  // route's sweep, executed exactly. A route with no carry expected a
  // self-seating Ball; a real-time drag can drop it a hand's width off,
  // so plough it back at once, the way the Inner Paddle carries a
  // carried route's Ball, watched so the turn breaks on the seat.
  if (p.carry !== null) {
    await pacedTurn(page, box, maze, 'inner', p.carry.rotation, undefined, 30_000)
    s = await snap(page)
    console.log(`[loop] carry: ${JSON.stringify(s.ball)}`)
    if (isHome(s)) {
      await expectResultsSolved(page)
      return
    }
    s = await waitFor(page, (cur) => isHome(cur) || (seated(cur) && speedOf(cur) < CALM_SPEED), 6000, 'the chute rest')
    console.log(`[loop] chute rest: ${JSON.stringify(s.ball)}`)
    if (isHome(s)) {
      await expectResultsSolved(page)
      return
    }
  } else if (!seated(s)) {
    const dir = wrapToPi(HUB_POCKET_ANGLE - ballPolar(s)) >= 0 ? 1 : -1
    await pacedTurn(page, box, maze, 'inner', dir * Math.PI * 2, (cur) => isHome(cur) || seated(cur), 40_000)
    s = await snap(page)
    console.log(`[loop] plough: ${JSON.stringify(s.ball)}`)
    if (isHome(s)) {
      await expectResultsSolved(page)
      return
    }
    s = await waitFor(page, (cur) => isHome(cur) || (seated(cur) && speedOf(cur) < CALM_SPEED), 6000, 'the improvised chute rest')
    console.log(`[loop] improvised chute rest: ${JSON.stringify(s.ball)}`)
    if (isHome(s)) {
      await expectResultsSolved(page)
      return
    }
  }
  if (!seated(s)) throw new Error(`the Ball never seated itself: ${JSON.stringify(s.ball)}`)

  // Home: the nearest home Gate, shortest way round, turned slowly — a
  // long sweep at reference pace drags the seated Ball out of the chute.
  const ball = ballPolar(s)
  const innerAngle = (await snap(page)).innerAngle
  const homeGates = await homeGateAngles(page)
  let best: { rotation: number } | null = null
  for (const gateAngle of homeGates) {
    const raw = wrapToPi(ball - (gateAngle + innerAngle))
    if (best === null || Math.abs(raw) < Math.abs(best.rotation)) best = { rotation: raw }
  }
  if (best === null) throw new Error('no home Gate')
  await pacedTurn(page, box, maze, 'inner', best.rotation, (cur) => isHome(cur), 60_000, 0.7)
  await waitFor(page, (cur) => isHome(cur) || cur.phase !== 'running', 8000, 'Home')
  const final = await snap(page)
  if (!isHome(final)) {
    throw new Error(
      `the home turn ended the Attempt (${final.phase}, ${final.result}) before Home: ball ${JSON.stringify(final.ball)}`,
    )
  }
  await expectResultsSolved(page)
}

/** Results must be showing a SOLVED Attempt: a failed Attempt also shows
 * the Results card, and ending the loop there would be silently wrong. */
const expectResultsSolved = async (page: Page): Promise<void> => {
  await expect
    .poll(
      async () => {
        const s = await snap(page)
        return s.phase === 'results' && s.result === 'solved'
      },
      { timeout: 8000, intervals: [200] },
    )
    .toBe(true)
}

/** The Inner Ring's home Gates' own angles, from the live snapshot. */
const homeGateAngles = async (page: Page): Promise<number[]> =>
  page.evaluate(() => {
    const s = window.__ringmazeDebug!.getSnapshot()
    return (s!.maze.inner.innerWall.gates as readonly { angle: number }[]).map((gate) => gate.angle)
  })
