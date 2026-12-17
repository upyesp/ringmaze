import { describe, expect, it } from 'vitest'
import { HUB_POCKET_ANGLE, POCKET_ANGLE_DROP_ZONE } from '../src/content/generator'
import { playedMazes } from '../src/content/played-mazes'
import type { RouteStep } from '../src/content/solver'
import { wrapToPi } from '../src/session/geometry'
import { GameSession, type PointerSample } from '../src/session/game-session'
import { InMemoryProgressAdapter, PROGRESS_STORAGE_KEY, ProgressStore } from '../src/session/progress'
import type { SessionSnapshot } from '../src/session/snapshot'
import { TICK_MS, tapSpout, turnRingTo } from './helpers/drive'

/**
 * Hints (ticket #10): every assertion goes through the Session's public
 * surface — the snapshot, the event stream and the useHint seam. The
 * played Mazes' checked-in Routes (pinned against fresh solves by the
 * content tests) are the independent source of truth for which step a
 * Hint must reveal.
 *
 * One played Maze drives the whole suite: warm-up bramble, whose route
 * is entry → transfer → drop (the Moat-wall Gate swept under the
 * Pocketed Ball) → carry → home. It carries every step role, so the
 * tests can reach each progress point by driving the route itself.
 */
const played = playedMazes().find((candidate) => candidate.curated.tier === 'warm-up' && candidate.curated.number === 2)!
const maze = played.maze
const route = played.route

/** The route's step of a given wall (and role, when given). */
function stepOf(wall: RouteStep['wall'], role?: RouteStep['role']): RouteStep {
  const step = route.steps.find((candidate) => candidate.wall === wall && (role === undefined || candidate.role === role))
  if (step === undefined) {
    throw new Error(`the route has no ${role ?? ''} ${wall} step`)
  }
  return step
}

/** The route's carry step (its wall is 'home'; the role is what it does). */
const CARRY = route.steps.find((candidate) => candidate.role === 'carry')!

const ENTRY = stepOf('entry')
const TRANSFER = stepOf('transfer')
const HOME = stepOf('home', 'align')

/** A scored Session over the played Maze, with its checked-in Route. */
function hintedSession(options: { progress?: ProgressStore } = {}): GameSession {
  return new GameSession(maze, {
    pars: played.curated.pars,
    route: played.route,
    progress: options.progress ?? null,
  })
}

/** A stage point at polar (radius, angle) around the played Maze's centre. */
const at = (radius: number, angle: number): { x: number; y: number } => ({
  x: maze.centre.x + radius * Math.cos(angle),
  y: maze.centre.y + radius * Math.sin(angle),
})

/** The Ball's polar angle around the centre, from the snapshot. */
function ballPolar(snapshot: SessionSnapshot): number {
  return Math.atan2(snapshot.ball.y - maze.centre.y, snapshot.ball.x - maze.centre.x)
}

function ballRadius(snapshot: SessionSnapshot): number {
  return Math.hypot(snapshot.ball.x - maze.centre.x, snapshot.ball.y - maze.centre.y)
}

function speedOf(snapshot: SessionSnapshot): number {
  return Math.hypot(snapshot.ball.vx, snapshot.ball.vy)
}

/** The hub Pocket's chute, as the driver sizes it: half its lip-to-lip opening. */
const HUB_CHUTE_HALF_ANGLE =
  maze.pockets.find((pocket) => Math.abs(wrapToPi(pocket.angle - HUB_POCKET_ANGLE)) < 1e-6)?.halfAngle ?? 0.35

/** Seated: in the Inner Ring, on the hub wall, between the chute's lips. */
function seated(snapshot: SessionSnapshot): boolean {
  return (
    snapshot.ball.region === 'inner' &&
    ballRadius(snapshot) <= maze.inner.innerWall.radius + snapshot.ball.radius + 6 &&
    Math.abs(wrapToPi(ballPolar(snapshot) - HUB_POCKET_ANGLE)) <= HUB_CHUTE_HALF_ANGLE - 0.02
  )
}

