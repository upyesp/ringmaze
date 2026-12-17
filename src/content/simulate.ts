import type { Route } from './solver'
import type { MazeModel, RingId } from './maze'
import { GameSession } from '../session/game-session'
import type { SessionSnapshot } from '../session/snapshot'
import { TAU, polarPoint, wrapToPi } from '../session/geometry'
import { HUB_POCKET_ANGLE } from './generator'
import { REFERENCE_TURNING_SPEED_RAD_PER_S } from './pars'

/**
 * The executable form of a checked-in Route: the driver's plan, rebuilt
 * from the route's steps (the pre-release alignments, the executed drop,
 * the optional carry and the home turn's direction). The Route is content
 * (ADR 0002); this is how any consumer replays it through the Session.
 */
export function planFromRoute(route: Route): RoutePlan {
  const entry = route.steps.find((step) => step.wall === 'entry')
  const transfer = route.steps.find((step) => step.wall === 'transfer')
  const drop = route.steps.find((step) => step.wall === 'moat')
  const carry = route.steps.find((step) => step.role === 'carry')
  const home = [...route.steps].reverse().find((step) => step.wall === 'home' && step.role === 'align')
  if (entry === undefined || transfer === undefined || drop === undefined || home === undefined) {
    throw new Error('the route is missing a step the plan needs')
  }
  return {
    entry: { gateIndex: entry.gateIndex, rotation: entry.rotation },
    transfer: { gateIndex: transfer.gateIndex, rotation: transfer.rotation },
    drop: { gateIndex: drop.gateIndex, rotation: drop.rotation },
    carry: carry === undefined ? null : { rotation: carry.rotation },
    home: { dir: home.rotation >= 0 ? 1 : -1 },
  }
}

/**
 * The headless route driver: the bridge between the abstract route and
 * the Session's physics (spec: "every route is validated by headless
 * simulation through the Session's physics"). It executes a plan through
 * the Game Session's public input surface — pointer events and frame
 * ticks — exactly as a player would: slow one-to-one drags at the
 * reference turning speed, a Spout tap, and waits on the Ball's region,
 * position and speed. No wall clock, no internals; deterministic by
 * construction.
 *
 * A plan is the executable form of a route: two pre-release alignments
 * (Entry Gate under the Spout, Transfer Gate under the rim Pocket — both
 * free, spec: "Turning before release is free and uncounted"), then the
 * post-release steps whose rotation and duration the Pars measure.
 *
 * ## What gravity dictates
 *
 * Gravity pulls the Ball down the screen. It therefore rests on a wall
 * only where that wall is below it — near 12 o'clock — and elsewhere
 * slides to the lowest point of its channel. So the Ball can only pass
 * inward through a Gate near the top: the rim Pocket hands it to the
 * Moat, the hub Pocket's chute hands it to Home. After a turned drop the
 * Ball usually lands beside the chute, runs down to the Inner Ring's
 * bottom and waits there; the Inner Paddle then has to carry it back up.
 * The driver plays that out the way a careful player does:
 *
 * 1. it lets the Ball come to rest before touching the Inner Ring;
 * 2. it pushes with the Paddle until the Ball is **seated** on the hub
 *    wall between the chute's lips (a Ball perched on a lip's tip is not
 *    seated), then lets it slide to the lip it leans to — the chute's
 *    apex is unstable, so a Ball at rest is always against a lip;
 * 3. it turns a home Gate under the Ball's measured position, in the
 *    planned direction, Gate first or Paddle first alike: whether the
 *    Ball still drops when the Paddle presses it against the lip is for
 *    the physics to say, and only a validated route is a route.
 */

/** One 60 Hz tick, the fixed timestep the driver advances in. */
const TICK_MS = 1000 / 60
/** Drag radius inside each Ring's band (stage units, spike-tested);
 * shared with the browser twin (e2e/play-maze.ts) so the two aim alike. */
