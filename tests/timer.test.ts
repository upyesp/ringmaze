import { describe, expect, it } from 'vitest'
import { createHandmadeMaze } from '../src/content/maze'
import { GameSession } from '../src/session/game-session'
import { runFor, sweepRing, tapSpout, TICK_MS, turnRingTo } from './helpers/drive'

/**
 * The Timer (ticket #12): a countdown over an Attempt for Mazes whose
 * Maze data hasTimer. The duration is content data — the curated entry's
 * timerMs, derived once by `timerFor` from the same pars the Session
 * scores against — injected here, never recomputed by the Session.
 */

const TIMER_MS = 4000

const timedSession = (timerMs: number | null): GameSession =>
  new GameSession(createHandmadeMaze(), { timerMs })

describe('the Timer countdown', () => {
  it('carries the full Timer from the start, and time before release is uncounted', () => {
    const session = timedSession(TIMER_MS)
    expect(session.snapshot.phase).toBe('ready')
    expect(session.snapshot.timerRemainingMs).toBe(TIMER_MS)
    // Turning the Rings, however long, spends nothing: the Timer starts
    // at release (spec: "the Timer to start at release").
    turnRingTo(session, 'outer', 0.8)
    runFor(session, 5000)
    expect(session.snapshot.timerRemainingMs).toBe(TIMER_MS)
  })

  it('starts counting down at the release: the release itself costs nothing, then every tick counts', () => {
    const session = timedSession(TIMER_MS)
    tapSpout(session)
    expect(session.snapshot.phase).toBe('running')
    // The release itself costs nothing yet — the first tick starts the
    // countdown, exactly like the Solve Time clock it shares ticks with.
    expect(session.snapshot.timerRemainingMs).toBe(TIMER_MS)
    session.tick(TICK_MS)
    expect(session.snapshot.timerRemainingMs).toBeLessThan(TIMER_MS)
    runFor(session, 1000)
    expect(session.snapshot.timerRemainingMs).toBeLessThan(TIMER_MS - 900)
  })

  it('is null for a Maze without a Timer, which therefore never expires', () => {
    const session = timedSession(null)
    expect(session.snapshot.timerRemainingMs).toBeNull()
    tapSpout(session)
    // Ten seconds in the Outer Ring — far past any Timer — changes
    // nothing: no countdown, no failure (the Ball rests in the Pocket).
    runFor(session, 10_000)
    expect(session.snapshot.phase).toBe('running')
    expect(session.snapshot.result).toBeNull()
    expect(session.snapshot.timerRemainingMs).toBeNull()
  })
})

/** The Transfer alignment the spike's solve path uses (entry Pocket polar
 * minus the Transfer Gate's ring-relative π/3). */
const DROP_ALIGNMENT = -Math.PI / 2 + 0.355 - Math.PI / 3

/**
 * Drive the spike's known solve path on a timed session (the lifecycle
 * tests' driver, with a Timer injected): release into the rim Pocket,
 * align the Transfer Gate, sweep the Inner Paddle to the hub Pocket,
 * then drop through the innermost wall's Gate. Returns once the Attempt
 * has ended — the path is deterministic, so with a Timer long enough the
 * end is a solve at the same Solve Time on every call.
 */
const driveSolvePath = (session: GameSession): void => {
  tapSpout(session)
  runFor(session, 600)
  turnRingTo(session, 'inner', DROP_ALIGNMENT)
  turnRingTo(session, 'outer', DROP_ALIGNMENT)
  runFor(session, 3000)
  expect(session.snapshot.ball.region).toBe('inner')
  sweepRing(session, 'inner', -1.508)
  runFor(session, 800)
  turnRingTo(session, 'inner', -Math.PI / 2)
  let ended = false
  let elapsedMs = 0
  while (!ended && elapsedMs < 12_000) {
    session.tick(TICK_MS)
    elapsedMs += TICK_MS
    ended = session.snapshot.phase === 'results'
  }
  expect(ended, 'the Attempt must end').toBe(true)
}