/** Tick one at a time until a predicate holds or the budget runs out. */
function waitUntil(session: GameSession, budgetMs: number, done: (snapshot: SessionSnapshot) => boolean): boolean {
  const ticks = Math.round(budgetMs / TICK_MS)
  for (let i = 0; i < ticks; i++) {
    if (done(session.snapshot)) {
      return true
    }
    session.tick(TICK_MS)
  }
  return done(session.snapshot)
}

const waitUntilRegion = (session: GameSession, region: SessionSnapshot['ball']['region']): boolean =>
  waitUntil(session, 8000, (snapshot) => snapshot.ball.region === region)

/**
 * A driver-style watched sweep: move the pointer in small arcs at the
 * reference turning speed, ticking between moves, and stop the drag the
 * moment `stop` holds (a careful player stops turning when the Ball
 * responds). Mirrors the content pipeline's own route driver.
 */
function watchedSweep(
  session: GameSession,
  ring: 'inner' | 'outer',
  total: number,
  stop: (snapshot: SessionSnapshot) => boolean,
): void {
  if (total === 0) {
    return
  }
  const radius = ring === 'outer' ? 185 : 100
  const startPolar = ring === 'outer' ? 0 : Math.PI / 4
  const sample = (polar: number, timestampMs: number): PointerSample => ({ ...at(radius, polar), timestampMs })
  session.pointerDown(sample(startPolar, 0))
  let done = 0
  let now = 0
  let stopped = false
  while (Math.abs(done) < Math.abs(total) - 1e-9 && !stopped) {
    const next = Math.sign(total) * Math.min(Math.abs(total) - Math.abs(done), 0.1)
    const moveMs = (Math.abs(next) / 2) * 1000
    now += moveMs
    session.pointerMove(sample(startPolar + done + next, now))
    done += next
    const ticks = Math.round(moveMs / TICK_MS)
    for (let i = 0; i < ticks; i++) {
      session.tick(TICK_MS)
      if (stop(session.snapshot)) {
        stopped = true
        break
      }
    }
  }
  now += 260
  session.pointerUp(sample(startPolar + done, now))
  waitUntil(session, 260, () => false)
}

/** The carried Ball seats itself: sweep the planned carry plus a lap until it does. */
function carryAndSeat(session: GameSession): void {
  const total = CARRY.rotation + Math.sign(CARRY.rotation) * Math.PI * 2
  watchedSweep(session, CARRY.ring, total, (snapshot) => snapshot.ball.state === 'home' || seated(snapshot))
  expect(waitUntil(session, 3000, (snapshot) => snapshot.ball.state === 'home' || (seated(snapshot) && speedOf(snapshot) < 15))).toBe(true)
}

/** Align the route's pre-release steps and release the Ball on the route. */
function releaseOnRoute(session: GameSession): void {
  turnRingTo(session, ENTRY.ring, ENTRY.rotation)
  turnRingTo(session, TRANSFER.ring, TRANSFER.rotation)
  tapSpout(session)
  expect(waitUntil(session, 2000, (snapshot) => snapshot.phase === 'running')).toBe(true)
}

/** The route's drop step (the Moat-wall Gate swept under the Pocketed Ball). */
const DROP = stepOf('moat')

/** Wait for the released Ball to settle into the rim Pocket, then sweep
 * the route's drop so it crosses the Moat inward. The Ball must first be
 * seen in full fall — it hops the Spout's lip on leaving, and that
 * bounce reads momentarily as rest. */
function dropInward(session: GameSession): void {
  expect(waitUntil(session, 5000, (snapshot) => speedOf(snapshot) > 200)).toBe(true)
  expect(waitUntil(session, 5000, (snapshot) => snapshot.ball.region === 'outer' && speedOf(snapshot) < 15)).toBe(true)
  watchedSweep(session, DROP.ring, DROP.rotation, (snapshot) => snapshot.ball.region !== 'outer')
}

