import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, deepFreeze, type MazeModel } from '../src/content/maze'
import { GameSession } from '../src/session/game-session'
import { runFor, sweepRing, tapSpout, TICK_MS, turnRingTo } from './helpers/drive'

/**
 * A Lost Ball (GLOSSARY: Lost; ADR 0021): a Ball is out of the Maze for
 * good when it has fallen out of it — its centre below the Maze's lowest
 * part, the bottom of the Rim, where no Wall, Gate, Paddle or Pocket can
 * reach it. Resting anywhere on the board is in play: in a Channel's
 * bottom (where gravity takes every loose Ball), in the Moat's bottom
 * waiting for a return Gate, or against the rim Pocket's lip above the
 * centre. Either way the Session fails the Attempt through the path every
 * fail shares.
 *
 * Three Mazes carry these tests:
 *
 * - **the escape Maze**, below: every wall the Ball meets on its way down
 *   is open exactly where it arrives, so the released Ball transits —
 *   never resting — through the moat wall, out of the moat's return Gate,
 *   and out through a rim Gate at the Maze's lowest point.
 * - **the hand-made Maze**: its entry drop comes to rest against the rim
 *   Pocket's far lip, above the centre and in play; turning a moat-wall
 *   Gate under it with no Transfer Gate aligned drops it into the Moat,
 *   where it runs to the bowl's bottom and waits — the return Gate hands
 *   it back to the Outer Ring, where it settles at *that* Ring's bottom.
 *   Both resting places used to be ruled Lost (ADR 0017); neither is.
 * - **the escape-bottom Maze**: the hand-made Maze with one more rim Gate,
 *   which the return Gate's alignment brings to the bottom at the same
 *   time — the Ball drops out of the Moat, across the Outer Ring and out
 *   through the rim in one transit. It is the fail-retry-solve run's
 *   first Attempt.
 */

/** The Outer Ring channel's lowest point, where a released Ball comes to rest. */
const BOTTOM = Math.PI / 2

/** The Transfer alignment the spike's solve path uses (entry Pocket polar
 *  minus the Transfer Gate's ring-relative π/3). */
const DROP_ALIGNMENT = -Math.PI / 2 + 0.355 - Math.PI / 3

/** The handmade Maze without its Trap: nothing but the Lost rule can end
 * these Attempts, so a fail here is the rule's own. */
const calmMaze = (): MazeModel => {
  const handmade = createHandmadeMaze()
  return deepFreeze({ ...handmade, outer: { ...handmade.outer, traps: [] } })
}

/**
 * The escape Maze: the spike's fixed frame, with a Gate wherever the
 * Ball needs an opening and wall everywhere it needs a floor. The moat
 * wall opens at −1.364 (where the entry drop slides down its face) and
 * at the bottom (the return path); the rim opens at 12 o'clock (the
 * Entry Gate) and at the bottom (the escape). Everything is aligned at
 * the Rings' initial angles, so a single tap plays the whole transit.
 */
const createEscapeMaze = (): MazeModel => {
  const handmade = calmMaze()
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
    },
  })
}

/**
 * The escape-bottom Maze: the hand-made Maze plus a rim Gate at the Outer
 * Ring's ring-relative 0 — the same Gate the return path turns to the
 * Moat's bottom, so the Ball that comes back through it drops across the
 * Outer Ring and straight out through the rim.
 */