describe('an expired Timer', () => {
  it('fails the Attempt on the very tick that spends the last millisecond, like a Trap', () => {
    // 1000 ms is exactly 60 ticks: the boundary is the 60th tick.
    const session = timedSession(1000)
    tapSpout(session)
    expect(session.snapshot.phase).toBe('running')
    // 59 ticks ≈ 983 ms: still counting, still running, nothing failed.
    for (let i = 0; i < 59; i++) {
      session.tick(TICK_MS)
    }
    expect(session.snapshot.phase).toBe('running')
    expect(session.snapshot.result).toBeNull()
    expect(session.snapshot.timerRemainingMs).toBeGreaterThan(0)
    // The 60th tick spends the last millisecond: the Attempt fails.
    session.tick(TICK_MS)
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('results')
    expect(snapshot.result).toBe('failed')
    expect(snapshot.timerRemainingMs).toBe(0)
    // The same fail path as a Trap: the expiry event, then the failure.
    const events = session.takeEvents().map((event) => event.type)
    expect(events.slice(-2)).toEqual(['timerExpired', 'attemptFailed'])
    // The fail state freezes the countdown, like the clocks it shares.
    runFor(session, 400)
    expect(session.snapshot.timerRemainingMs).toBe(0)
    expect(session.snapshot.phase).toBe('results')
  })

  it('restarts the Maze from the Spout about a second later, Timer reset', () => {
    const session = timedSession(1000)
    tapSpout(session)
    for (let i = 0; i < 60; i++) {
      session.tick(TICK_MS)
    }
    expect(session.snapshot.result).toBe('failed')
    // 59 ticks ≈ 983 ms: still in the fail animation window.
    for (let i = 0; i < 59; i++) {
      session.tick(TICK_MS)
    }
    expect(session.snapshot.phase).toBe('results')
    // The 60th tick passes one simulated second: the Maze restarts.
    session.tick(TICK_MS)
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('ready')
    expect(snapshot.result).toBeNull()
    expect(snapshot.timerRemainingMs).toBe(1000)
    expect(snapshot.solveTimeMs).toBe(0)
    expect(snapshot.rotation).toBe(0)
    expect(snapshot.ball.state).toBe('held')
    // The restarted Attempt is a fresh timed one, byte for byte.
    const fresh = timedSession(1000)
    expect(JSON.stringify(snapshot)).toBe(JSON.stringify(fresh.snapshot))
    // And its countdown too only starts at the release.
    runFor(session, 300)
    expect(session.snapshot.timerRemainingMs).toBe(1000)
  })
})

describe('solving against the clock', () => {
  /** The deterministic Solve Time the solve path ends at, measured with
   *  a Timer far too long to matter. */
  const solveMs = (): number => {
    const measure = timedSession(3_600_000)
    driveSolvePath(measure)
    expect(measure.snapshot.result).toBe('solved')
    return measure.snapshot.solveTimeMs
  }

  it('wins on the boundary: a Timer that runs out on the very tick the Ball reaches Home still loses to the solve', () => {
    const ms = solveMs()
    // The clock runs out exactly on the tick the Ball reaches Home: the
    // Ball is already Home when the expiry check runs, so the solve
    // stands (ADR 0007: the Ball's own substep wins the tie).
    const session = timedSession(ms)
    driveSolvePath(session)
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('results')
    expect(snapshot.result).toBe('solved')
    expect(snapshot.ball.state).toBe('home')
    expect(snapshot.timerRemainingMs).toBeCloseTo(0, 6)
    const events = session.takeEvents().map((event) => event.type)
    expect(events).toContain('homeReached')
    expect(events).not.toContain('timerExpired')
  })

  it('loses one tick earlier: a Timer one tick short expires before the Ball arrives', () => {
    const ms = solveMs()
    const session = timedSession(ms - TICK_MS)
    driveSolvePath(session)
    const snapshot = session.snapshot
    expect(snapshot.phase).toBe('results')
    expect(snapshot.result).toBe('failed')
    expect(snapshot.timerRemainingMs).toBe(0)
    const events = session.takeEvents().map((event) => event.type)
    expect(events).toContain('timerExpired')
    expect(events).toContain('attemptFailed')
    expect(events).not.toContain('homeReached')
  })
})
