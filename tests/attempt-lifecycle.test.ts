import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, type MazeModel } from '../src/content/maze'
import { GameSession } from '../src/session/game-session'
import { runFor, sweepRing, tapSpout, TICK_MS, turnRingTo } from './helpers/drive'

const makeSession = (): GameSession => new GameSession(createHandmadeMaze())

/** The Transfer alignment the spike's solve path uses (entry Pocket polar
 *  minus the Transfer Gate's ring-relative π/3). */
const DROP_ALIGNMENT = -Math.PI / 2 + 0.355 - Math.PI / 3

/**
 * Drive the spike's known solve path on the hand-made Maze: release into
 * the rim Pocket, align the Transfer Gate, sweep the Inner Paddle to the
 * hub Pocket, then drop through the innermost wall's Gate. Returns once
 * the Attempt is solved.
 */
const solvedSession = (): GameSession => {
  const session = makeSession()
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
  expect(solved, 'the Ball must reach Home').toBe(true)
  return session
}

/**
 * A lifecycle variant of the hand-made Maze: the Outer Ring's Trap is
 * widened so it reaches the Ball resting in the rim Pocket (centre radius
 * ≈ 159). It stays clear of the Moat (radius < 156) and of the Inner
 * Ring's reach (radius < 150, the Inner Paddle's tip), so it can only
 * ever swallow a Ball in the Outer Ring's channel — the retry solve
 * below is unaffected.
 */
const trapMaze: MazeModel = {
  ...createHandmadeMaze(),
  outer: {
    ...createHandmadeMaze().outer,
    traps: [{ angle: 2.7, halfAngle: 0.2, innerRadius: 156, outerRadius: 236 }],
  },
}

/** The Ball rests in the rim Pocket at this screen polar angle. */
const POCKET_POLAR = -Math.PI / 2 + 0.355
/** The Trap's ring-relative angle: turn the Outer Ring to bring it under the Pocket. */
const TRAP_ANGLE = 2.7

describe('the Attempt clocks', () => {
  it('stay at zero while the Ball waits in the Spout, whatever the Rings do', () => {
    const session = makeSession()
    turnRingTo(session, 'outer', 0.8)
    turnRingTo(session, 'inner', -1.3)
    runFor(session, 500)
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('ready')
    expect(snapshot.solveTimeMs).toBe(0)
    expect(snapshot.rotation).toBe(0)
  })

  it('start counting at release: Solve Time runs, Rotation stays while no Ring turns', () => {
    const session = makeSession()
    // Turning the Inner Ring before the release leaves the Entry Gate under
    // the Spout, so the tap still releases.
    turnRingTo(session, 'inner', 0.8)
    tapSpout(session)
    expect(session.snapshot.phase).toBe('running')
    // The release itself costs nothing yet: the first tick starts the clock.
    expect(session.snapshot.solveTimeMs).toBe(0)
    runFor(session, 1000)
    const snapshot = session.snapshot
    expect(snapshot.solveTimeMs).toBeGreaterThan(900)
    expect(snapshot.rotation).toBe(0)
  })

  it('leave turning before release uncounted, even a full Entry Gate spacing', () => {
    const session = makeSession()
    // 2π/3: the next Entry Gate (at 5π/6) arrives under the Spout, so the
    // tap still releases — and the Outer Ring's whole turn is uncounted.
    turnRingTo(session, 'outer', (2 * Math.PI) / 3)
    turnRingTo(session, 'inner', 1.3)
    runFor(session, 300)
    tapSpout(session)
    expect(session.snapshot.phase).toBe('running')
    runFor(session, 500)
    expect(session.snapshot.rotation).toBe(0)
  })

  it('sum the absolute angular change of both Rings after release', () => {
    const session = makeSession()
    tapSpout(session)
    runFor(session, 100)
    // Slow sweeps: no flick momentum, every unit counted exactly once.
    sweepRing(session, 'outer', 0.5)
    sweepRing(session, 'outer', -0.7)
    sweepRing(session, 'inner', 0.4)
    runFor(session, 100)
    expect(session.snapshot.rotation).toBeCloseTo(0.5 + 0.7 + 0.4, 1)
  })
})

