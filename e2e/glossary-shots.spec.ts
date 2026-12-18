import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { playedContent } from './played-content'
import { planFromRoute } from '../tests/helpers/routes'
import { HUD, HUD_READOUTS, RESULTS, RESULT_ROWS, RESULTS_CARD, centreOf, frameOf, onStage, spoutTargetOnStage, type StagePoint, type StageRect } from '../src/presentation/layout'
import { PROGRESS_STORAGE_KEY, PROGRESS_STORAGE_VERSION } from '../src/session/progress'
import { STAGE_WIDTH } from '../src/session/stage'

/**
 * The UI glossary screenshot capture (docs/ui/): every screen's annotated
 * elements, shot through the real built app the way a player drives it.
 *
 * Not part of the smoke check: skipped on CI (`pnpm smoke` in a workflow
 * never runs it); run locally with
 *   pnpm exec playwright test e2e/glossary-shots.spec.ts --project=chromium
 *
 * Each screenshot lands in docs/ui/<name>.png with a sidecar
 * docs/ui/annotations/<name>.json of numbered element anchors (CSS px);
 * scripts/render-ui-annotations.mjs renders the marked-up versions.
 */
test.skip(process.env.CI === 'true', 'the UI glossary capture runs locally only')

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })

const OUT = path.join('docs', 'ui')
const ANN = path.join(OUT, 'annotations')
const DSF = 2

/** The played set (checked-in Maze files, routes and pars). */
const PLAYED = playedContent().playedMazes()
const HUB_POCKET_ANGLE = -Math.PI / 2
const SEAT_TOLERANCE = 6

/** One marked element: its glossary term, an anchor point in CSS px, and
 * an optional badge offset (the badge draws there, a leader line joins
 * them). `see` cross-references an existing glossary entry. */
interface Mark {
  term: string
  x: number
  y: number
  dx?: number
  dy?: number
  see?: string
}

/** The slice of the app's Maze model the drivers aim with. */
interface LiteMaze {
  centre: { x: number; y: number }
  spout: { x: number; y: number }
  inner: {
    outerWall: { radius: number; gates: { angle: number; halfAngle: number }[] }
    innerWall: { radius: number; gates: { angle: number; halfAngle: number }[] }
  }
  outer: {
    outerWall: { radius: number; gates: { angle: number; halfAngle: number }[] }
    innerWall: { radius: number; gates: { angle: number; halfAngle: number }[] }
  }
  pockets: { angle: number; halfAngle: number }[]
}

