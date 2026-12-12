import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, deepFreeze, type MazeModel } from '../src/content/maze'
import { GameSession } from '../src/session/game-session'
import { runFor, sweepRing, tapSpout, TICK_MS, turnRingTo } from './helpers/drive'

/**
 * A Lost Ball (GLOSSARY: Lost; ADR 0014, ADR 0017): a Ball is out of the
 * Maze for good when its centre passes out through the rim below the
 * Maze's centre, or when it settles below the centre inside the rim —
 * beached on the moat bowl's bottom or on the Rim's floor, where gravity
 * holds it away from anything that could bring it back into a route (the
 * Chasm fail's path: ADR 0017). Either way the Session fails the Attempt
 * through the path every fail shares.
 *
 * Two Mazes carry these tests:
 *
 * - **the escape Maze**, below: every wall the Ball meets on its way down
 *   is open exactly where it arrives, so the released Ball transits —
 *   never resting — through the moat wall, out of the moat's return Gate,
 *   and out through a rim Gate at the Maze's lowest point. It is the
 *   beyond-the-rim rule's fixture.
 * - **the hand-made Maze**: its entry drop comes to rest against the rim
 *   Pocket's far lip, above the centre and in play; turning a moat-wall
 *   Gate under it with no Transfer Gate aligned drops it into the Moat,
 *   where it slides to the bowl's bottom and settles — the
 *   settled-below-the-centre rule's fixture, and the fail-retry-solve
 *   run's first Attempt.
 */

/** The Outer Ring channel's lowest point, where a released Ball comes to rest. */
const BOTTOM = Math.PI / 2

/** The Transfer alignment the spike's solve path uses (entry Pocket polar
 *  minus the Transfer Gate's ring-relative π/3). */
const DROP_ALIGNMENT = -Math.PI / 2 + 0.355 - Math.PI / 3

/**
 * The escape Maze: the spike's fixed frame, with a Gate wherever the
 * Ball needs an opening and wall everywhere it needs a floor. The moat
 * wall opens at −1.364 (where the entry drop slides down its face) and
 * at the bottom (the return path); the rim opens at 12 o'clock (the
 * Entry Gate) and at the bottom (the escape). Everything is aligned at
 * the Rings' initial angles, so a single tap plays the whole transit.
 */
const createEscapeMaze = (): MazeModel => {
  const handmade = createHandmadeMaze()
  const gate = (angle: number, halfAngle: number) => ({ angle, halfAngle })
  return deepFreeze({
    ...handmade,
    inner: {
      ...handmade.inner,
      outerWall: { radius: handmade.inner.outerWall.radius, gates: [gate(BOTTOM, 0.22)] },
      innerWall: { radius: handmade.inner.innerWall.radius, gates: [gate(0, 0.3)] },
    },
    outer: {
      ...handmade.outer,
      innerWall: { radius: handmade.outer.innerWall.radius, gates: [gate(-1.364, 0.24), gate(BOTTOM, 0.24)] },
      outerWall: {
        radius: handmade.outer.outerWall.radius,
        gates: [gate(-Math.PI / 2, 0.26), gate(BOTTOM, 0.26)],
      },
      paddles: handmade.outer.paddles,
      traps: [],
    },
  })
}

/** The hand-made Maze driven into the Moat with no Transfer Gate aligned:
 * the Ball orbits the moat valley and settles below the centre. */
const beachedSession = (timerMs: number | null = null): GameSession => {
  const session = new GameSession(createHandmadeMaze(), { timerMs })
  tapSpout(session)
  // The entry drop comes to rest against the rim Pocket's far lip.
  runFor(session, 800)
  // Turn a moat-wall Gate under the resting Ball: it falls into the Moat,
  // and with no Transfer Gate aligned it orbits the moat valley and
  // settles below the Maze's centre.
  turnRingTo(session, 'outer', DROP_ALIGNMENT)
  let settled = false
  let elapsed = 0
  while (elapsed < 8000 && !settled) {
    session.tick(TICK_MS)
    elapsed += TICK_MS
    const { ball, maze } = session.snapshot
    settled =
      ball.region === 'moat' &&
      ball.y > maze.centre.y &&
      Math.hypot(ball.vx, ball.vy) < 5
  }
  expect(settled, 'the Ball must settle on the moat valley\u2019s bottom, below the centre').toBe(true)
  // The rest rule's own debounce: a quarter of a second at rest, then the
  // shared fail path rules the Attempt lost.
  let failed = false
  elapsed = 0
  while (elapsed < 2000 && !failed) {
    session.tick(TICK_MS)
    elapsed += TICK_MS
    failed = session.snapshot.phase === 'results'
  }
  expect(failed, 'the settled Ball must fail the Attempt').toBe(true)
  return session
}