export const DRAG_RADIUS = { inner: 100, outer: 185 } as const
/** Pointer polar starting angle per Ring (spike-tested). */
const DRAG_START_POLAR = { inner: Math.PI / 4, outer: 0 } as const
/** Pointer arc per move; small enough to stay one-to-one and flick-free. */
const MOVE_STEP_RAD = 0.1
/** Settling time after a drag's last move, so no flick velocity is left. */
const HOLD_MS = 260
/** Waits and drag budgets (simulated ms) before a candidate route fails. */
const WAITS = {
  pocket: 5000,
  transfer: 7000,
  /** The Ball settling in the Inner Ring after the drop. */
  settle: 3000,
  /** The Paddle's carry, and the Ball coming to rest in the chute. */
  carry: 20_000,
  chuteRest: 3000,
  home: 7000,
} as const
/** Below this speed (stage units per second) the Ball counts as at rest;
 * shared with the browser twin (e2e/play-maze.ts) so the two rest tests
 * cannot drift apart. */
export const CALM_SPEED = 15
/**
 * How many ring radians a Black Hole carry sweeps per stage unit the
 * Ball advances along the innermost wall: the Ball sits in the wall's
 * valley while the Rings sweep underneath, so the paddle's push moves it
 * roughly a tenth of the Ring's sweep. Measured on the solved routes;
 * the carry's cap and the generator's home-Gate lag are sized against
 * it with margin on both sides.
 */
const BH_CARRY_SLIP = 10
/** The most ring radians a Black Hole carry may sweep: beyond the
 * Ball's worst-case need (a half-turn paddle approach plus the ride,
 * with margin) and inside the generator's home-Gate lag, so the sweep
 * can never carry the Gate across the Ball. A Ball that needs more is
 * not collected, and the candidate fails. */
const BH_CARRY_SWEEP_CAP = 7.5
/** Stage units of wall the Ball may hover above the hub wall and still
 * count as seated — the route driver's seat test, cited by the
 * Session-side hint's seat test (session/hints imports this constant),
 * so the two tests can never drift apart. */
export const SEAT_TOLERANCE = 6

/** The executable form of a route (see the module comment). */
export interface RoutePlan {
  readonly entry: { gateIndex: number; rotation: number }
  readonly transfer: { gateIndex: number; rotation: number }
  /** Signed sweep that first brings a moat-wall Gate to the rim Pocket; 0 when one already covers it at release. */
  readonly drop: { gateIndex: number; rotation: number }
  /**
   * The Inner Paddle's carry of the Ball into the chute — a signed
   * sweep whose sign is the direction and whose size is only an
   * estimate — or null when the Ball is expected to seat itself.
   */
  readonly carry: { rotation: number } | null
  /** Direction the Inner Ring turns to bring a home Gate under the seated Ball (+1 clockwise). */
  readonly home: { dir: 1 | -1 }
}

/**
 * How a candidate route failed validation, for diagnostics. 'transfer'
 * means the drop did not deliver the Ball to the Inner Ring for good:
 * it never arrived, or a hard bounce sent it back out through the
 * Transfer Gate — where the Moat's return Gate hands it to the Outer
 * Ring and a Trap may take it.
 */
export type ReplayFailure = 'release' | 'pocket' | 'drop' | 'transfer' | 'carry' | 'home'

export interface ReplayPhases {
  /** The moat-wall Gate's sweep to the rim Pocket. */
  readonly drop: number
  /** The Paddle's carry of the Ball into the hub Pocket's chute. */
  readonly carry: number
  /** The home Gate's arrival under the Ball. */
  readonly home: number
}

export interface ReplayResult {
  /** True when the replayed route reached Home. */
  readonly solved: boolean
  /** Simulated ms from release to Home (only when solved). */
  readonly durationMs: number
  /** Post-release rotation actually executed, radians (the sum of `phases`). */
  readonly rotation: number
  /** Executed post-release rotation per phase, radians. */
  readonly phases: ReplayPhases
  /** Null when solved; otherwise the phase that failed. */
  readonly failure: ReplayFailure | null
  /** Index of the home Gate that let the Ball in (when solved). */
  readonly homeGate: number | null
}

interface Driver {
  readonly session: GameSession
  readonly onTick: ((snapshot: SessionSnapshot) => void) | null
  now: number
  ticks: number
}

const NO_PHASES: ReplayPhases = { drop: 0, carry: 0, home: 0 }

