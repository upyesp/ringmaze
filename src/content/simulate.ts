import type { MazeModel, RingId } from './maze'
import { GameSession } from '../session/game-session'
import { polarPoint, wrapToPi } from '../session/geometry'
import { HUB_POCKET_ANGLE } from './generator'
import { REFERENCE_TURNING_SPEED_RAD_PER_S } from './pars'

/**
 * The headless route driver: the bridge between the abstract route and
 * the Session's physics (spec: "every route is validated by headless
 * simulation through the Session's physics"). It executes a plan through
 * the Game Session's public input surface — pointer events and frame
 * ticks — exactly as a player would: slow one-to-one drags at the
 * reference turning speed, a Spout tap, and waits on the Ball's region
 * and state. No wall clock, no internals; deterministic by construction.
 *
 * A plan is the executable form of a route: two pre-release alignments
 * (Entry Gate under the Spout, Transfer Gate under the rim Pocket — both
 * free, spec: "Turning before release is free and uncounted"), then the
 * post-release steps whose rotation and duration the Pars measure.
 */

/** One 60 Hz tick, the fixed timestep the driver advances in. */
const TICK_MS = 1000 / 60
/** Drag radius inside each Ring's band (stage units, spike-tested). */
const DRAG_RADIUS = { inner: 100, outer: 185 } as const
/** Pointer polar starting angle per Ring (spike-tested). */
const DRAG_START_POLAR = { inner: Math.PI / 4, outer: 0 } as const
/** Pointer arc per move; small enough to stay one-to-one and flick-free. */
const MOVE_STEP_RAD = 0.1
/** Settling time after a drag's last move, so no flick velocity is left. */
const HOLD_MS = 260
/** Waits (simulated ms) per phase before a candidate route fails. */
const WAITS = {
  pocket: 5000,
  transfer: 7000,
  carry: 16000,
  home: 7000,
} as const

/** The executable form of a route (see the module comment). */
export interface RoutePlan {
  readonly entry: { gateIndex: number; rotation: number }
  readonly transfer: { gateIndex: number; rotation: number }
  /** Signed sweep that first brings a moat-wall Gate to the rim Pocket; 0 when one already covers it at release. */
  readonly drop: { gateIndex: number; rotation: number }
  /** The Inner carry into the hub Pocket, or null when skipped. */
  readonly carry: { rotation: number } | null
  readonly home: { gateIndex: number; rotation: number }
}

/** How a candidate route failed validation, for diagnostics. */
export type ReplayFailure = 'release' | 'pocket' | 'drop' | 'transfer' | 'carry' | 'home'

export interface ReplayResult {
  /** True when the replayed route reached Home. */
  readonly solved: boolean
  /** Simulated ms from release to Home (only when solved). */
  readonly durationMs: number
  /** Post-release rotation actually executed, radians (the sum of `phases`). */
  readonly rotation: number
  /** Executed post-release rotation per phase, radians. */
  readonly phases: { readonly drop: number; readonly carry: number; readonly home: number }
  /** Null when solved; otherwise the phase that failed. */
  readonly failure: ReplayFailure | null
}

interface Driver {
  readonly session: GameSession
  now: number
  ticks: number
}

const tickFor = (driver: Driver, ms: number): void => {
  let remaining = ms
  while (remaining >= TICK_MS) {
    driver.session.tick(TICK_MS)
    driver.ticks += 1
    remaining -= TICK_MS
  }
  driver.now += ms
}

const pointAt = (maze: MazeModel, ring: RingId, polar: number): { x: number; y: number } =>
  polarPoint(maze.centre, DRAG_RADIUS[ring], polar)

/**
 * Drag a Ring by an exact signed sweep at the reference speed, ticking
 * the simulation as the pointer moves. Returns the rotation actually
 * executed: `watched` can stop the drag early (a careful player stops
 * turning the moment the Ball responds), and a total timeout aborts.
 */
const turnBy = (
  driver: Driver,
  maze: MazeModel,
  ring: RingId,
  delta: number,
  watched: ((stop: boolean) => boolean) | null,
  budgetMs: number,
): number => {
  if (delta === 0) {
    return 0
  }
  const session = driver.session
  const startPolar = DRAG_START_POLAR[ring]
  const from = session.snapshot.rings[ring].angle
  let done = 0
  let spentMs = 0
  driver.now += 20
  session.pointerDown({ ...pointAt(maze, ring, startPolar), timestampMs: driver.now })
  while (Math.abs(done) < Math.abs(delta) - 1e-9 && spentMs < budgetMs) {
    const next = Math.sign(delta) * Math.min(Math.abs(delta) - Math.abs(done), MOVE_STEP_RAD)
    const moveMs = (Math.abs(next) / REFERENCE_TURNING_SPEED_RAD_PER_S) * 1000
    driver.now += moveMs
    spentMs += moveMs
    session.pointerMove({ ...pointAt(maze, ring, startPolar + done + next), timestampMs: driver.now })
    done += next
    tickFor(driver, moveMs)
    if (watched !== null && watched(session.snapshot.ball.state === 'home')) {
      break
    }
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
    driver.session.tick(TICK_MS)
    driver.ticks += 1
    driver.now += TICK_MS
  }
  return done()
}

