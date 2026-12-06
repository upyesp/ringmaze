import { describe, expect, it } from 'vitest'
import { createHandmadeMaze } from '../src/content/maze'
import { GameSession } from '../src/session/game-session'
import { runFor, tapSpout, TICK_MS, turnRingTo } from './helpers/drive'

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
