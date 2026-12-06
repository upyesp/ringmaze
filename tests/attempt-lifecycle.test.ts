import { describe, expect, it } from 'vitest'
import { createHandmadeMaze } from '../src/content/maze'
import { GameSession } from '../src/session/game-session'
import { runFor, sweepRing, tapSpout, turnRingTo } from './helpers/drive'

const makeSession = (): GameSession => new GameSession(createHandmadeMaze())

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