const tickFor = (driver: Driver, ms: number): void => {
  let remaining = ms
  while (remaining >= TICK_MS) {
    driver.session.tick(TICK_MS)
    driver.ticks += 1
    driver.onTick?.(driver.session.snapshot)
    remaining -= TICK_MS
  }
  driver.now += ms
}

const pointAt = (maze: MazeModel, ring: RingId, polar: number): { x: number; y: number } =>
  polarPoint(maze.centre, DRAG_RADIUS[ring], polar)

/**
 * Drag a Ring by up to `delta` (a signed sweep) at the reference speed,
 * ticking the simulation as the pointer moves. Returns the rotation
 * actually executed: `watched` stops the drag the moment its condition
 * holds (a careful player stops turning when the Ball responds), and a
 * total budget aborts it.
 */
const turnBy = (
  driver: Driver,
  maze: MazeModel,
  ring: RingId,
  delta: number,
  watched: ((stop: boolean) => boolean) | null,
  budgetMs: number,
): number => {
  const session = driver.session
  if (delta === 0 || (watched !== null && watched(session.snapshot.ball.state === 'home'))) {
    return 0
  }
  const startPolar = DRAG_START_POLAR[ring]
  const from = session.snapshot.rings[ring].angle
  let done = 0
  let spentMs = 0
  driver.now += 20
  session.pointerDown({ ...pointAt(maze, ring, startPolar), timestampMs: driver.now })
  while (Math.abs(done) < Math.abs(delta) - 1e-9 && spentMs < budgetMs) {
    if (watched !== null && watched(session.snapshot.ball.state === 'home')) {
      break
    }
    const next = Math.sign(delta) * Math.min(Math.abs(delta) - Math.abs(done), MOVE_STEP_RAD)
    const moveMs = (Math.abs(next) / REFERENCE_TURNING_SPEED_RAD_PER_S) * 1000
    driver.now += moveMs
    spentMs += moveMs
    session.pointerMove({ ...pointAt(maze, ring, startPolar + done + next), timestampMs: driver.now })
    done += next
    tickFor(driver, moveMs)
  }
  driver.now += HOLD_MS
  session.pointerUp({ ...pointAt(maze, ring, startPolar + done), timestampMs: driver.now })
  tickFor(driver, HOLD_MS)
  return session.snapshot.rings[ring].angle - from
}

/** Wait until a predicate holds (checked each tick) or the wait expires. */
const waitUntil = (driver: Driver, ms: number, done: () => boolean): boolean => {
  const ticks = Math.round(ms / TICK_MS)
  for (let i = 0; i < ticks; i++) {
    if (done()) {
      return true
    }
    tickFor(driver, TICK_MS)
  }
  return done()
}

const speedOf = (driver: Driver): number => {
  const ball = driver.session.snapshot.ball
  return Math.hypot(ball.vx, ball.vy)
}

/** The Ball's stage angle around the Maze centre, in [-π, π). */
const ballPolar = (driver: Driver, maze: MazeModel): number =>
  Math.atan2(
    driver.session.snapshot.ball.y - maze.centre.y,
    driver.session.snapshot.ball.x - maze.centre.x,
  )

/** The Ball's distance from the Maze centre, stage units. */
const ballRadius = (driver: Driver, maze: MazeModel): number =>
  Math.hypot(
    driver.session.snapshot.ball.x - maze.centre.x,
    driver.session.snapshot.ball.y - maze.centre.y,
  )

/** Positive rotation, in (0, 2π] (0 when already there), that brings `from` to `to` turning in direction `dir`. */
export function distIn(from: number, to: number, dir: 1 | -1): number {
  const raw = dir === 1 ? wrapToPi(to - from) : wrapToPi(from - to)
  if (raw === 0) {
    return 0
  }
  return raw > 0 ? raw : raw + TAU
}

/** The hub Pocket's chute: the lips' half-angle and how far out they reach. */
interface Chute {
  readonly halfAngle: number
}

const hubChute = (maze: MazeModel): Chute => {
  const pocket = maze.pockets.find(
    (candidate) => Math.abs(wrapToPi(candidate.angle - HUB_POCKET_ANGLE)) < 1e-6,
  )
  return { halfAngle: pocket?.halfAngle ?? 0.35 }
}

