import { describe, expect, it } from 'vitest'
import { createHandmadeMaze } from '../src/content/maze'
import { GameSession } from '../src/session/game-session'
import { runFor, sweepRing, tapSpout, TICK_MS, turnRingTo } from './helpers/drive'

/**
 * A Lost Ball (GLOSSARY: Lost; ADR 0014): a Ball that has passed out
 * through the Outer Ring's rim below the Maze's centre is out of the Maze
 * for good, and that ends the Attempt. The Session recognises it the
 * moment the Ball's centre is past the rim in the rim's lower half — the
 * same instant-relative rule a Trap applies — and fails the Attempt
 * through the path every fail shares.
 */

/** The Outer Ring channel's lowest point, where a released Ball comes to rest. */
const BOTTOM = Math.PI / 2
/**
 * The Outer Ring's angle that brings the rim Gate at ring-relative π/6
 * under the Maze's lowest point — under a Ball resting there.
 */
const RIM_GATE_UNDER_BOTTOM = BOTTOM - Math.PI / 6

/** The Transfer alignment the spike's solve path uses (entry Pocket polar
 *  minus the Transfer Gate's ring-relative π/3). */
const DROP_ALIGNMENT = -Math.PI / 2 + 0.355 - Math.PI / 3

/**
 * The Ball resting at the bottom of the Outer Ring's channel, inside the
 * rim and still in play: the spike's misaligned drop (ADR 0001) — out of
 * the rim Pocket into the Moat with no Transfer Gate aligned — then the
 * return Gate handing it back to the Outer Ring at its lowest point.
 * Observed through the snapshot alone, so the event stream is left
 * intact for the tests that read it.
 */
const ballAtBottom = (timerMs: number | null = null): GameSession => {
  const session = new GameSession(createHandmadeMaze(), { timerMs })
  tapSpout(session)
  runFor(session, 800)
  turnRingTo(session, 'outer', -2.74)
  runFor(session, 4000)
  expect(session.snapshot.ball.region).toBe('moat')
  turnRingTo(session, 'outer', BOTTOM)
  let returned = false
  let elapsed = 0
  while (elapsed < 3000 && !returned) {
    session.tick(TICK_MS)
    elapsed += TICK_MS
    returned = session.snapshot.ball.region === 'outer'
  }
  expect(returned, 'the return Gate must hand the Ball back').toBe(true)
  runFor(session, 1000)
  expect(session.snapshot.ball.region).toBe('outer')
  expect(session.snapshot.ball.state).toBe('free')
  expect(session.snapshot.phase).toBe('running')
  return session
}

/** The Ball's distance from the Maze centre, in stage units. */
const distanceFromCentre = (session: GameSession): number => {
  const { ball, maze } = session.snapshot
  return Math.hypot(ball.x - maze.centre.x, ball.y - maze.centre.y)
}

/** Release at the bottom, turn the rim Gate under the Ball, tick until it is Lost. */
const lostSession = (timerMs: number | null = null): GameSession => {
  const session = ballAtBottom(timerMs)
  turnRingTo(session, 'outer', RIM_GATE_UNDER_BOTTOM)
  let lost = false
  let elapsed = 0
  while (elapsed < 5000 && !lost) {
    session.tick(TICK_MS)
    elapsed += TICK_MS
    lost = session.snapshot.ball.state === 'lost'
  }
  expect(lost, 'the Ball must drop out through the rim Gate and be Lost').toBe(true)
  return session
}