const createEscapeBottomMaze = (): MazeModel => {
  const handmade = calmMaze()
  return deepFreeze({
    ...handmade,
    outer: {
      ...handmade.outer,
      outerWall: {
        radius: handmade.outer.outerWall.radius,
        gates: [...handmade.outer.outerWall.gates, { angle: 0, halfAngle: 0.26 }],
      },
    },
  })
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

/** The Maze's lowest part: the bottom of the Rim, in stage units. */
const mazeFloor = (session: GameSession): number => {
  const { maze } = session.snapshot
  return maze.centre.y + maze.outer.outerWall.radius
}

/** Wait (up to `limitMs`) for the Ball to be at rest in `region`, below the centre. */
const settleIn = (session: GameSession, region: 'moat' | 'outer', limitMs: number): void => {
  let settled = false
  let elapsed = 0
  while (elapsed < limitMs && !settled) {
    session.tick(TICK_MS)
    elapsed += TICK_MS
    const { ball, maze } = session.snapshot
    settled = ball.region === region && ball.y > maze.centre.y && Math.hypot(ball.vx, ball.vy) < 5
  }
  expect(settled, `the Ball must settle at rest in the ${region}, below the centre`).toBe(true)
}

describe('a Lost Ball', () => {
  it('is Lost when it falls below the lowest part of the Maze, and that fails the Attempt', () => {
    const session = escapedSession()
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('results')
    expect(snapshot.result).toBe('failed')
    expect(snapshot.ball.state).toBe('lost')
    // Out of the Maze: the rule is the floor alone — the Ball's centre
    // below the Rim's bottom. It leaves through a rim Gate at the bottom
    // and crosses the line there, half a Ball's width under the board.
    const rim = snapshot.maze.outer.outerWall.radius
    expect(snapshot.ball.y).toBeGreaterThan(snapshot.maze.centre.y + rim)
    expect(distanceFromCentre(session)).toBeGreaterThan(rim)
    // The fail path every fail shares: the cause's own event, then the failure.
    const events = session.takeEvents().map((event) => event.type)
    expect(events.slice(-2)).toEqual(['ballLost', 'attemptFailed'])
  })

  it('stays in play where it settles: the Moat\u2019s bottom, then the Outer Ring\u2019s bottom', () => {
    const session = new GameSession(calmMaze())
    tapSpout(session)
    // The entry drop comes to rest against the rim Pocket's far lip, above
    // the centre — in play, the state the drop turn collects.
    runFor(session, 800)
    expect(session.snapshot.ball.y).toBeLessThan(session.snapshot.maze.centre.y)
    // Turn a moat-wall Gate under the resting Ball: it falls into the Moat
    // and runs to the bowl's bottom, below the centre.
    turnRingTo(session, 'outer', DROP_ALIGNMENT)
    settleIn(session, 'moat', 8000)
    // A quarter of a second at rest used to end the Attempt here (ADR
    // 0017). The Moat's bottom is on the board: the Ball waits, and a
    // Gate turned under it hands it back — nothing about resting ends it.
    runFor(session, 2000)
    const waiting = session.snapshot
    expect(waiting.phase).toBe('running')
    expect(waiting.result).toBeNull()
    expect(waiting.ball.state).toBe('free')
    expect(waiting.ball.y).toBeGreaterThan(waiting.maze.centre.y)
    expect(waiting.ball.y).toBeLessThan(mazeFloor(session))
    // The return Gate (ring-relative 0) comes to the Moat's bottom: the
    // Ball falls back into the Outer Ring and runs to *that* Ring's
    // bottom, against the Rim.
    turnRingTo(session, 'outer', BOTTOM)
    settleIn(session, 'outer', 8000)
    runFor(session, 2000)
    const resting = session.snapshot
    expect(resting.phase).toBe('running')
    expect(resting.result).toBeNull()
    expect(resting.ball.state).toBe('free')
    expect(resting.ball.y).toBeGreaterThan(resting.maze.centre.y)
    // Inside the rim, on the board's floor: half a Ball's width of margin.
    expect(resting.ball.y).toBeLessThan(mazeFloor(session))
    expect(distanceFromCentre(session)).toBeLessThan(resting.maze.outer.outerWall.radius)
    expect(session.takeEvents().map((event) => event.type)).toContain('returnedToOuterRing')
  })

  it('is still in play while it rests against the rim Pocket\u2019s lip, above the centre — the state the drop turn collects', () => {
    const session = new GameSession(calmMaze())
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
    const session = new GameSession(calmMaze())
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
    // Into the Moat, then the return Gate: this Maze's rim Gate comes to
    // the bottom with it, so the Ball carries straight out through the rim
    // and drops below the board.
    const session = new GameSession(createEscapeBottomMaze())
    tapSpout(session)
    runFor(session, 800)
    turnRingTo(session, 'outer', DROP_ALIGNMENT)
    runFor(session, 2500)
    turnRingTo(session, 'outer', BOTTOM)
    let lost = false
    let elapsed = 0
    while (elapsed < 4000 && !lost) {
      session.tick(TICK_MS)
      elapsed += TICK_MS
      lost = session.snapshot.ball.state === 'lost'
    }
    expect(lost, 'the Ball must drop out through the rim Gate and be Lost').toBe(true)
    expect(session.snapshot.ball.y).toBeGreaterThan(mazeFloor(session))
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
    elapsed = 0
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