/**
 * Replay a plan headlessly. Solved replays report the simulated duration
 * (release to Home) and the executed post-release rotation per phase —
 * the raw material of the Pars and of the route's steps.
 *
 * `options.createSession` builds the Session the plan runs on; the default
 * constructs a plain unscored Session (the solver's own use). Tests pass
 * a scored Session — pars, progress store, Maze key — to replay a route
 * through exactly the game a player plays.
 */
export function replayRoute(
  maze: MazeModel,
  plan: RoutePlan,
  options: {
    createSession?: (maze: MazeModel) => GameSession
    /** Observes every simulated tick's snapshot, in order (the demo reel's recorder). */
    onTick?: (snapshot: SessionSnapshot) => void
    /** Extra ticks after the solve, still observed through `onTick` (the
     * demo reel's settle: Home's sensor fires the tick the falling Ball
     * enters its zone, and a fast drop is mid-air on that tick — the
     * recording should end with the Ball at rest, as the live game's
     * Results do). The result's `durationMs` stops at the solve either
     * way, so pars and curation are untouched. */
    settleMsAfterSolve?: number
  } = {},
): ReplayResult {
  const driver: Driver = {
    session: options.createSession ? options.createSession(maze) : new GameSession(maze),
    onTick: options.onTick ?? null,
    now: 0,
    ticks: 0,
  }
  const chute = hubChute(maze)
  const snap = () => driver.session.snapshot
  const isHome = () => snap().ball.state === 'home'
  const isTrapped = () => snap().ball.state === 'trapped'
  const phases: { -readonly [K in keyof ReplayPhases]: ReplayPhases[K] } = { ...NO_PHASES }
  const fail = (failure: ReplayFailure): ReplayResult => ({
    solved: false,
    durationMs: 0,
    rotation: 0,
    phases,
    failure,
    homeGate: null,
  })

  /** The home Gate closest to the chute when the Ball fell in unbidden. */
  const gateUnderHub = (): number => {
    const ringAngle = snap().rings.inner.angle
    let best = 0
    maze.inner.innerWall.gates.forEach((gate, index) => {
      const bestGate = maze.inner.innerWall.gates[best]
      const offset = Math.abs(wrapToPi(gate.angle + ringAngle - HUB_POCKET_ANGLE))
      const bestOffset = bestGate === undefined ? Infinity : Math.abs(wrapToPi(bestGate.angle + ringAngle - HUB_POCKET_ANGLE))
      if (offset < bestOffset) {
        best = index
      }
    })
    return best
  }
  /** The solve's result, recording the settle tail when asked for. The
   * settle is recording-only: report the solve's own duration. */
  const solveResult = (gateIndex: number): ReplayResult => {
    const settleMs = options.settleMsAfterSolve ?? 0
    if (settleMs > 0) {
      const solvedTick = driver.ticks
      tickFor(driver, settleMs)
      return finish({ ...driver, ticks: solvedTick }, releaseTick, phases, gateIndex)
    }
    return finish(driver, releaseTick, phases, gateIndex)
  }
  const done = (gateIndex: number): ReplayResult => solveResult(gateIndex)

  /**
   * Seated: in the Inner Ring, on the hub wall (not perched on a lip's
   * tip), between the chute's lips.
   */
  const seated = (): boolean => {
    const ball = snap().ball
    return (
      ball.region === 'inner' &&
      ballRadius(driver, maze) <= maze.inner.innerWall.radius + ball.radius + SEAT_TOLERANCE &&
      Math.abs(wrapToPi(ballPolar(driver, maze) - HUB_POCKET_ANGLE)) <= chute.halfAngle - 0.02
    )
  }

  // Pre-release (free, uncounted): align the Entry Gate under the Spout,
  // then the Transfer Gate under the rim Pocket.
  turnBy(driver, maze, 'outer', plan.entry.rotation, null, 30_000)
  turnBy(driver, maze, 'inner', plan.transfer.rotation, null, 30_000)

  // Release.
  driver.now += 10
  driver.session.pointerDown({ x: maze.spout.x + 6, y: maze.spout.y - 4, timestampMs: driver.now })
  driver.session.pointerUp({ x: maze.spout.x + 4, y: maze.spout.y - 6, timestampMs: driver.now + 80 })
  tickFor(driver, 80)
  if (snap().phase !== 'running') {
    return fail('release')
  }
  const releaseTick = driver.ticks

  // The Ball settles into the rim Pocket — or, when a moat-wall Gate
  // already covers the Pocket at release, drops straight through.
  const pocketed = waitUntil(driver, WAITS.pocket, () => {
    const ball = snap().ball
    return (
      ball.state === 'home' ||
      ball.region === 'moat' ||
      ball.region === 'inner' ||
      (ball.region === 'outer' && speedOf(driver) < 6)
    )
  })
  if (!pocketed || isTrapped()) {
    return fail('pocket')
  }

  // Drop: sweep the first moat-wall Gate under the Pocketed Ball.
  if (snap().ball.region === 'outer' && plan.drop.rotation !== 0) {
    phases.drop = turnBy(
      driver,
      maze,
      'outer',
      plan.drop.rotation,
      (home) => home || snap().ball.region !== 'outer',
      20_000,
    )
  }
  const transferred = waitUntil(driver, WAITS.transfer, () => {
    const ball = snap().ball
    return ball.state === 'home' || ball.region === 'inner'
  })
  if (!transferred || isTrapped()) {
    return fail('transfer')
  }
  if (isHome()) {
    return done(gateUnderHub())
  }

  /**
   * The plan is dead: the Ball met a Trap, fell out of the Maze, is back
   * in the Outer Ring, or has settled in the Moat to wait for a return
   * Gate this Route does not turn. The Moat's rest is *in play* for the
   * Session (ADR 0021) — it is this driver's own give-up, because the
   * Route that follows assumes the Ball reached the Inner Ring. A Ball
   * clipping the Transfer Gate's edge, or at the top of a bounce,
   * flickers into the Moat for a moment on its way in; only a quarter of
   * a second at rest there counts, so a flicker never ends a wait early.
   */
  let moatRestSamples = 0
  const lost = (): boolean => {
    const ball = snap().ball
    // The Session's own Lost ruling (a Ball fallen out of the Maze, a
    // Black Hole escape past the rim's margin) fails the Attempt in the
    // stream: the route died with it.
    if (isTrapped() || ball.state === 'lost' || ball.state === 'popped' || ball.region === 'outer') {
      return true
    }
    moatRestSamples = ball.region === 'moat' && speedOf(driver) < CALM_SPEED ? moatRestSamples + 1 : 0
    return moatRestSamples >= 15
  }

  if (maze.gravityMode === 'radial') {
    // The orbit ending (ADR 0018): a Black Hole Ball never settles — the
    // pull keeps it circling the innermost wall's valley, which has no
    // lowest point — so the route ends by turning a home Gate onto the
    // orbit's path and letting the circling Ball drop through. No carry
    // exists there; the turn is aimed at the Ball's measured position,
    // and the wait spans laps.
    const homeGate = chooseHomeTurn(driver, maze, plan.home.dir)
    if (homeGate === null) {
      return fail('home')
    }
    phases.home = turnBy(driver, maze, 'inner', homeGate.rotation, (home) => home || lost(), 20_000)
    const homed = waitUntil(driver, WAITS.home * 2, () => isHome() || lost())
    if (lost()) {
      return fail('transfer')
    }
    return homed ? solveResult(homeGate.gateIndex) : fail('home')
  }

  // Let the Ball come to rest in the Inner Ring — unless it is lost on
  // the way. A hard bounce can send it back out through the Transfer
  // Gate; the Moat's return Gate then hands it to the Outer Ring, where
  // a Trap may take it. Either way this drop did not deliver.
  waitUntil(driver, WAITS.settle, () => isHome() || lost() || speedOf(driver) < CALM_SPEED)
  if (isHome()) {
    return done(gateUnderHub())
  }
  if (lost()) {
    return fail('transfer')
  }

  // Carry: the Paddle sweeps the Ball into the chute. A Ball that seated
  // itself needs no carry, whichever direction the plan proposed.
  if (plan.carry === null && !seated()) {
    return fail('carry')
  }
  if (plan.carry !== null) {
    let target: number
    if (maze.gravityMode === 'radial') {
      // A Black Hole carry is measured, never lapped (ADR 0018): the
      // Ball rides the innermost wall quasi-statically — the pull holds
      // it in the wall's valley while the Rings sweep underneath — so a
      // lap would sweep the home Gate across the Ball and drop it in
      // uninvited. Aim the push the short way to the chute: the paddle's
      // approach to the Ball, then the Ball's ride at the slip the pull
      // dictates, capped inside the home Gate's lag (the generator
      // places the Gate one full sweep downstream, beyond this cap).
      const paddle = maze.inner.paddles[0]
      const ballNow = ballPolar(driver, maze)
      const carryDir = distIn(ballNow, HUB_POCKET_ANGLE, 1) <= distIn(ballNow, HUB_POCKET_ANGLE, -1) ? 1 : -1
      const approach = paddle === undefined ? 0 : distIn(wrapToPi(paddle.angle + snap().rings.inner.angle), ballNow, carryDir)
      const ride = distIn(ballNow, HUB_POCKET_ANGLE, carryDir) * BH_CARRY_SLIP
      target = carryDir * Math.min(approach + ride + 0.5, BH_CARRY_SWEEP_CAP)
    } else {
      // The planned sweep is an estimate from a Ball resting at the
      // bottom; a lap is added so a Ball elsewhere is still collected.
      const lap = Math.sign(plan.carry.rotation) * TAU
      target = plan.carry.rotation + lap
    }
    phases.carry = turnBy(
      driver,
      maze,
      'inner',
      target,
      (home) => home || lost() || seated(),
      WAITS.carry,
    )
    if (isHome()) {
      return done(gateUnderHub())
    }
    if (lost()) {
      return fail('transfer')
    }
    waitUntil(driver, WAITS.chuteRest, () => isHome() || lost() || (seated() && speedOf(driver) < CALM_SPEED))
    if (isHome()) {
      return done(gateUnderHub())
    }
    if (lost()) {
      return fail('transfer')
    }
    if (!seated()) {
      return fail('carry')
    }
  }

  // Let the Ball come to rest in the chute (it slides to a lip).
  waitUntil(driver, WAITS.chuteRest, () => isHome() || lost() || speedOf(driver) < CALM_SPEED)
  if (isHome()) {
    return done(gateUnderHub())
  }
  if (lost()) {
    return fail('transfer')
  }
  if (!seated()) {
    return fail('home')
  }

  // Home: in the planned direction, the home Gate with the least
  // rotation to the Ball's measured position.
  const homeGate = chooseHomeTurn(driver, maze, plan.home.dir)
  if (homeGate === null) {
    return fail('home')
  }
  phases.home = turnBy(driver, maze, 'inner', homeGate.rotation, (home) => home || lost(), 20_000)
  const homed = waitUntil(driver, WAITS.home, () => isHome() || lost())
  if (lost()) {
    return fail('transfer')
  }
  return homed ? solveResult(homeGate.gateIndex) : fail('home')
}

/**
 * The home Gate with the least rotation to the Ball's position in
 * direction `dir`, and that signed rotation. Null without a home Gate.
 */
function chooseHomeTurn(
  driver: Driver,
  maze: MazeModel,
  dir: 1 | -1,
): { gateIndex: number; rotation: number } | null {
  const ringAngle = driver.session.snapshot.rings.inner.angle
  const ball = ballPolar(driver, maze)
  let best: { gateIndex: number; rotation: number } | null = null
  maze.inner.innerWall.gates.forEach((gate, gateIndex) => {
    const rotation = distIn(gate.angle + ringAngle, ball, dir)
    if (best === null || rotation < Math.abs(best.rotation)) {
      best = { gateIndex, rotation: dir * rotation }
    }
  })
  return best
}

const finish = (driver: Driver, releaseTick: number, phases: ReplayPhases, homeGate: number): ReplayResult => ({
  solved: true,
  durationMs: (driver.ticks - releaseTick) * TICK_MS,
  rotation: Math.abs(phases.drop) + Math.abs(phases.carry) + Math.abs(phases.home),
  phases: { drop: phases.drop, carry: phases.carry, home: phases.home },
  failure: null,
  homeGate,
})