/** The escape Maze, played from the tap until the Ball is Lost. */
const escapedSession = (timerMs: number | null = null): GameSession => {
  const session = new GameSession(createEscapeMaze(), { timerMs })
  tapSpout(session)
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

/** The Ball's distance from the Maze centre, in stage units. */
const distanceFromCentre = (session: GameSession): number => {
  const { ball, maze } = session.snapshot
  return Math.hypot(ball.x - maze.centre.x, ball.y - maze.centre.y)
}

describe('a Lost Ball', () => {
  it('is Lost the moment its centre passes the rim below the Maze\'s centre, and that fails the Attempt', () => {
    const session = escapedSession()
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('results')
    expect(snapshot.result).toBe('failed')
    expect(snapshot.ball.state).toBe('lost')
    // Out of the Maze: past the rim, in its lower half — and only just:
    // the rule fires on the substep the centre crosses the rim, not once
    // the Ball has settled beyond it (it comes to rest 13 units out).
    // The window is six units wide because which substep trips the rule
    // is computed physics: the ubuntu runner crosses at rim + 0.86 where
    // macOS crosses just inside (issue #33), and the claim under test is
    // "on the way out", not the half-unit precision of the crossing.
    const rim = snapshot.maze.outer.outerWall.radius
    expect(distanceFromCentre(session)).toBeGreaterThan(rim)
    expect(distanceFromCentre(session)).toBeLessThan(rim + 6)
    expect(snapshot.ball.y).toBeGreaterThan(snapshot.maze.centre.y)
    // The fail path every fail shares: the cause's own event, then the failure.
    const events = session.takeEvents().map((event) => event.type)
    expect(events.slice(-2)).toEqual(['ballLost', 'attemptFailed'])
  })

  it('is Lost when it settles below the Maze\'s centre inside the rim — the moat bowl\'s bottom is out of play (ADR 0017)', () => {
    const session = beachedSession()
    // A quarter of a second of rest, and the same shared fail path rules
    // the Attempt failed — while the Ball is still inside the rim, below
    // the centre: settled where nothing can bring it back into a route.
    let failed = false
    let elapsed = 0
    while (elapsed < 2000 && !failed) {
      session.tick(TICK_MS)
      elapsed += TICK_MS
      failed = session.snapshot.phase === 'results'
    }
    expect(failed, 'the settled Ball must fail the Attempt').toBe(true)
    const snapshot = session.snapshot
    expect(snapshot.result).toBe('failed')
    expect(snapshot.ball.state).toBe('lost')
    expect(distanceFromCentre(session)).toBeLessThan(snapshot.maze.outer.outerWall.radius)
    expect(snapshot.ball.y).toBeGreaterThan(snapshot.maze.centre.y)
    const events = session.takeEvents().map((event) => event.type)
    expect(events.slice(-2)).toEqual(['ballLost', 'attemptFailed'])
  })

  it('is still in play while it rests against the rim Pocket\u2019s lip, above the centre — the state the drop turn collects', () => {
    const session = new GameSession(createHandmadeMaze())
    tapSpout(session)
    runFor(session, 3000)
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('running')
    expect(snapshot.result).toBeNull()
    expect(snapshot.ball.state).toBe('free')
    expect(snapshot.ball.region).toBe('outer')
    expect(snapshot.ball.y).toBeLessThan(snapshot.maze.centre.y)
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
    const session = escapedSession()
    const snapshot = session.snapshot
    expect(snapshot.solveTimeMs).toBeGreaterThan(0)
    expect(snapshot.rotation).toBe(0)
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
    expect(JSON.stringify(restarted)).toBe(JSON.stringify(new GameSession(createEscapeMaze()).snapshot))
  })

  it('fails a timed Maze the same way: the countdown freezes at the fail and is back to full on the restart', () => {
    const TIMER_MS = 30_000
    const session = escapedSession(TIMER_MS)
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
    const session = beachedSession()
    expect(session.snapshot.phase).toBe('results')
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