/** The signed home turn bringing the home Gate under the Ball's measured position, in `dir`. */
function homeTurnUnder(snapshot: SessionSnapshot, dir: 1 | -1): number {
  const ringAngle = snapshot.rings.inner.angle
  const gate = maze.inner.innerWall.gates[HOME.gateIndex]!
  let rotation = dir === 1 ? wrapToPi(ballPolar(snapshot) - (gate.angle + ringAngle)) : wrapToPi((gate.angle + ringAngle) - ballPolar(snapshot))
  if (rotation === 0) {
    return 0
  }
  if (rotation < 0) {
    rotation += Math.PI * 2
  }
  return dir * rotation
}

describe('Hints', () => {
  it("before release, a Hint reveals the route's Entry step, aimed from where the Gate is now", () => {
    const session = hintedSession()
    session.useHint()
    const hint = session.snapshot.hint
    expect(hint).not.toBeNull()
    expect(hint?.ring).toBe(ENTRY.ring)
    expect(hint?.wall).toBe('entry')
    expect(hint?.role).toBe('align')
    expect(hint?.gateIndex).toBe(ENTRY.gateIndex)
    const gate = maze.outer.outerWall.gates[ENTRY.gateIndex]!
    // Ring-relative: the presentation adds the Ring's angle to place it.
    expect(hint?.gateAngle).toBe(gate.angle)
    expect(hint?.gateHalfAngle).toBe(gate.halfAngle)
    // Adaptive, not the route's planned literal: with the Rings at their
    // initial angles, the rotation is the shortest way from the Gate's
    // stored angle to the Spout, and the direction is its sign.
    const spoutPolar = Math.atan2(maze.spout.y - maze.centre.y, maze.spout.x - maze.centre.x)
    const expected = wrapToPi(spoutPolar - gate.angle)
    expect(hint?.rotationToTarget).toBeCloseTo(expected, 9)
    expect(hint?.turnDirection).toBe(expected >= 0 ? 1 : -1)
    // The cost and the event.
    expect(session.snapshot.hintsRemaining).toBe(2)
    expect(session.takeEvents()).toEqual([{ type: 'hintShown' }])
  })

  it('turning as the reveal says aligns the Gate, and the reveal follows its Ring turn', () => {
    const session = hintedSession()
    session.useHint()
    const first = session.snapshot.hint!
    expect(first.rotationToTarget).not.toBe(0)

    // Mid-turn: the ring-relative Gate stays put while the rotation to
    // its working position shrinks — following the Ring's rotation.
    turnRingTo(session, 'outer', first.rotationToTarget / 2)
    const mid = session.snapshot.hint!
    expect(mid.gateAngle).toBe(first.gateAngle)
    expect(Math.abs(mid.rotationToTarget)).toBeCloseTo(Math.abs(first.rotationToTarget) / 2, 6)

    // Turned fully as the reveal said: the Gate sits under the Spout.
    turnRingTo(session, 'outer', first.rotationToTarget)
    const aligned = session.snapshot.hint!
    expect(Math.abs(aligned.rotationToTarget)).toBeLessThan(1e-6)
    expect(session.snapshot.spoutReady).toBe(true)
  })

  it('the reveal is the next unpassed route step along a driven attempt, and clears when that Gate is passed', () => {
    const session = hintedSession()

    // Pre-release: the Entry step.
    session.useHint()
    expect(session.snapshot.hint?.wall).toBe('entry')

    // Release on the route: the Ball passes the Entry Gate, so the
    // highlight clears without another Hint.
    releaseOnRoute(session)
    expect(session.snapshot.hint).toBeNull()

    // Falling in the Outer Ring: the next unpassed step is the Transfer.
    session.useHint()
    const transfer = session.snapshot.hint
    expect(transfer?.ring).toBe(TRANSFER.ring)
    expect(transfer?.wall).toBe('transfer')
    expect(transfer?.role).toBe('align')
    expect(transfer?.gateIndex).toBe(TRANSFER.gateIndex)
    const transferGate = maze.inner.outerWall.gates[TRANSFER.gateIndex]!
    expect(transfer?.gateAngle).toBe(transferGate.angle)

    // The Ball settles into the rim Pocket with the Transfer highlight
    // standing, and sweeping the route's drop sends it across the Moat.
    // The crossing is quick, so the sweep records tick by tick: the
    // Transfer highlight persists the whole way over the Moat — …
    expect(waitUntil(session, 5000, (snapshot) => speedOf(snapshot) > 200)).toBe(true)
    expect(waitUntil(session, 5000, (snapshot) => snapshot.ball.region === 'outer' && speedOf(snapshot) < 15)).toBe(true)
    let sawMoatWithTransfer: boolean | null = null
    const observe = (): void => {
      if (session.snapshot.ball.region === 'moat' && sawMoatWithTransfer === null) {
        sawMoatWithTransfer = session.snapshot.hint?.wall === 'transfer'
      }
    }
    const dropRadius = DROP.ring === 'outer' ? 185 : 100
    const dropStartPolar = DROP.ring === 'outer' ? 0 : Math.PI / 4
    const dropSample = (polar: number, timestampMs: number): PointerSample => ({ ...at(dropRadius, polar), timestampMs })
    session.pointerDown(dropSample(dropStartPolar, 0))
    let dropDone = 0
    let dropNow = 0
    while (Math.abs(dropDone) < Math.abs(DROP.rotation) - 1e-9) {
      const next = Math.sign(DROP.rotation) * Math.min(Math.abs(DROP.rotation) - Math.abs(dropDone), 0.1)
      const moveMs = (Math.abs(next) / 2) * 1000
      dropNow += moveMs
      session.pointerMove(dropSample(dropStartPolar + dropDone + next, dropNow))
      dropDone += next
      for (let i = 0; i < Math.round(moveMs / TICK_MS); i++) {
        session.tick(TICK_MS)
        observe()
      }
    }
    dropNow += 260
    session.pointerUp(dropSample(dropStartPolar + dropDone, dropNow))
    for (let i = 0; i < Math.round(260 / TICK_MS); i++) {
      session.tick(TICK_MS)
      observe()
    }
    expect(sawMoatWithTransfer).toBe(true)
    // …and clears once the Ball has passed the Transfer Gate inward.
    expect(waitUntilRegion(session, 'inner')).toBe(true)
    expect(session.snapshot.hint).toBeNull()

    // The Ball runs down to the Inner Ring's bottom, unseated: the next
    // unpassed step is the carry, with the route's direction. (Lighter
    // air friction lets it coast longer before resting — allow for it.)
    expect(waitUntil(session, 8000, (snapshot) => speedOf(snapshot) < 15)).toBe(true)
    session.useHint()
    const carry = session.snapshot.hint
    expect(carry?.role).toBe('carry')
    expect(carry?.ring).toBe(CARRY.ring)
    expect(carry?.wall).toBe(CARRY.wall)
    expect(carry?.gateIndex).toBe(CARRY.gateIndex)
    expect(carry?.turnDirection).toBe(Math.sign(CARRY.rotation))
    expect(carry?.rotationToTarget).toBe(0)
    // That was the third and last Hint.
    expect(session.snapshot.hintsRemaining).toBe(0)

    // Seating the Ball passes the carry step: its highlight clears, and
    // with no Hints left nothing more can be revealed.
    carryAndSeat(session)
    expect(session.snapshot.hint).toBeNull()
    session.useHint()
    expect(session.snapshot.hint).toBeNull()
    expect(session.snapshot.hintsRemaining).toBe(0)

    // The Attempt still finishes the route's way.
    const before = session.snapshot
    const dir: 1 | -1 = HOME.rotation >= 0 ? 1 : -1
    watchedSweep(session, 'inner', homeTurnUnder(before, dir), (snapshot) => snapshot.ball.state === 'home')
    expect(waitUntil(session, 8000, (snapshot) => snapshot.ball.state === 'home')).toBe(true)
    expect(session.snapshot.phase).toBe('results')
    expect(session.snapshot.result).toBe('solved')
  })

  it('a Hint when the Ball is seated reveals the home step for the seated Ball, and clears at Home', () => {
    const session = hintedSession()
    releaseOnRoute(session)
    dropInward(session)
    expect(waitUntilRegion(session, 'inner')).toBe(true)
    carryAndSeat(session)
    expect(seated(session.snapshot)).toBe(true)

    session.useHint()
    const home = session.snapshot.hint
    expect(home).not.toBeNull()
    expect(home?.role).toBe('align')
    expect(home?.ring).toBe(HOME.ring)
    expect(home?.wall).toBe('home')
    expect(home?.gateIndex).toBe(HOME.gateIndex)
    const gate = maze.inner.innerWall.gates[HOME.gateIndex]!
    expect(home?.gateAngle).toBe(gate.angle)
    // Aimed at the seated Ball's measured position: nearly aligned.
    expect(Math.abs(home?.rotationToTarget ?? Math.PI)).toBeLessThan(0.6)
    expect(home?.turnDirection).toBe((home?.rotationToTarget ?? 0) >= 0 ? 1 : -1)

    // Turn as revealed: the Gate arrives under the Ball, which passes it
    // to Home — the Attempt ends and the highlight is gone.
    watchedSweep(session, 'inner', home!.rotationToTarget, (snapshot) => snapshot.ball.state === 'home')
    expect(waitUntil(session, 8000, (snapshot) => snapshot.ball.state === 'home')).toBe(true)
    const finished = session.snapshot
    expect(finished.result).toBe('solved')
    expect(finished.hint).toBeNull()
    // The Attempt ended: Hints do nothing any more.
    const remaining = finished.hintsRemaining
    session.useHint()
    expect(session.snapshot.hintsRemaining).toBe(remaining)
    // One Hint was spent, and one HintShown announced it.
    const events = session.takeEvents().map((event) => event.type)
    expect(events.filter((type) => type === 'hintShown')).toHaveLength(1)
    // Both Pars are met on this Maze's shipped positions (the driven
    // carry turns 4.68 rad against a 5.61 par), so the Attempt earns
    // two Stars — the extra Hint it spent does not take one away.
    expect(finished.stars).toBe(2)
  })

  it('with the Transfer misaligned, a Ball held in the Moat is still shown the Transfer step', () => {
    // Warm-Up t-1000 carries the scenario since the fixed rim sizes: on
    // quiet-harbour the Ball's Moat slide now carries it to a Moat-wall
    // Gate at the bottom and hands it back to the Outer Ring; on
    // t-1000 it settles, which is what this scenario needs.
    const playedMaze = playedMazes().find((candidate) => candidate.curated.tier === 'warm-up' && candidate.curated.number === 4)!
    const scenarioMaze = playedMaze.maze
    const scenarioRoute = playedMaze.route
    const stepOfWall = (wall: RouteStep['wall']): RouteStep =>
      scenarioRoute.steps.find((candidate) => candidate.wall === wall)!
    const ENTRY_STEP = stepOfWall('entry')
    const MOAT_STEP = stepOfWall('moat')
    const TRANSFER_STEP = stepOfWall('transfer')
    const session = new GameSession(scenarioMaze, { pars: playedMaze.curated.pars, route: scenarioRoute, progress: null })
    // Align the Entry Gate only; the Transfer Gate stays away from the
    // Pocket, so a drop through the Moat wall cannot deliver the Ball.
    turnRingTo(session, ENTRY_STEP.ring, ENTRY_STEP.rotation)
    tapSpout(session)
    expect(waitUntil(session, 2000, (snapshot) => snapshot.phase === 'running')).toBe(true)

    // Spend the Hint in the Outer Ring: the Transfer step is next.
    session.useHint()
    expect(session.snapshot.hint?.wall).toBe('transfer')

    // Sweep the route's Moat Gate over the Pocket: the Ball drops into
    // the Moat, finds no Transfer Gate, and rests at its bottom.
    const outerAngle = session.snapshot.rings.outer.angle
    const moatGate = scenarioMaze.outer.innerWall.gates[MOAT_STEP.gateIndex]!
    const sweep = wrapToPi(POCKET_ANGLE_DROP_ZONE - (moatGate.angle + outerAngle))
    if (Math.abs(sweep) > 1e-9) {
      watchedSweep(session, 'outer', sweep, (snapshot) => snapshot.ball.region !== 'outer')
    }
    expect(waitUntilRegion(session, 'moat')).toBe(true)
    // The Ball slides to the Moat's bottom and settles there (the driver
    // gives its transfer waits 7000 ms; the same patience applies here).
    expect(waitUntil(session, 7000, (snapshot) => speedOf(snapshot) < 15)).toBe(true)
    expect(session.snapshot.ball.region).toBe('moat')

    // The Transfer Gate has not been passed, so the active reveal —
    // still the Transfer step, aimed at the drop zone — stands.
    const hint = session.snapshot.hint
    expect(hint?.wall).toBe('transfer')
    expect(hint?.gateIndex).toBe(TRANSFER_STEP.gateIndex)
    const transferGate = scenarioMaze.inner.outerWall.gates[TRANSFER_STEP.gateIndex]!
    const expected = wrapToPi(POCKET_ANGLE_DROP_ZONE - (transferGate.angle + session.snapshot.rings.inner.angle))
    expect(hint?.rotationToTarget).toBeCloseTo(expected, 9)
  })

  it('a Session without a Route spends the Hint but reveals nothing', () => {
    const session = new GameSession(maze, { pars: played.curated.pars })
    session.useHint()
    expect(session.snapshot.hintsRemaining).toBe(2)
    expect(session.snapshot.hint).toBeNull()
    expect(session.takeEvents()).toEqual([{ type: 'hintShown' }])
  })

  it('restart and abandon clear the reveal and restore the count', () => {
    const session = hintedSession()
    session.useHint()
    expect(session.snapshot.hint).not.toBeNull()
    session.restart()
    expect(session.snapshot.hint).toBeNull()
    expect(session.snapshot.hintsRemaining).toBe(3)

    session.useHint()
    session.useHint()
    expect(session.snapshot.hintsRemaining).toBe(1)
    session.abandon()
    expect(session.snapshot.hint).toBeNull()
    expect(session.snapshot.hintsRemaining).toBe(3)
  })

  it('three Hints then nothing: a fourth request spends and reveals nothing', () => {
    const session = hintedSession()
    session.useHint()
    session.useHint()
    session.useHint()
    expect(session.snapshot.hintsRemaining).toBe(0)
    expect(session.snapshot.hint?.wall).toBe('entry')
    session.useHint()
    expect(session.snapshot.hintsRemaining).toBe(0)
    expect(session.takeEvents()).toEqual([{ type: 'hintShown' }, { type: 'hintShown' }, { type: 'hintShown' }])
  })

  it('each spent Hint lowers the live star-pace by one', () => {
    const session = hintedSession()
    expect(session.snapshot.starPace).toBe(3)
    session.useHint()
    expect(session.snapshot.starPace).toBe(2)
    session.useHint()
    expect(session.snapshot.starPace).toBe(1)
    // Floored: the pace never drops below one Star.
    session.useHint()
    expect(session.snapshot.starPace).toBe(1)
  })

  it('asks for confirmation on the device until it is given, through the store', () => {
    const adapter = new InMemoryProgressAdapter()
    const session = hintedSession({ progress: new ProgressStore(adapter) })
    expect(session.snapshot.hintConfirmationNeeded).toBe(true)
    session.confirmHintCost()
    expect(session.snapshot.hintConfirmationNeeded).toBe(false)
    // Persisted under the versioned key.
    const payload = JSON.parse(adapter.read(PROGRESS_STORAGE_KEY) ?? '{}') as { hintConfirmed?: boolean }
    expect(payload.hintConfirmed).toBe(true)
    // A store built on the same adapter remembers.
    const next = hintedSession({ progress: new ProgressStore(adapter) })
    expect(next.snapshot.hintConfirmationNeeded).toBe(false)
  })

  it('a Session without a store needs no confirmation', () => {
    const session = hintedSession()
    expect(session.snapshot.hintConfirmationNeeded).toBe(false)
    expect(() => session.confirmHintCost()).not.toThrow()
  })
})