interface LiteSnapshot {
  phase: string
  result: string | null
  outerAngle: number
  innerAngle: number
  ball: { x: number; y: number; vx: number; vy: number; radius: number; state: string; region: string }
  solveTimeMs: number
  hintsRemaining: number
  hint: { ring: string; wall: string; gateAngle: number } | null
  spoutReady: boolean
  timerRemainingMs: number | null
  maze: LiteMaze
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** The Maze model's rings and pockets as the structure capture aims with. */
interface StructureRing {
  outerWall: { radius: number; gates: { angle: number; halfAngle: number }[] }
  innerWall: { radius: number; gates: { angle: number; halfAngle: number }[] }
  paddles: { angle: number; innerRadius: number; outerRadius: number }[]
  traps: { angle: number; halfAngle: number; innerRadius: number; outerRadius: number }[]
}
interface StructurePocket {
  angle: number
  halfAngle: number
  innerRadius: number
  outerRadius: number
}

const wrapToPi = (angle: number): number => {
  const wrapped = angle % (Math.PI * 2)
  return wrapped > Math.PI ? wrapped - Math.PI * 2 : wrapped < -Math.PI ? wrapped + Math.PI * 2 : wrapped
}

test('captures the UI glossary screenshots', async ({ page }) => {
  test.setTimeout(900_000)
  await mkdir(ANN, { recursive: true })
  const consoleErrors: string[] = []
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  let vp = { w: 390, h: 844 }
  const shoot = async (name: string, marks: Mark[]): Promise<void> => {
    await page.screenshot({ path: path.join(OUT, `${name}.png`) })
    await writeFile(
      path.join(ANN, `${name}.json`),
      `${JSON.stringify({ name, width: vp.w, height: vp.h, dsf: DSF, marks }, null, 2)}\n`,
    )
  }

  // --- Browser-side probe and geometry helpers ---------------------------

  const snap = (): Promise<LiteSnapshot> =>
    page.evaluate(() => {
      const hook = (window as unknown as { __ringmazeDebug?: { getSnapshot(): unknown } }).__ringmazeDebug
      if (!hook) throw new Error('no debug hook')
      const s = hook.getSnapshot() as {
        phase: string
        result: string | null
        rings: { outer: { angle: number }; inner: { angle: number } }
        ball: LiteSnapshot['ball']
        solveTimeMs: number
        hintsRemaining: number
        hint: LiteSnapshot['hint']
        spoutReady: boolean
        timerRemainingMs: number | null
        maze: LiteMaze
      }
      return {
        phase: s.phase,
        result: s.result,
        outerAngle: s.rings.outer.angle,
        innerAngle: s.rings.inner.angle,
        ball: { ...s.ball },
        solveTimeMs: s.solveTimeMs,
        hintsRemaining: s.hintsRemaining,
        hint: s.hint ? { ring: s.hint.ring, wall: s.hint.wall, gateAngle: s.hint.gateAngle } : null,
        spoutReady: s.spoutReady,
        timerRemainingMs: s.timerRemainingMs,
        maze: s.maze as unknown as LiteMaze,
      }
    })

  const uiDialog = (): Promise<{
    visible: boolean
    panelTop: number | null
    panelBottom: number | null
    bodyBottom: number | null
    confirm?: StageRect
    cancel?: StageRect
  }> =>
    page.evaluate(() => {
      const hook = (window as unknown as { __ringmazeDebug?: { getUiState(): unknown } }).__ringmazeDebug
      if (!hook) throw new Error('no debug hook')
      const d = (
        hook.getUiState() as {
          hintDialog: {
            visible: boolean
            panel: { top: number; bottom: number } | null
            bodyBottom: number | null
            confirm: StageRect | null
            cancel: StageRect | null
          }
        }
      ).hintDialog
      return {
        visible: d.visible,
        panelTop: d.panel?.top ?? null,
        panelBottom: d.panel?.bottom ?? null,
        bodyBottom: d.bodyBottom,
        confirm: d.confirm ?? undefined,
        cancel: d.cancel ?? undefined,
      }
    })

  const phase = async (): Promise<string> =>
    (await page.evaluate(() => (window as unknown as { __ringmazeDebug?: { getPhase(): string } }).__ringmazeDebug?.getPhase())) ??
    'none'

  const canvasBox = async (): Promise<Box> => {
    const box = (await page.locator('#game canvas').boundingBox()) as Box | null
    expect(box, 'the game canvas must be on screen').not.toBeNull()
    return box!
  }

  const stageToClient = (box: Box, stage: StagePoint): { x: number; y: number } => {
    const scale = box.width / STAGE_WIDTH
    return { x: box.x + stage.x * scale, y: box.y + stage.y * scale }
  }

  const clientOf = (box: Box, mazePoint: StagePoint): { x: number; y: number } => stageToClient(box, onStage(mazePoint))

  const clickStage = async (box: Box, stage: StagePoint): Promise<void> => {
    const point = stageToClient(box, stage)
    await page.mouse.click(point.x, point.y)
  }

  const waitFor = async (
    done: (s: LiteSnapshot) => boolean,
    timeoutMs: number,
    what: string,
  ): Promise<LiteSnapshot> => {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const s = await snap()
      if (done(s)) return s
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}: ${JSON.stringify(s.ball)}`)
      await page.waitForTimeout(120)
    }
  }

  const speedOf = (s: LiteSnapshot): number => Math.hypot(s.ball.vx, s.ball.vy)
  const ballPolar = (s: LiteSnapshot): number =>
    Math.atan2(s.ball.y - s.maze.centre.y, s.ball.x - s.maze.centre.x)
  const ballRadius = (s: LiteSnapshot): number =>
    Math.hypot(s.ball.x - s.maze.centre.x, s.ball.y - s.maze.centre.y)

  /** A paced one-to-one drag turning `ring` by signed radians `delta`, the
   * browser twin of the headless route driver's turnBy: 2 rad/s reference
   * pace and a 260 ms hold, so no flick velocity is injected. */
  const pacedTurn = async (
    box: Box,
    maze: LiteMaze,
    ring: 'outer' | 'inner',
    delta: number,
    watched?: (s: LiteSnapshot) => boolean,
    budgetMs = 25_000,
    radPerS = 2,
  ): Promise<void> => {
    if (delta === 0) return
    const radius = ring === 'outer' ? 185 : 100
    const startPolar = ring === 'outer' ? 0 : Math.PI / 4
    const pointAtPolar = (polar: number): { x: number; y: number } =>
      clientOf(box, {
        x: maze.centre.x + radius * Math.cos(polar),
        y: maze.centre.y + radius * Math.sin(polar),
      })
    const start = pointAtPolar(startPolar)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    let done = 0
    let spentMs = 0
    while (Math.abs(done) < Math.abs(delta) - 1e-9 && spentMs < budgetMs) {
      if (watched) {
        const s = await snap()
        if (watched(s)) break
      }
      const step = Math.sign(delta) * Math.min(Math.abs(delta) - Math.abs(done), 0.1)
      const moveMs = (Math.abs(step) / radPerS) * 1000
      const next = pointAtPolar(startPolar + done + step)
      await page.mouse.move(next.x, next.y)
      await page.waitForTimeout(moveMs)
      done += step
      spentMs += moveMs
    }
    await page.waitForTimeout(260) // HOLD_MS: a stopped drag is not a flick
    const end = pointAtPolar(startPolar + done)
    await page.mouse.move(end.x, end.y)
    await page.mouse.up()
  }

  /** The sweep bringing the nearest of `gates` to polar `target`, given the
   * Ring's current angle. */
  const nearestGateSweep = (gates: { angle: number }[], target: number, ringAngle: number): number => {
    let best = Infinity
    for (const gate of gates) {
      const sweep = wrapToPi(target - (gate.angle + ringAngle))
      if (Math.abs(sweep) < Math.abs(best)) best = sweep
    }
    expect(Math.abs(best), 'the Maze must have a Gate there').toBeLessThan(Infinity)
    return best
  }

  /** The nearest rim Gate under the Spout (a one-to-one paced drag). */
  const alignSpout = async (box: Box, s0: LiteSnapshot): Promise<void> => {
    const spoutPolar = Math.atan2(s0.maze.spout.y - s0.maze.centre.y, s0.maze.spout.x - s0.maze.centre.x)
    await pacedTurn(box, s0.maze, 'outer', nearestGateSweep(s0.maze.outer.outerWall.gates, spoutPolar, s0.outerAngle))
    await expect.poll(async () => (await snap()).spoutReady, { timeout: 4000 }).toBe(true)
  }

  /** Release through the real pointer path. */
  const release = async (box: Box, maze: LiteMaze): Promise<void> => {
    const point = clientOf(box, { x: maze.spout.x + 6, y: maze.spout.y - 4 })
    await page.mouse.move(point.x, point.y)
    await page.mouse.down()
    await page.waitForTimeout(80)
    await page.mouse.up()
    await expect.poll(async () => phase(), { timeout: 4000 }).toBe('running')
  }

  /** Play a solved Maze through its checked-in Route, the browser twin of
   * the headless replay driver. Resolves when the Ball reaches Home. */
  const solveViaRoute = async (box: Box, index: number): Promise<void> => {
    const p = planFromRoute(PLAYED[index]!.route)
    let s = await snap()
    const maze = s.maze
    const chuteHalf = maze.pockets.find((c) => Math.abs(wrapToPi(c.angle - HUB_POCKET_ANGLE)) < 1e-6)?.halfAngle ?? 0.35
    const seated = (cur: LiteSnapshot): boolean =>
      cur.ball.region === 'inner' &&
      ballRadius(cur) <= maze.inner.innerWall.radius + cur.ball.radius + SEAT_TOLERANCE &&
      Math.abs(wrapToPi(ballPolar(cur) - HUB_POCKET_ANGLE)) <= chuteHalf - 0.02
    const isHome = (cur: LiteSnapshot): boolean => cur.ball.state === 'home'

    // Pre-release alignments (free and uncounted).
    const before = await snap()
    await pacedTurn(box, maze, 'outer', p.entry.rotation)
    await pacedTurn(box, maze, 'inner', p.transfer.rotation)
    const afterAlign = await snap()
    console.log(
      `[plan] drop ${p.drop.rotation.toFixed(3)} carry ${p.carry?.rotation.toFixed(3) ?? 'null'} home.dir ${p.home.dir}; align did outer ${p.entry.rotation.toFixed(3)} inner ${p.transfer.rotation.toFixed(3)} → ${afterAlign.outerAngle.toFixed(3)}/${afterAlign.innerAngle.toFixed(3)}`,
    )
    void before

    await release(box, maze)
    // Settle into the rim Pocket (or through, when a Gate already covers
    // it). The r guard keeps a just-released Ball still at the Spout
    // (r ≈ 230+, beyond the rim) from counting as Pocketed.
    await waitFor(
      (cur) =>
        isHome(cur) || cur.ball.region === 'moat' || cur.ball.region === 'inner' || (cur.ball.region === 'outer' && speedOf(cur) < 6 && ballRadius(cur) < 215),
      8000,
      'the rim Pocket',
    )
    if ((await snap()).ball.state === 'home') return

    // Drop: sweep the first moat-wall Gate under the Pocketed Ball.
    s = await snap()
    if (s.ball.region === 'outer' && p.drop.rotation !== 0) {
      // The full planned sweep: it centres the moat-wall Gate under the
      // Pocketed Ball (an early break can catch the Gate half-open).
      await pacedTurn(box, maze, 'outer', p.drop.rotation, undefined, 30_000)
    }
    const afterDrop = await snap()
    console.log(
      `[drop] region ${afterDrop.ball.region} polar ${ballPolar(afterDrop).toFixed(3)} r ${ballRadius(afterDrop).toFixed(1)} speed ${speedOf(afterDrop).toFixed(1)} outer ${afterDrop.outerAngle.toFixed(3)} inner ${afterDrop.innerAngle.toFixed(3)} solveMs ${afterDrop.solveTimeMs}`,
    )
    console.log(`[plan] after drop: ball ${JSON.stringify(s.ball)} → now region ${(await snap()).ball.region}`)
    // A Black Hole Maze gives a moat Ball no floor to settle on: under the
    // radial pull it rides the Moat's inner wall and stalls wherever its
    // last bounce leaves it (GLOSSARY: Black Hole). A stalled moat Ball is
    // an outcome, not a timeout — the recovery below brings a Transfer
    // Gate under it, the way a player would.
    s = await waitFor(
      (cur) => isHome(cur) || cur.ball.region === 'inner' || (cur.ball.region === 'moat' && speedOf(cur) < 8),
      9000,
      'the Transfer',
    )
    if (!isHome(s) && s.ball.region === 'moat' && speedOf(s) < 8) {
      // The drop left the Ball resting in the Moat: bring a Transfer Gate
      // under it (the way a player would) and wait again.
      await pacedTurn(box, maze, 'inner', nearestGateSweep(maze.inner.outerWall.gates, ballPolar(s), s.innerAngle), undefined, 20_000)
      s = await waitFor((cur) => isHome(cur) || cur.ball.region === 'inner', 6000, 'the Transfer recovery')
    }
    if (isHome(s)) return

    // The Black Hole ending (GLOSSARY: Black Hole; ADR 0018): the dropped
    // Ball never settles — it orbits the Inner Ring's inner wall. There is
    // no carry and no chute seat; the route's home turn puts the home Gate
    // on the orbit's path (the solver's radial ending), and the laps do
    // the rest.
    if (PLAYED[index]!.maze.gravityMode === 'radial') {
      const homeStep = [...PLAYED[index]!.route.steps].reverse().find((st) => st.wall === 'home' && st.role === 'align')!
      await pacedTurn(box, maze, 'inner', homeStep.rotation, (cur) => isHome(cur), 60_000, 1)
      await waitFor((cur) => isHome(cur), 25_000, 'the orbit catch')
      return
    }

    // Carry: the Paddle sweeps the Ball into the chute. The validated
    // route's sweep is executed exactly (the headless driver's watched
    // break lands on the same rotation; in real time a threshold break can
    // fire a moment early and leave the Ball short of its seat). The Ball
    // settles first: the carry ploughs a Ball at rest.
    if (p.carry !== null) {
      s = await waitFor((cur) => isHome(cur) || speedOf(cur) < 15, 6000, 'the Inner Ring settle')
      if (isHome(s)) return
      await pacedTurn(box, maze, 'inner', p.carry.rotation, undefined, 30_000)
      const carried = await snap()
      console.log(`[plan] after carry: ball ${JSON.stringify(carried.ball)} seated ${seated(carried)}`)
      s = carried
      if (isHome(s)) return
      await waitFor((cur) => isHome(cur) || (seated(cur) && speedOf(cur) < 15), 6000, 'the chute rest')
      s = await snap()
      if (isHome(s)) return
    } else {
      // No carry in the route: the Ball was expected to seat itself in
      // the hub chute on the drop — the headless driver fails a no-carry
      // route that doesn't, so its validated route always does. A
      // real-time drag can drop the Ball a hand's width off the chute,
      // and it rolls away down the channel, where no home Gate can ever
      // reach it: the Ball passes inward only near 12 o'clock, gravity's
      // side. So plough it back at once, the way the Inner Paddle
      // carries a carried route's Ball: turn toward the chute along the
      // shorter arc and let the Paddle dam the rolling Ball and walk it
      // into the chute — at the reference speed, and without waiting for
      // the Ball to settle first, because a rolling Ball is met earlier
      // and carried a shorter way. Speed matters twice over: Against the
      // Clock's Timer expires underneath a slow plough, and its
      // automatic Restart then hands the next attempt a Ball still held
      // at the Spout. Watched, so the turn breaks the moment the Ball
      // seats (a Ball that would have seated itself is barely touched).
      if (!seated(s)) {
        const dir = wrapToPi(HUB_POCKET_ANGLE - ballPolar(s)) >= 0 ? 1 : -1
        console.log(`[plough] start solveMs ${(await snap()).solveTimeMs} dir ${dir}`)
        await pacedTurn(box, maze, 'inner', dir * Math.PI * 2, (cur) => isHome(cur) || seated(cur), 40_000, 2)
        s = await snap()
        console.log(`[plough] broke at solveMs ${s.solveTimeMs} seated ${seated(s)}`)
        if (isHome(s)) return
        await waitFor((cur) => isHome(cur) || (seated(cur) && speedOf(cur) < 15), 6000, 'the improvised chute rest')
        s = await snap()
        if (isHome(s)) return
      }
    }
    if (!seated(s)) throw new Error(`the Ball never seated itself: ${JSON.stringify(s.ball)}`)

    // Home: the nearest home Gate, shortest way round. The route's own
    // planned direction belongs to the driver's ring angles; a real-time
    // plough stops wherever the Ball met the Paddle, and from the live
    // ring angle the planned direction can be the long way round — which
    // Against the Clock's Timer does not survive at a walk.
    const ball = ballPolar(s)
    let best: { rotation: number } | null = null
    for (const gate of maze.inner.innerWall.gates) {
      const raw = wrapToPi(ball - (gate.angle + s.innerAngle))
      if (best === null || Math.abs(raw) < Math.abs(best.rotation)) best = { rotation: raw }
    }
    if (best === null) throw new Error('no home Gate')
    // Turn home slowly: a long sweep at reference pace drags the seated
    // Ball out of the chute in real time; at a walk it stays seated until
    // its Gate arrives.
    console.log(
      `[home] solveMs ${s.solveTimeMs} ball polar ${ballPolar(s).toFixed(3)} r ${ballRadius(s).toFixed(1)} seated ${seated(s)} sweep ${best.rotation.toFixed(3)} innerAngle ${s.innerAngle.toFixed(3)}`,
    )
    await pacedTurn(box, maze, 'inner', best.rotation, (cur) => isHome(cur), 60_000, 0.7)
    const after = await snap()
    console.log(`[home] after solveMs ${after.solveTimeMs}: innerAngle ${after.innerAngle.toFixed(3)} ball ${JSON.stringify(after.ball)} phase ${after.phase}`)
    const deadline = Date.now() + 8000
    for (;;) {
      const cur = await snap()
      if (isHome(cur)) return
      if (cur.phase !== 'running') {
        throw new Error(
          `the home turn ended the Attempt (${cur.phase}, ${cur.result}) before Home: ball ${JSON.stringify(cur.ball)}, rings ${cur.outerAngle}/${cur.innerAngle}`,
        )
      }
      if (Date.now() > deadline) throw new Error(`timed out waiting for Home: ${JSON.stringify(cur.ball)}`)
      await page.waitForTimeout(100)
    }
  }

  const openMaze = async (index: number): Promise<LiteSnapshot> => {
    const card = page.locator('#gallery .maze-card').nth(index)
    // Fail fast, naming the seed that should have unlocked the Maze: a
    // click on a locked card waits forever and reads as a silent hang.
    await expect(card, `maze ${index} must be unlocked to open it`).toBeEnabled({ timeout: 5000 })
    await card.click()
    await expect
      .poll(
        async () =>
          page.evaluate(() => (window as unknown as { __ringmazeDebug?: { getOpenIndex(): number | null } }).__ringmazeDebug?.getOpenIndex()),
        { timeout: 4000 },
      )
      .toBe(index)
    await expect.poll(async () => phase(), { timeout: 4000 }).toBe('ready')
    return snap()
  }

  const backToGallery = async (box: Box): Promise<void> => {
    await clickStage(box, centreOf(HUD.back))
    await expect.poll(async () => phase(), { timeout: 4000 }).toBe('gallery')
  }

  const centreClient = (box: Box, rect: StageRect): { x: number; y: number } => stageToClient(box, centreOf(rect))

  const badgeOf = async (target: string | Locator, nth = 0): Promise<{ x: number; y: number }> => {
    const locator = typeof target === 'string' ? page.locator(target).nth(nth) : target
    const box = (await locator.boundingBox()) as Box | null
    expect(box, `${typeof target === 'string' ? target : 'the locator'} must be visible`).not.toBeNull()
    return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
  }

  const markAt = async (marks: Mark[], term: string, selector: string | Locator, nth = 0, offset: { dx?: number; dy?: number } = {}, see?: string): Promise<void> => {
    const c = await badgeOf(selector, nth)
    marks.push({ term, x: c.x, y: c.y, see, ...offset })
  }

  // ======================================================================
  // 1. The Gallery, fresh device
  // ======================================================================
  await page.goto('/')
  await expect(page.locator('#gallery .maze-card')).toHaveCount(PLAYED.length)
  await expect(page.locator('.gallery-total')).toHaveText(`★ 0 / ${PLAYED.length * 3}`)
  {
    const marks: Mark[] = []
    const markBox = async (term: string, selector: string, nth: number, pick: (b: Box) => { x: number; y: number }, see?: string): Promise<void> => {
      const box = (await page.locator(selector).nth(nth).boundingBox()) as Box
      const c = pick(box)
      marks.push({ term, x: c.x, y: c.y, see })
    }
    await markBox('Gallery header', '#gallery h1', 0, (b) => ({ x: b.x + b.width / 2, y: b.y - 4 }))
    await markBox('Lifetime total', '.gallery-total', 0, (b) => ({ x: b.x + b.width / 2 - 44, y: b.y - 6 }))
    await markBox('Menu button', '#gallery [data-gallery-menu-open]', 0, (b) => ({ x: b.x + b.width / 2, y: b.y - 8 }))
    await markBox('Tier section', '.tier-name', 0, (b) => ({ x: b.x + 70, y: b.y + b.height / 2 }))
    await markBox('Card', '.maze-card', 0, (b) => ({ x: b.x + 22, y: b.y + 26 }))
    await markBox('Preview', '.maze-card svg.maze-preview', 0, (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }))
    await markBox('Maze name', '.maze-name', 0, (b) => ({ x: b.x + b.width / 2, y: b.y - 6 }))
    await markBox('Stars', '.maze-stars', 0, (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }), 'Star')
    await markBox('Best', '.maze-best', 0, (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }), 'Best')
    await markBox('Lock mark', '.maze-lock', 1, (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }))
    await shoot('gallery', marks)
  }

  // ======================================================================
  // 2. The Settings sheet, then its reset confirmation
  // ======================================================================
  await page.locator('#gallery [data-gallery-menu-open]').click()
  await page.locator('[data-gallery-menu] [data-menu-action="settings"]').click()
  await expect(page.locator('dialog.settings-sheet')).toBeVisible()
  {
    const marks: Mark[] = []
    const heading = await badgeOf('dialog.settings-sheet h2')
    marks.push({ term: 'Settings sheet', x: heading.x - 50, y: heading.y, dx: -70, dy: -16, see: 'Settings' })
    await markAt(marks, 'Theme picker', '.theme-picker', 0, { dx: -105, dy: -28 })
    await markAt(marks, 'Theme choice', '.theme-choice', 1)
    await markAt(marks, 'Sound toggle', '.settings-sound-toggle', 0, {}, 'Sound')
    await markAt(marks, 'Reset progress button', '.settings-reset')
    await markAt(marks, 'Close button', '.settings-close')
    await shoot('settings', marks)
  }
  await page.locator('.settings-reset').click()
  await expect(page.getByText('Reset all progress?')).toBeVisible()
  {
    const marks: Mark[] = []
    const heading = await badgeOf(page.locator('dialog.settings-sheet h2').locator('visible=true'))
    marks.push({ term: 'Reset confirmation', x: heading.x, y: heading.y, dx: -130, dy: -10 })
    await markAt(marks, 'Reset warning', '.settings-confirm-body', 0, { dx: 0, dy: -14 })
    await markAt(marks, 'Cancel button', '.settings-cancel')
    await markAt(marks, 'Reset button', '.settings-confirm')
    await shoot('settings-confirm', marks)
  }
  await page.locator('.settings-cancel').click() // cancelling closes the whole sheet
  await expect(page.locator('dialog.settings-sheet')).toBeHidden()

  // ======================================================================
  // 3. The coach, on a fresh device's first Maze
  // ======================================================================
  let s = await openMaze(0)
  await expect(page.locator('#coach')).toBeVisible()
  await expect(page.locator('#coach')).toHaveAttribute('data-step', 'drag')
  const coachMarks = async (): Promise<Mark[]> => {
    const marks: Mark[] = []
    const coach = (await page.locator('#coach').boundingBox()) as Box
    marks.push({ term: 'Coach overlay', x: coach.x + coach.width - 70, y: coach.y + 44 })
    const prompt = await badgeOf('#coach .coach-prompt')
    marks.push({ term: 'Coach prompt', x: prompt.x, y: prompt.y, see: 'Coach' })
    return marks
  }
  await shoot('coach-drag', await coachMarks())
  // A real drag advances the coach to the release-tap prompt.
  {
    const box = await canvasBox()
    const band = (s.maze.inner.outerWall.radius + s.maze.outer.outerWall.radius) / 2
    const from = clientOf(box, { x: s.maze.centre.x + band, y: s.maze.centre.y })
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 40, from.y, { steps: 12 })
    await page.waitForTimeout(150)
    await page.mouse.up()
    await expect(page.locator('#coach')).toHaveAttribute('data-step', 'tap')
    const marks = await coachMarks()
    const spout = clientOf(box, s.maze.spout)
    marks.push({ term: 'Spout tap target', x: spout.x, y: spout.y, dy: -40, see: 'Spout' })
    await shoot('coach-tap', marks)
  }
  // The completing tap releases the Ball and finishes the coach; abandon.
  {
    const box = await canvasBox()
    await clickStage(box, spoutTargetOnStage(s.maze.spout as StagePoint).centre)
    await expect.poll(async () => phase(), { timeout: 4000 }).toBe('running')
    await page.waitForTimeout(400)
    await backToGallery(box)
  }

  // ======================================================================
  // 4. The game screen at Ready, then the Hint dialog and reveal
  // ======================================================================
  await page.reload()
  await expect(page.locator('#coach')).toBeHidden()
  s = await openMaze(0)
  {
    const box = await canvasBox()
    const marks: Mark[] = []
    const stageMark = (term: string, stage: StagePoint, offset: { dx?: number; dy?: number } = {}, see?: string): void => {
      const c = stageToClient(box, stage)
      marks.push({ term, x: c.x, y: c.y, see, ...offset })
    }
    marks.push({ term: 'HUD', x: box.x + box.width * 0.55, y: box.y + 6 })
    stageMark('Back button', centreOf(frameOf(HUD.back)), {}, 'Abandon')
    stageMark('Hint button', centreOf(frameOf(HUD.hint)), {}, 'Hint')
    stageMark('Solve Time read-out', { x: HUD_READOUTS.rightEdge, y: HUD_READOUTS.lineYs[0] }, { dx: -48, dy: -24 }, 'Solve Time')
    stageMark('Star pace read-out', { x: HUD_READOUTS.rightEdge, y: HUD_READOUTS.lineYs[1] }, { dx: -48, dy: 0 }, 'Star pace')
    stageMark('Maze name', { x: 90, y: 110 }, { dy: -30 })
    const spout = clientOf(box, s.maze.spout)
    marks.push({ term: 'Spout tap target', x: spout.x, y: spout.y, dy: -44, see: 'Spout' })
    await shoot('ready', marks)
  }

  // The Hint dialog: the first press asks, nothing spent yet.
  {
    const box = await canvasBox()
    await clickStage(box, centreOf(HUD.hint))
    await expect.poll(async () => (await uiDialog()).visible, { timeout: 4000 }).toBe(true)
    const dialog = (await uiDialog())!
    expect(dialog.panelTop, 'the dialog panel rect').not.toBeNull()
    // The panel's width and x are the layout's constants (layout.ts);
    // the debug hook exposes its top, bottom and body bottom.
    const panelX = STAGE_WIDTH / 2 - 210 // HINT_DIALOG_WIDTH / 2
    const marks: Mark[] = []
    const stageMark = (term: string, stage: StagePoint, offset: { dx?: number; dy?: number } = {}, see?: string): void => {
      const c = stageToClient(box, stage)
      marks.push({ term, x: c.x, y: c.y, see, ...offset })
    }
    stageMark('Hint dialog', { x: panelX + 40, y: dialog.panelTop! + 8 }, { dx: -60, dy: -30 })
    stageMark('Dialog title', { x: panelX + 210, y: dialog.panelTop! + 16 }, { dx: 0, dy: 0 })
    stageMark('Dialog body', { x: panelX + 210, y: dialog.bodyBottom! - 16 }, { dx: 0, dy: 0 })
    stageMark('Use Hint button', centreOf(dialog.confirm!))
    stageMark('Not now button', centreOf(dialog.cancel!))
    await shoot('hint-dialog', marks)
    // Confirming spends the Hint: the reveal draws the next Gate.
    await clickStage(box, centreOf(dialog.confirm!))
    await expect.poll(async () => (await snap()).hintsRemaining, { timeout: 4000 }).toBe(2)
    const revealed = await snap()
    expect(revealed.hint, 'the spent Hint reveals').not.toBeNull()
    const wallRadius =
      revealed.hint!.wall === 'entry'
        ? revealed.maze.outer.outerWall.radius
        : revealed.hint!.wall === 'transfer'
          ? revealed.maze.inner.outerWall.radius
          : revealed.hint!.wall === 'moat'
            ? revealed.maze.outer.innerWall.radius
            : revealed.maze.inner.innerWall.radius
    const ringAngle = revealed.hint!.ring === 'outer' ? revealed.outerAngle : revealed.innerAngle
    const gateAngle = revealed.hint!.gateAngle + ringAngle
    const gatePoint = clientOf(box, {
      x: revealed.maze.centre.x + wallRadius * Math.cos(gateAngle),
      y: revealed.maze.centre.y + wallRadius * Math.sin(gateAngle),
    })
    const hintCentre = centreClient(box, frameOf(HUD.hint))
    await shoot('hint-reveal', [
      { term: 'Hint reveal', x: gatePoint.x, y: gatePoint.y, dy: -70, see: 'Hint' },
      { term: 'Hint button', x: hintCentre.x, y: hintCentre.y, see: 'Hint' },
    ])
  }

  // ======================================================================
  // 5. A running Attempt, then a solved one's Results card
  // ======================================================================
  await page.reload()
  s = await openMaze(0)
  {
    const box = await canvasBox()
    // Drive the checked-in plan as far as the release, for the live HUD.
    const p = planFromRoute(PLAYED[0]!.route)
    const maze = s.maze
    await pacedTurn(box, maze, 'outer', p.entry.rotation)
    await pacedTurn(box, maze, 'inner', p.transfer.rotation)
    await release(box, maze)
    await page.waitForTimeout(1200)
    const running = await snap()
    const marks: Mark[] = []
    const clock = stageToClient(box, { x: HUD_READOUTS.rightEdge, y: HUD_READOUTS.lineYs[0] })
    marks.push({ term: 'Solve Time read-out', x: clock.x, y: clock.y, dx: -48, dy: -24, see: 'Solve Time' })
    const pace = stageToClient(box, { x: HUD_READOUTS.rightEdge, y: HUD_READOUTS.lineYs[1] })
    marks.push({ term: 'Star pace read-out', x: pace.x, y: pace.y, dx: -48, dy: 0, see: 'Star pace' })
    const ball = clientOf(box, running.ball)
    marks.push({ term: 'Ball', x: ball.x, y: ball.y, dy: -56, see: 'Ball' })
    await shoot('running', marks)
    await backToGallery(box)
  }
  await page.reload()
  await openMaze(0)
  {
    const box = await canvasBox()
    await solveViaRoute(box, 0)
    await expect.poll(async () => phase(), { timeout: 4000 }).toBe('results')
    const marks: Mark[] = []
    const stageMark = (term: string, stage: StagePoint, offset: { dx?: number; dy?: number } = {}, see?: string): void => {
      const c = stageToClient(box, stage)
      marks.push({ term, x: c.x, y: c.y, see, ...offset })
    }
    stageMark('Results card', { x: RESULTS_CARD.x + 50, y: RESULTS_CARD.y + 4 }, { dx: -14, dy: -28 }, 'Results')
    stageMark('Results Stars', { x: STAGE_WIDTH / 2, y: RESULT_ROWS.stars + 26 }, { dx: -110, dy: -6 }, 'Star')
    stageMark('Result title', { x: STAGE_WIDTH / 2, y: RESULT_ROWS.title + 18 })
    stageMark('Result detail', { x: STAGE_WIDTH / 2, y: RESULT_ROWS.detail + 14 })
    stageMark('Best row', { x: STAGE_WIDTH / 2, y: RESULT_ROWS.best + 14 }, {}, 'Best')
    stageMark('Next button', centreOf(frameOf(RESULTS.next)))
    stageMark('Replay button', centreOf(frameOf(RESULTS.replay)), {}, 'Restart')
    stageMark('Gallery button', centreOf(frameOf(RESULTS.gallery)), {}, 'Gallery')
    await shoot('results', marks)
  }

  // ======================================================================
  // 6. The fail banner, Lost: a rim Gate swept under a resting Ball
  // ======================================================================
  try {
    await page.reload()
    s = await openMaze(0)
    const box = await canvasBox()
    await alignSpout(box, s)
    await release(box, s.maze)
    // Drive the Ball to the Outer Ring's channel bottom and sweep a rim
    // Gate under it: reacting to wherever the Ball actually is (the
    // Pocket, the Moat, a Paddle corner), never assuming the path.
    let atBottom = false
    for (let i = 0; i < 40 && !atBottom; i++) {
      const cur = await snap()
      if (cur.result === 'failed') break // it got Lost on its own — done
      const polar = ballPolar(cur)
      if (cur.ball.region === 'outer') {
        if (polar > 0.9 && polar < 2.2 && speedOf(cur) < 6 && ballRadius(cur) > 150) {
          atBottom = true
        } else if (speedOf(cur) < 6) {
          // Pocketed or parked near the top: a moat-wall Gate under it
          // drops it into the Moat.
          await pacedTurn(
            box,
            cur.maze,
            'outer',
            nearestGateSweep(cur.maze.outer.innerWall.gates, polar, cur.outerAngle),
            (w) => w.ball.region !== 'outer',
            20_000,
          )
        } else {
          await page.waitForTimeout(400)
        }
      } else if (cur.ball.region === 'moat') {
        if (speedOf(cur) < 6) {
          // Resting in the Moat: a moat-wall Gate at the Moat's bottom
          // hands it back to the Outer Ring.
          await pacedTurn(
            box,
            cur.maze,
            'outer',
            nearestGateSweep(cur.maze.outer.innerWall.gates, Math.PI / 2, cur.outerAngle),
            undefined,
            20_000,
          )
        } else {
          await page.waitForTimeout(400)
        }
      } else if (cur.ball.region === 'inner' || cur.ball.region === 'home') {
        break // a dead end for the Lost goal
      } else {
        await page.waitForTimeout(400)
      }
    }
    if (atBottom) {
      // Bring a rim Gate under the resting Ball (re-aiming as the Paddle
      // ploughs it along) until it slips past the rim below the centre.
      let lost = false
      for (let i = 0; i < 120 && !lost; i++) {
        const cur = await snap()
        if (cur.result === 'failed') {
          lost = true
          break
        }
        if (cur.ball.region === 'moat') {
          await waitFor((w) => w.ball.region !== 'moat', 8000, 'the Moat return')
          continue
        }
        if (cur.ball.region !== 'outer') break
        const polar = ballPolar(cur)
        if (polar < -0.05) continue // Ball is in the top half; turn on
        const sweep = nearestGateSweep(cur.maze.outer.outerWall.gates, polar, cur.outerAngle)
        const step = Math.max(-0.3, Math.min(0.3, sweep))
        await pacedTurn(box, cur.maze, 'outer', step, (w) => w.result === 'failed', 4000)
      }
      const failed = await waitFor((cur) => cur.result === 'failed', 8000, 'the Lost fail')
      expect(failed.ball.state, 'the Ball must be Lost, not swallowed').toBe('lost')
      const banner = stageToClient(box, onStage({ x: STAGE_WIDTH / 2, y: 640 }))
      await shoot('fail-lost', [{ term: 'Fail banner', x: banner.x, y: banner.y }])
      await waitFor((cur) => cur.phase === 'ready', 6000, 'the automatic Restart')
      await backToGallery(box)
    } else {
      console.log('[lost] skipped: the Ball never reached the channel bottom')
      await backToGallery(box)
    }
  } catch (error) {
    console.log(`[lost] skipped: ${error instanceof Error ? error.message : String(error)}`)
  }

  // ======================================================================
  // 7. Against the Clock: the Timer read-out, then its expiry banner
  // ======================================================================
  await seedProgress(page, { through: 20 })
  await page.reload()
  s = await openMaze(20)
  {
    const box = await canvasBox()
    const marks: Mark[] = []
    const stageMark = (term: string, stage: StagePoint, offset: { dx?: number; dy?: number } = {}, see?: string): void => {
      const c = stageToClient(box, stage)
      marks.push({ term, x: c.x, y: c.y, see, ...offset })
    }
    stageMark('Timer read-out', { x: HUD_READOUTS.rightEdge, y: HUD_READOUTS.lineYs[2] }, { dx: -48, dy: 4 }, 'Timer')
    stageMark('Solve Time read-out', { x: HUD_READOUTS.rightEdge, y: HUD_READOUTS.lineYs[0] }, { dx: -48, dy: -24 }, 'Solve Time')
    stageMark('Star pace read-out', { x: HUD_READOUTS.rightEdge, y: HUD_READOUTS.lineYs[1] }, { dx: -48, dy: 0 }, 'Star pace')
    stageMark('Maze name', { x: 90, y: 110 }, { dy: -30 })
    await shoot('timer-ready', marks)
  }
  {
    const box = await canvasBox()
    await alignSpout(box, s)
    await release(box, s.maze)
    // The countdown runs; grab it part-way.
    await page.waitForTimeout(2500)
    const timer = stageToClient(box, { x: HUD_READOUTS.rightEdge, y: HUD_READOUTS.lineYs[2] })
    await shoot('timer-running', [{ term: 'Timer read-out', x: timer.x, y: timer.y, dx: -48, dy: 4, see: 'Timer' }])
    // Let the clock run out: the Attempt fails with the Ball still free.
    const failed = await waitFor((cur) => cur.result === 'failed', 60_000, 'the Timer expiring')
    expect(failed.ball.state, 'an expired Timer leaves the Ball free').not.toBe('lost')
    await page.waitForTimeout(150)
    const banner = stageToClient(box, onStage({ x: STAGE_WIDTH / 2, y: 640 }))
    await shoot('fail-swallowed', [{ term: 'Fail banner', x: banner.x, y: banner.y }])
    await waitFor((cur) => cur.phase === 'ready', 6000, 'the automatic Restart')
    await backToGallery(box)
  }

  // ======================================================================
  // 8. The celebration: the played set's last Maze, solved
  // ======================================================================
  await seedProgress(page, { through: PLAYED.length - 1 })
  // The played set's last Maze is a Black Hole Maze (no Timer), so a slow
  // real-time attempt cannot fail on its own; the orbit catch just needs
  // its laps, and the capture retries if a catch goes astray.
  let solvedLast = false
  for (let attempt = 0; attempt < 3 && !solvedLast; attempt++) {
    await page.reload()
    await openMaze(PLAYED.length - 1)
    const box = await canvasBox()
    try {
      await solveViaRoute(box, PLAYED.length - 1)
      solvedLast = true
    } catch (error) {
      console.log(`[celebration] attempt ${attempt + 1} failed: ${error instanceof Error ? error.message : String(error)}`)
      // A stalled Attempt (a Black Hole Maze has no Timer to end it) never
      // reaches 'ready'; the next attempt's reload clears it anyway.
      if ((await phase()) !== 'running') {
        await expect.poll(async () => phase(), { timeout: 8000 }).toBe('ready')
      }
    }
  }
  if (!solvedLast) throw new Error('the last Maze never solved in three attempts')
  await expect.poll(async () => phase(), { timeout: 4000 }).toBe('results')
  {
    const box = await canvasBox()
    const marks: Mark[] = []
    const title = stageToClient(box, onStage({ x: STAGE_WIDTH / 2, y: 430 }))
    marks.push({ term: 'Celebration', x: title.x, y: title.y, dy: -20, see: 'Celebration' })
    const body = stageToClient(box, onStage({ x: STAGE_WIDTH / 2, y: 480 }))
    marks.push({ term: 'Celebration message', x: body.x, y: body.y, dy: 16, see: 'Celebration' })
    marks.push({ term: 'Replay button', ...centreClient(box, frameOf(RESULTS.replay)), see: 'Restart' })
    marks.push({ term: 'Gallery button', ...centreClient(box, frameOf(RESULTS.gallery)), see: 'Gallery' })
    await shoot('celebration', marks)
  }

  // ======================================================================
  // 9. The rotate prompt: a phone held landscape
  // ======================================================================
  await page.setViewportSize({ width: 667, height: 375 })
  vp = { w: 667, h: 375 }
  await page.reload()
  await expect(page.locator('#rotate')).toBeVisible()
  {
    const marks: Mark[] = []
    const rotate = (await page.locator('#rotate').boundingBox()) as Box
    marks.push({ term: 'Rotate prompt', x: 30, y: 34, dx: 0, dy: 0 })
    const icon = await badgeOf('#rotate .rotate-icon')
    marks.push({ term: 'Rotate icon', x: icon.x, y: icon.y })
    const title = await badgeOf('#rotate .rotate-title')
    marks.push({ term: 'Rotate title', x: title.x, y: title.y })
    const detail = await badgeOf('#rotate .rotate-detail')
    marks.push({ term: 'Rotate detail', x: detail.x, y: detail.y })
    void rotate
    await shoot('rotate', marks)
  }

  expect(consoleErrors, 'the capture must run clean').toEqual([])
})

test('captures the maze structure labels', async ({ page }) => {
  test.setTimeout(120_000)
  await mkdir(ANN, { recursive: true })

  // The structure capture needs no play: a Ready Maze shows every element,
  // and the Maze model + Ring angles from the debug hook place each mark.
  // Maze 20 (the traps tier) so the Trap label has a real Trap to point at.
  await page.goto('/')
  await seedProgress(page, { through: 20 })
  await page.reload()
  await page.locator('#gallery .maze-card').nth(20).click()
  await expect
    .poll(
      async () =>
        page.evaluate(() => (window as unknown as { __ringmazeDebug?: { getPhase(): string } }).__ringmazeDebug?.getPhase()),
      { timeout: 4000 },
    )
    .toBe('ready')

  const s = await page.evaluate(() => {
    const hook = (window as unknown as { __ringmazeDebug?: { getSnapshot(): unknown } }).__ringmazeDebug
    if (!hook) throw new Error('no debug hook')
    const g = hook.getSnapshot() as {
      rings: { outer: { angle: number }; inner: { angle: number } }
      maze: {
        centre: { x: number; y: number }
        spout: { x: number; y: number }
        outer: StructureRing
        inner: StructureRing
        pockets: StructurePocket[]
      }
    }
    return { rings: g.rings, maze: g.maze }
  })

  const box = (await page.locator('#game canvas').boundingBox()) as Box
  const stageToClient = (b: Box, stage: StagePoint): { x: number; y: number } => {
    const scale = b.width / STAGE_WIDTH
    return { x: b.x + stage.x * scale, y: b.y + stage.y * scale }
  }
  const at = (radius: number, angle: number): { x: number; y: number } =>
    stageToClient(box, onStage({ x: s.maze.centre.x + radius * Math.cos(angle), y: s.maze.centre.y + radius * Math.sin(angle) }))
  /** Badge offset pointing radially out of the Maze (CSS px). */
  const out = (angle: number, d: number): { dx: number; dy: number } => ({ dx: Math.cos(angle) * d, dy: Math.sin(angle) * d })
  const world = (angle: number, ring: 'outer' | 'inner'): number =>
    angle + (ring === 'outer' ? s.rings.outer.angle : s.rings.inner.angle)
  const clearOf = (gates: { angle: number; halfAngle: number }[], angle: number, ringAngle: number): boolean =>
    gates.every((g) => Math.abs(wrapToPi(g.angle + ringAngle - angle)) > Math.max(0.5, g.halfAngle + 0.2))

  const m = s.maze
  const spoutPolar = Math.atan2(m.spout.y - m.centre.y, m.spout.x - m.centre.x)
  const marks: Mark[] = []
  const push = (term: string, p: { x: number; y: number }, offset: { dx?: number; dy?: number } = {}, see?: string): void => {
    marks.push({ term, x: p.x, y: p.y, ...offset, see })
  }

  // 1-3: the drop cluster at the top — Spout, its rim Gate, the rim Blocker.
  push('Spout', stageToClient(box, onStage(m.spout)), { dy: -44 })
  const entry = [...m.outer.outerWall.gates].sort(
    (a, b) => Math.abs(wrapToPi(a.angle - spoutPolar)) - Math.abs(wrapToPi(b.angle - spoutPolar)),
  )[0]
  const entryWorld = world(entry!.angle, 'outer')
  push('Entry Gate', at(m.outer.outerWall.radius, entryWorld), { dx: -46 })
  const blocker = [...m.pockets]
    .filter((p) => p.outerRadius > 100)
    .sort((a, b) => Math.abs(wrapToPi(a.angle - spoutPolar)) - Math.abs(wrapToPi(b.angle - spoutPolar)))[0]
  push('Blocker', at((blocker!.innerRadius + blocker!.outerRadius) / 2, blocker!.angle), { dx: 52 })

  // 4-8: the Outer Ring's parts, anchored at quiet angles.
  push('Rim', at(m.outer.outerWall.radius, 2.5), out(2.5, 44))
  let wallPolar = 2.0
  for (const cand of [2.0, 1.6, 2.4, -2.6, 0.9]) {
    if (clearOf(m.outer.innerWall.gates, cand, s.rings.outer.angle)) {
      wallPolar = cand
      break
    }
  }
  push('Wall', at(m.outer.innerWall.radius, wallPolar), out(wallPolar, 40))
  push('Channel', at((m.outer.outerWall.radius + m.outer.innerWall.radius) / 2, 0.75), out(0.75, 46))
  const gate = [...m.outer.innerWall.gates].sort(
    (a, b) =>
      Math.abs(wrapToPi(a.angle + s.rings.outer.angle - Math.PI / 2)) -
      Math.abs(wrapToPi(b.angle + s.rings.outer.angle - Math.PI / 2)),
  )[0]
  const gateWorld = world(gate!.angle, 'outer')
  push('Gate', at(m.outer.innerWall.radius, gateWorld), out(gateWorld, 46))
  const moatR = (m.outer.innerWall.radius + m.inner.outerWall.radius) / 2
  let moatPolar = Math.PI / 2
  for (const cand of [Math.PI / 2, 0.9, 2.2, -0.6]) {
    if (
      clearOf(m.outer.innerWall.gates, cand, s.rings.outer.angle) &&
      clearOf(m.inner.outerWall.gates, cand, s.rings.inner.angle)
    ) {
      moatPolar = cand
      break
    }
  }
  push('Moat', at(moatR, moatPolar), out(moatPolar, 46))

  // 9-13: the hazards, the sweep, the funnel and the centre.
  const trapRing: 'outer' | 'inner' = m.outer.traps.length > 0 ? 'outer' : 'inner'
  const trap = (trapRing === 'outer' ? m.outer.traps : m.inner.traps)[0]!
  const trapWorld = world(trap.angle, trapRing)
  push('Trap', at((trap.innerRadius + trap.outerRadius) / 2, trapWorld), out(trapWorld, 48))
  const padRing: 'outer' | 'inner' = m.outer.paddles.length > 0 ? 'outer' : 'inner'
  const paddle = (padRing === 'outer' ? m.outer.paddles : m.inner.paddles)[0]!
  const padWorld = world(paddle.angle, padRing)
  push('Paddle', at((paddle.innerRadius + paddle.outerRadius) / 2, padWorld), out(padWorld, 56))
  push('Inner Ring', at(m.inner.outerWall.radius, -2.3), out(-2.3, 46))
  const pocket = m.pockets.find((p) => p.outerRadius <= 100)!
  push('Pocket', at((pocket.innerRadius + pocket.outerRadius) / 2, pocket.angle), out(pocket.angle, 46))
  push('Hub', stageToClient(box, onStage(m.centre)), { dy: 56 }, 'Home')

  await page.screenshot({ path: path.join(OUT, 'structure.png') })
  await writeFile(
    path.join(ANN, 'structure.json'),
    `${JSON.stringify({ name: 'structure', width: 390, height: 844, dsf: DSF, marks }, null, 2)}\n`,
  )
  expect(marks.map((k) => k.term), 'every structure element is labelled').toEqual([
    'Spout',
    'Entry Gate',
    'Blocker',
    'Rim',
    'Wall',
    'Channel',
    'Gate',
    'Moat',
    'Trap',
    'Paddle',
    'Inner Ring',
    'Pocket',
    'Hub',
  ])
})

/** Seed solved progress for the first `through` Mazes (0-based, exclusive),
 * so later Tiers Unlock (GLOSSARY: Unlock), with the coach already seen. */
async function seedProgress(page: Page, opts: { through: number }): Promise<void> {
  const played = playedContent().playedMazes()
  const bestStars: Record<string, number> = {}
  const bestSolveTimeMs: Record<string, number> = {}
  for (let i = 0; i < opts.through; i++) {
    const key = `${played[i]!.curated.tier}:${played[i]!.curated.number}`
    bestStars[key] = 3
    bestSolveTimeMs[key] = 10_000 + i * 100
  }
  await page.evaluate(
    ({ key, version, payload }) => {
      // The current payload key (v6 — ADR 0026): a seed under a legacy
      // key is dead weight once the device holds the current payload,
      // which this journey's own play does — the app would ignore the
      // seed and the Maze below it stays locked (the capture's 'stall').
      // The payload version must match the key's, or the store resets
      // the whole payload as unknown data.
      window.localStorage.setItem(key, JSON.stringify({ version, coachSeen: true, customs: {}, ...payload }))
    },
    { key: PROGRESS_STORAGE_KEY, version: PROGRESS_STORAGE_VERSION, payload: { bestStars, bestSolveTimeMs } },
  )
}