describe('a Trap fail', () => {
  /** Release, let the Ball settle into the rim Pocket, then turn the Trap
   *  under it: the floor opens beneath a Ball that never moved. */
  const trappedSession = (): GameSession => {
    const session = new GameSession(trapMaze)
    tapSpout(session)
    runFor(session, 800)
    expect(session.snapshot.ball.region).toBe('outer')
    turnRingTo(session, 'outer', POCKET_POLAR - TRAP_ANGLE)
    let trapped = false
    let elapsed = 0
    while (elapsed < 5000 && !trapped) {
      session.tick(TICK_MS)
      elapsed += TICK_MS
      trapped = session.snapshot.ball.state === 'trapped'
    }
    expect(trapped, 'the Trap must swallow the Pocketed Ball').toBe(true)
    return session
  }

  it('ends the Attempt: phase Results, result failed, clocks frozen', () => {
    const session = trappedSession()
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('results')
    expect(snapshot.result).toBe('failed')
    expect(snapshot.solveTimeMs).toBeGreaterThan(0)
    expect(snapshot.rotation).toBeGreaterThan(0)
    const frozen = { solveTimeMs: snapshot.solveTimeMs, rotation: snapshot.rotation }
    runFor(session, 400)
    expect(session.snapshot.solveTimeMs).toBe(frozen.solveTimeMs)
    expect(session.snapshot.rotation).toBe(frozen.rotation)
  })

  it('restarts the same Maze from the Spout after about a second, clocks and Hint counters reset', () => {
    const session = trappedSession()
    // 59 ticks ≈ 983 ms: still in the fail animation window.
    for (let i = 0; i < 59; i++) {
      session.tick(TICK_MS)
    }
    expect(session.snapshot.phase).toBe('results')
    expect(session.snapshot.result).toBe('failed')
    // The 60th tick passes one simulated second: the Maze restarts.
    session.tick(TICK_MS)
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('ready')
    expect(snapshot.result).toBeNull()
    expect(snapshot.ball.state).toBe('held')
    expect(snapshot.ball.region).toBe('spout')
    expect(snapshot.solveTimeMs).toBe(0)
    expect(snapshot.rotation).toBe(0)
    expect(snapshot.hintsRemaining).toBe(3)
    expect(snapshot.rings.outer.angle).toBe(0)
    expect(snapshot.rings.inner.angle).toBe(0)
    expect(snapshot.spoutReady).toBe(true)
  })

  it('produces a byte-identical snapshot to a fresh session, and the same inputs keep it identical', () => {
    const fresh = new GameSession(trapMaze)
    const restarted = trappedSession()
    for (let i = 0; i < 60; i++) {
      restarted.tick(TICK_MS)
    }
    expect(JSON.stringify(restarted.snapshot)).toBe(JSON.stringify(fresh.snapshot))
    // Identical inputs after the restart stay byte-identical: the physics
    // world is as good as new, not merely reset.
    turnRingTo(restarted, 'outer', 2 * Math.PI / 3)
    turnRingTo(fresh, 'outer', 2 * Math.PI / 3)
    runFor(restarted, 600)
    runFor(fresh, 600)
    expect(JSON.stringify(restarted.snapshot)).toBe(JSON.stringify(fresh.snapshot))
  })
})

describe('reaching Home', () => {
  it('solves the Attempt: phase Results, result solved, clocks frozen', () => {
    const session = solvedSession()
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('results')
    expect(snapshot.result).toBe('solved')
    expect(snapshot.ball.state).toBe('home')
    expect(snapshot.solveTimeMs).toBeGreaterThan(0)
    expect(snapshot.rotation).toBeGreaterThan(0)
    const frozen = { solveTimeMs: snapshot.solveTimeMs, rotation: snapshot.rotation }
    runFor(session, 1000)
    expect(session.snapshot.solveTimeMs).toBe(frozen.solveTimeMs)
    expect(session.snapshot.rotation).toBe(frozen.rotation)
    // A solved Attempt never auto-restarts: the results summary waits.
    expect(session.snapshot.phase).toBe('results')
    expect(session.snapshot.result).toBe('solved')
  })
})

describe('abandoning and replaying', () => {
  it('the back button abandons a running Attempt and returns to the same Maze in Ready', () => {
    const fresh = new GameSession(createHandmadeMaze())
    const session = makeSession()
    tapSpout(session)
    runFor(session, 500)
    turnRingTo(session, 'outer', 0.4)
    expect(session.snapshot.phase).toBe('running')
    session.abandon()
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('ready')
    expect(snapshot.ball.state).toBe('held')
    expect(snapshot.ball.region).toBe('spout')
    expect(snapshot.solveTimeMs).toBe(0)
    expect(snapshot.rotation).toBe(0)
    expect(snapshot.hintsRemaining).toBe(3)
    // Nothing is saved and nothing carries over: the snapshot is the
    // fresh session's, byte for byte.
    expect(JSON.stringify(snapshot)).toBe(JSON.stringify(fresh.snapshot))
  })

  it('abandon works from Results too: a solved Attempt leaves nothing behind', () => {
    const fresh = new GameSession(createHandmadeMaze())
    const session = solvedSession()
    expect(session.snapshot.phase).toBe('results')
    session.abandon()
    expect(JSON.stringify(session.snapshot)).toBe(JSON.stringify(fresh.snapshot))
  })

  it('Replay restarts a solved Attempt on the same Maze from the Spout', () => {
    const fresh = new GameSession(createHandmadeMaze())
    const session = solvedSession()
    session.restart()
    expect(session.snapshot.phase).toBe('ready')
    expect(session.snapshot.result).toBeNull()
    expect(JSON.stringify(session.snapshot)).toBe(JSON.stringify(fresh.snapshot))
  })
})

describe('a fail-retry-solve run', () => {
  it('emits Released, TrapEntered, AttemptFailed, Released, HomeReached, AttemptSolved, in order', () => {
    const session = new GameSession(trapMaze)
    // Fail: release, settle in the rim Pocket, turn the Trap under the Ball.
    tapSpout(session)
    runFor(session, 800)
    turnRingTo(session, 'outer', POCKET_POLAR - TRAP_ANGLE)
    let trapped = false
    let elapsed = 0
    while (elapsed < 5000 && !trapped) {
      session.tick(TICK_MS)
      elapsed += TICK_MS
      trapped = session.snapshot.ball.state === 'trapped'
    }
    expect(trapped).toBe(true)
    // Retry: the automatic restart returns to Ready; solve from there.
    for (let i = 0; i < 60; i++) {
      session.tick(TICK_MS)
    }
    expect(session.snapshot.phase).toBe('ready')
    expect(session.snapshot.result).toBeNull()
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
    expect(solved).toBe(true)
    // The whole Attempt's stream, in order: other events (Wobbled never,
    // GatePassed and TransferPassed on the solve) sit between these, but
    // the lifecycle's own events must appear exactly in this order.
    const lifecycleEvents = session
      .takeEvents()
      .map((event) => event.type)
      .filter((type) =>
        ['released', 'trapEntered', 'attemptFailed', 'homeReached', 'attemptSolved'].includes(type),
      )
    expect(lifecycleEvents).toEqual([
      'released',
      'trapEntered',
      'attemptFailed',
      'released',
      'homeReached',
      'attemptSolved',
    ])
  })
})