describe('a Lost Ball', () => {
  it('is Lost the moment its centre passes the rim below the Maze\'s centre, and that fails the Attempt', () => {
    const session = lostSession()
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('results')
    expect(snapshot.result).toBe('failed')
    expect(snapshot.ball.state).toBe('lost')
    // Out of the Maze: past the rim, in its lower half — and only just:
    // the rule fires on the very substep the centre crosses the rim, not
    // once the Ball has settled beyond it (it comes to rest 13 units out).
    const rim = snapshot.maze.outer.outerWall.radius
    expect(distanceFromCentre(session)).toBeGreaterThan(rim)
    expect(distanceFromCentre(session)).toBeLessThan(rim + 2)
    expect(snapshot.ball.y).toBeGreaterThan(snapshot.maze.centre.y)
    // The fail path every fail shares: the cause's own event, then the failure.
    const events = session.takeEvents().map((event) => event.type)
    expect(events.slice(-2)).toEqual(['ballLost', 'attemptFailed'])
  })

  it('is still in play while it rests at the bottom of the Outer Ring, inside the rim', () => {
    const session = ballAtBottom()
    runFor(session, 3000)
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('running')
    expect(snapshot.result).toBeNull()
    expect(snapshot.ball.state).toBe('free')
    expect(distanceFromCentre(session)).toBeLessThan(snapshot.maze.outer.outerWall.radius)
  })

  it('is never Lost on the entry drop, the one passage through the rim that stays in play', () => {
    const session = new GameSession(createHandmadeMaze())
    tapSpout(session)
    let droppedOut = false
    for (let i = 0; i < 240; i++) {
      session.tick(TICK_MS)
      const { ball, maze } = session.snapshot
      // The released Ball crosses the rim right under the Spout, at the top.
      if (Math.hypot(ball.x - maze.centre.x, ball.y - maze.centre.y) > maze.outer.outerWall.radius) {
        droppedOut = true
        expect(ball.y).toBeLessThan(maze.centre.y)
      }
    }
    expect(droppedOut, 'the entry drop must cross the rim').toBe(true)
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('running')
    expect(snapshot.result).toBeNull()
    expect(snapshot.ball.state).toBe('free')
    expect(snapshot.ball.region).toBe('outer')
  })

  it('ends the Attempt like a Trap: clocks frozen, then the same Maze restarts from the Spout after about a second, everything reset', () => {
    const session = lostSession()
    const snapshot = session.snapshot
    expect(snapshot.solveTimeMs).toBeGreaterThan(0)
    expect(snapshot.rotation).toBeGreaterThan(0)
    const frozen = { solveTimeMs: snapshot.solveTimeMs, rotation: snapshot.rotation }
    // 59 ticks ≈ 983 ms: still in the fail window, the Ball still Lost.
    for (let i = 0; i < 59; i++) {
      session.tick(TICK_MS)
    }
    expect(session.snapshot.phase).toBe('results')
    expect(session.snapshot.result).toBe('failed')
    expect(session.snapshot.ball.state).toBe('lost')
    expect(session.snapshot.solveTimeMs).toBe(frozen.solveTimeMs)
    expect(session.snapshot.rotation).toBe(frozen.rotation)
    // The 60th tick passes one simulated second: the Maze restarts, and
    // the restarted Session is a fresh one, byte for byte.
    session.tick(TICK_MS)
    const restarted = session.snapshot
    expect(restarted.phase).toBe('ready')
    expect(restarted.result).toBeNull()
    expect(restarted.ball.state).toBe('held')
    expect(restarted.ball.region).toBe('spout')
    expect(restarted.hintsRemaining).toBe(3)
    expect(restarted.spoutReady).toBe(true)
    expect(JSON.stringify(restarted)).toBe(JSON.stringify(new GameSession(createHandmadeMaze()).snapshot))
  })

  it('fails a timed Maze the same way: the countdown freezes at the fail and is back to full on the restart', () => {
    const TIMER_MS = 30_000
    const session = lostSession(TIMER_MS)
    const remaining = session.snapshot.timerRemainingMs
    expect(remaining).not.toBeNull()
    expect(remaining!).toBeGreaterThan(0)
    expect(remaining!).toBeLessThan(TIMER_MS)
    runFor(session, 400)
    expect(session.snapshot.timerRemainingMs).toBe(remaining)
    runFor(session, 700)
    expect(session.snapshot.phase).toBe('ready')
    expect(session.snapshot.timerRemainingMs).toBe(TIMER_MS)
  })

  it('emits Released, BallLost, AttemptFailed, Released, HomeReached, AttemptSolved, in order, across a fail-retry-solve run', () => {
    const session = lostSession()
    // Retry: the automatic restart returns to Ready; solve from there.
    for (let i = 0; i < 60; i++) {
      session.tick(TICK_MS)
    }
    expect(session.snapshot.phase).toBe('ready')
    tapSpout(session)
    runFor(session, 600)
    turnRingTo(session, 'inner', DROP_ALIGNMENT)
    turnRingTo(session, 'outer', DROP_ALIGNMENT)
    runFor(session, 3000)
    expect(session.snapshot.ball.region).toBe('inner')
    sweepRing(session, 'inner', -1.508)
    runFor(session, 800)
    turnRingTo(session, 'inner', -Math.PI / 2)
    let solved = false
    let elapsed = 0
    while (elapsed < 4000 && !solved) {
      session.tick(TICK_MS)
      elapsed += TICK_MS
      solved = session.snapshot.ball.state === 'home'
    }
    expect(solved, 'the retry must reach Home').toBe(true)
    // The lifecycle's own events, exactly in this order (the region
    // events sit between them).
    const lifecycle = session
      .takeEvents()
      .map((event) => event.type)
      .filter((type) =>
        ['released', 'trapEntered', 'ballLost', 'attemptFailed', 'homeReached', 'attemptSolved'].includes(type),
      )
    expect(lifecycle).toEqual([
      'released',
      'ballLost',
      'attemptFailed',
      'released',
      'homeReached',
      'attemptSolved',
    ])
  })
})