const speedOf = (driver: Driver): number => {
  const ball = driver.session.snapshot.ball
  return Math.hypot(ball.vx, ball.vy)
}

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

/** True when the Ball sits inside the hub Pocket's slot. */
const ballInHubSlot = (driver: Driver, maze: MazeModel): boolean =>
  driver.session.snapshot.ball.region === 'inner' &&
  ballRadius(driver, maze) <= 95 &&
  Math.abs(wrapToPi(ballPolar(driver, maze) - HUB_POCKET_ANGLE)) <= 0.45

/**
 * Replay a plan headlessly. Solved replays report the simulated duration
 * (release to Home) and the executed post-release rotation — the raw
 * material of the Pars.
 */
export function replayRoute(maze: MazeModel, plan: RoutePlan, _options: { timeoutMs?: number } = {}): ReplayResult {
  const driver: Driver = { session: new GameSession(maze), now: 0, ticks: 0 }
  const fail = (failure: ReplayFailure): ReplayResult => ({
    solved: false,
    durationMs: 0,
    rotation: 0,
    phases: { drop: 0, carry: 0, home: 0 },
    failure,
  })
  const snap = () => driver.session.snapshot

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
  const phases = { drop: 0, carry: 0, home: 0 }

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
  if (!pocketed || snap().ball.state === 'trapped') {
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
  if (!transferred || snap().ball.state === 'trapped') {
    return fail('transfer')
  }
  if (snap().ball.state === 'home') {
    return finish(driver, releaseTick, phases)
  }

  // Carry: the Inner Paddle sweeps the Ball to the hub Pocket (both
  // directions are searched by the solver; the drag stops when the
  // Paddle reaches the Pocket, as a careful player's does).
  if (plan.carry !== null) {
    const executed = turnBy(
      driver,
      maze,
      'inner',
      plan.carry.rotation,
      (home) => home || ballInHubSlot(driver, maze),
      WAITS.carry,
    )
    phases.carry = executed
    const held = waitUntil(driver, 2000, () => {
      const ball = snap().ball
      if (ball.state === 'home') {
        return true
      }
      return (
        ball.region === 'inner' &&
        Math.abs(wrapToPi(ballPolar(driver, maze) - HUB_POCKET_ANGLE)) <= 0.5 &&
        ballRadius(driver, maze) <= 95 &&
        speedOf(driver) < 25
      )
    })
    if (!held || snap().ball.state === 'trapped') {
      return fail('carry')
    }
    if (snap().ball.state === 'home') {
      return finish(driver, releaseTick, phases)
    }
  }

  // Home: bring the home Gate under the held Ball. When the Ball sits
  // in the hub Pocket's slot it rests against a lip, not necessarily at
  // the Pocket's centre, so the Gate is aimed at the Ball's actual
  // angle; otherwise the planned alignment stands.
  const aimAtBall =
    snap().ball.region === 'inner' &&
    ballRadius(driver, maze) <= 95 &&
    Math.abs(wrapToPi(ballPolar(driver, maze) - HUB_POCKET_ANGLE)) <= 0.6
  const homeGate = maze.inner.innerWall.gates[plan.home.gateIndex]
  if (homeGate === undefined) {
    return fail('home')
  }
  const target = aimAtBall
    ? ballPolar(driver, maze) - homeGate.angle
    : HUB_POCKET_ANGLE - homeGate.angle
  const executed = turnBy(
    driver,
    maze,
    'inner',
    shortestAngle(snap().rings.inner.angle, target),
    (home) => home,
    20_000,
  )
  phases.home = executed
  const home = waitUntil(driver, WAITS.home, () => snap().ball.state === 'home')
  if (!home) {
    return fail('home')
  }
  return finish(driver, releaseTick, phases)
}

const finish = (driver: Driver, releaseTick: number, phases: { drop: number; carry: number; home: number }): ReplayResult => ({
  solved: true,
  durationMs: (driver.ticks - releaseTick) * TICK_MS,
  rotation: Math.abs(phases.drop) + Math.abs(phases.carry) + Math.abs(phases.home),
  phases: { drop: phases.drop, carry: phases.carry, home: phases.home },
  failure: null,
})

/** The shortest signed rotation from `from` to `to`. */
const shortestAngle = (from: number, to: number): number => wrapToPi(to - from)
