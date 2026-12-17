import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, type MazeModel } from '../src/content/maze'
import type { Pars } from '../src/content/pars'
import { GameSession } from '../src/session/game-session'
import { InMemoryProgressAdapter, PROGRESS_STORAGE_KEY, ProgressStore } from '../src/session/progress'
import { runFor, sweepRing, tapSpout, TICK_MS, turnRingTo } from './helpers/drive'

/** Generous pars: whatever the Attempt does, both are met. */
const GENEROUS: Pars = { rotationPar: 100, solveTimeParMs: 1_000_000 }
/** A Rotation par no real Attempt meets (any post-release turn misses it). */
const NO_ROTATION: Pars = { rotationPar: 0.0001, solveTimeParMs: 1_000_000 }
/** A Solve Time par the first tick already exceeds. */
const NO_TIME: Pars = { rotationPar: 100, solveTimeParMs: 1 }
/** Neither Par is ever met. */
const NEITHER: Pars = { rotationPar: 0.0001, solveTimeParMs: 1 }

const makeSession = (pars?: Pars, progress?: ProgressStore): GameSession =>
  new GameSession(createHandmadeMaze(), { pars, progress, mazeKey: progress ? 'warm-up:dev' : undefined })

/**
 * Drive the spike's known solve path (the lifecycle tests' driver) and
 * return at the instant the Ball reaches Home: the first snapshot in
 * which the Attempt has ended as a solve — exactly "if it ended at that
 * moment".
 */
const solvedSession = (pars?: Pars, progress?: ProgressStore): GameSession => {
  const session = makeSession(pars, progress)
  tapSpout(session)
  runFor(session, 600)
  turnRingTo(session, 'inner', -Math.PI / 2 + 0.355 - Math.PI / 3)
  turnRingTo(session, 'outer', -Math.PI / 2 + 0.355 - Math.PI / 3)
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

describe('the live star-pace', () => {
  it('is three while the Ball waits in the Spout: nothing spent, both Pars unmet', () => {
    const session = makeSession(GENEROUS)
    expect(session.snapshot.phase).toBe('ready')
    expect(session.snapshot.starPace).toBe(3)
    expect(session.snapshot.stars).toBeNull()
  })

  it('is what the Attempt would earn if it ended now: it falls as a Par is exceeded', () => {
    const session = makeSession(NO_TIME)
    tapSpout(session)
    expect(session.snapshot.phase).toBe('running')
    // The first tick starts the clock, which is already past the 1 ms par.
    session.tick(TICK_MS)
    // The Rotation par is generous and nothing has turned: exactly two.
    expect(session.snapshot.starPace).toBe(2)
    runFor(session, 1000)
    expect(session.snapshot.starPace).toBe(2)
  })

  it('never falls below one while running', () => {
    const session = makeSession(NEITHER)
    tapSpout(session)
    // Both pars missed: the clock has run past its par and the Ring has
    // turned past its par.
    runFor(session, 100)
    sweepRing(session, 'outer', 0.05)
    expect(session.snapshot.starPace).toBe(1)
  })

  it('is null for an unscored Maze (no pars injected)', () => {
    const session = makeSession()
    tapSpout(session)
    runFor(session, 200)
    expect(session.snapshot.pars).toBeNull()
    expect(session.snapshot.starPace).toBeNull()
    expect(session.snapshot.stars).toBeNull()
  })
})

describe('the Stars of a solved Attempt', () => {
  it('award three when both Pars are met, and the pace at that instant equals them', () => {
    const session = solvedSession(GENEROUS)
    const snapshot = session.snapshot
    expect(snapshot.result).toBe('solved')
    expect(snapshot.stars).toBe(3)
    expect(snapshot.starPace).toBe(snapshot.stars)
  })

  it('award two when only the Rotation Par is met', () => {
    const session = solvedSession(NO_ROTATION)
    const snapshot = session.snapshot
    expect(snapshot.stars).toBe(2)
    expect(snapshot.starPace).toBe(2)
  })

  it('award two when only the Solve Time Par is met', () => {
    const session = solvedSession(NO_TIME)
    expect(session.snapshot.stars).toBe(2)
  })

  it('award one when neither Par is met', () => {
    const session = solvedSession(NEITHER)
    const snapshot = session.snapshot
    expect(snapshot.stars).toBe(1)
    expect(snapshot.starPace).toBe(1)
  })

  it('carry the pars in the snapshot, margined, from the injected content data', () => {
    const session = makeSession(GENEROUS)
    expect(session.snapshot.pars).toEqual(GENEROUS)
  })

  it('earn nothing for a failed Attempt: no Stars, no pace', () => {
    // The lifecycle tests' widened-Trap Maze: the Pocketed Ball can be
    // swallowed by turning the Trap under it.
    const maze: MazeModel = {
      ...createHandmadeMaze(),
      outer: {
        ...createHandmadeMaze().outer,
        traps: [{ angle: 2.7, halfAngle: 0.2, innerRadius: 156, outerRadius: 236 }],
      },
    }
    const session = new GameSession(maze, { pars: GENEROUS })
    tapSpout(session)
    runFor(session, 800)
    turnRingTo(session, 'outer', -Math.PI / 2 + 0.355 - 2.7)
    let trapped = false
    let elapsed = 0
    while (elapsed < 5000 && !trapped) {
      session.tick(TICK_MS)
      elapsed += TICK_MS
      trapped = session.snapshot.ball.state === 'trapped'
    }
    expect(trapped).toBe(true)
    expect(session.snapshot.result).toBe('failed')
    expect(session.snapshot.stars).toBeNull()
    expect(session.snapshot.starPace).toBeNull()
  })
})

describe('the Hint cost in scoring', () => {
  it('drops the live star-pace by one per Hint used', () => {
    const session = makeSession(GENEROUS)
    tapSpout(session)
    session.useHint()
    expect(session.snapshot.hintsRemaining).toBe(2)
    expect(session.snapshot.starPace).toBe(2)
    session.useHint()
    expect(session.snapshot.hintsRemaining).toBe(1)
    expect(session.snapshot.starPace).toBe(1)
  })

  it('costs a Star from the final award, to a minimum of one', () => {
    const session = solvedSession(GENEROUS)
    expect(session.snapshot.stars).toBe(3)
    // A fresh Attempt, hinted twice on the way: three Stars less two.
    const hinted = makeSession(GENEROUS)
    tapSpout(hinted)
    hinted.useHint()
    hinted.useHint()
    // Spend the rest of the budget the same way the solve does.
    runFor(hinted, 600)
    turnRingTo(hinted, 'inner', -Math.PI / 2 + 0.355 - Math.PI / 3)
    turnRingTo(hinted, 'outer', -Math.PI / 2 + 0.355 - Math.PI / 3)
    runFor(hinted, 3000)
    sweepRing(hinted, 'inner', -1.508)
    runFor(hinted, 800)
    turnRingTo(hinted, 'inner', -Math.PI / 2)
    let solved = false
    let elapsed = 0
    while (elapsed < 4000 && !solved) {
      hinted.tick(TICK_MS)
      elapsed += TICK_MS
      solved = hinted.snapshot.ball.state === 'home'
    }
    expect(solved).toBe(true)
    expect(hinted.snapshot.stars).toBe(1)
  })

  it('floors at one Star whatever the Hint count', () => {
    const session = makeSession(GENEROUS)
    tapSpout(session)
    session.useHint()
    session.useHint()
    session.useHint()
    expect(session.snapshot.hintsRemaining).toBe(0)
    expect(session.snapshot.starPace).toBe(1)
    // A fourth request with none left changes nothing.
    session.useHint()
    expect(session.snapshot.hintsRemaining).toBe(0)
    expect(session.snapshot.starPace).toBe(1)
  })

  it('is usable before the release (the pre-release Entry Gate step is a Hint)', () => {
    const session = makeSession(GENEROUS)
    expect(session.snapshot.phase).toBe('ready')
    session.useHint()
    expect(session.snapshot.hintsRemaining).toBe(2)
    expect(session.snapshot.starPace).toBe(2)
  })

  it('does nothing once the Attempt has ended', () => {
    const session = solvedSession(GENEROUS)
    session.useHint()
    expect(session.snapshot.hintsRemaining).toBe(3)
    expect(session.snapshot.stars).toBe(3)
  })

  it('resets the Hints (and with them the pace) on restart', () => {
    const session = makeSession(GENEROUS)
    tapSpout(session)
    session.useHint()
    expect(session.snapshot.starPace).toBe(2)
    session.restart()
    expect(session.snapshot.hintsRemaining).toBe(3)
    expect(session.snapshot.starPace).toBe(3)
  })
})

describe('best Stars and best Solve Time', () => {
  it('are null until a solve is recorded', () => {
    const store = new ProgressStore(new InMemoryProgressAdapter())
    const session = makeSession(GENEROUS, store)
    expect(session.snapshot.bestStars).toBeNull()
    expect(session.snapshot.bestSolveTimeMs).toBeNull()
  })

  it('are recorded through the adapter on solving, and shown in the snapshot', () => {
    const adapter = new InMemoryProgressAdapter()
    const store = new ProgressStore(adapter)
    const session = solvedSession(GENEROUS, store)
    const snapshot = session.snapshot
    expect(snapshot.bestStars).toBe(3)
    expect(snapshot.bestSolveTimeMs).toBe(snapshot.solveTimeMs)
    // Persisted, under the Maze's key.
    const payload = JSON.parse(adapter.read(PROGRESS_STORAGE_KEY) ?? '{}') as {
      bestStars?: Record<string, number>
      bestSolveTimeMs?: Record<string, number>
    }
    expect(payload.bestStars?.['warm-up:dev']).toBe(3)
    expect(payload.bestSolveTimeMs?.['warm-up:dev']).toBe(snapshot.solveTimeMs)
  })

  it('survive a worse replay: fewer Stars and a slower solve lower neither', () => {
    const store = new ProgressStore(new InMemoryProgressAdapter())
    const first = solvedSession(GENEROUS, store)
    const bestTime = first.snapshot.bestSolveTimeMs
    expect(bestTime).not.toBeNull()

    // A second Attempt, hinted once and idled: fewer Stars, a slower time.
    const session = makeSession(GENEROUS, store)
    tapSpout(session)
    session.useHint()
    runFor(session, 2000)
    turnRingTo(session, 'inner', -Math.PI / 2 + 0.355 - Math.PI / 3)
    turnRingTo(session, 'outer', -Math.PI / 2 + 0.355 - Math.PI / 3)
    runFor(session, 3000)
    sweepRing(session, 'inner', -1.508)
    runFor(session, 800)
    turnRingTo(session, 'inner', -Math.PI / 2)
    let solved = false
    let elapsed = 0
    while (elapsed < 6000 && !solved) {
      session.tick(TICK_MS)
      elapsed += TICK_MS
      solved = session.snapshot.ball.state === 'home'
    }
    expect(solved).toBe(true)
    const snapshot = session.snapshot
    expect(snapshot.stars).toBe(2)
    expect(snapshot.solveTimeMs).toBeGreaterThan(bestTime as number)
    expect(snapshot.bestStars).toBe(3)
    expect(snapshot.bestSolveTimeMs).toBe(bestTime)
  })

  it('record nothing for a failed Attempt', () => {
    const store = new ProgressStore(new InMemoryProgressAdapter())
    const maze: MazeModel = {
      ...createHandmadeMaze(),
      outer: {
        ...createHandmadeMaze().outer,
        traps: [{ angle: 2.7, halfAngle: 0.2, innerRadius: 156, outerRadius: 236 }],
      },
    }
    const session = new GameSession(maze, { pars: GENEROUS, progress: store, mazeKey: 'warm-up:dev' })
    tapSpout(session)
    runFor(session, 800)
    turnRingTo(session, 'outer', -Math.PI / 2 + 0.355 - 2.7)
    let trapped = false
    let elapsed = 0
    while (elapsed < 5000 && !trapped) {
      session.tick(TICK_MS)
      elapsed += TICK_MS
      trapped = session.snapshot.ball.state === 'trapped'
    }
    expect(trapped).toBe(true)
    expect(session.snapshot.bestStars).toBeNull()
    expect(session.snapshot.bestSolveTimeMs).toBeNull()
  })

  it('stay null for a Session without an injected store', () => {
    const session = solvedSession(GENEROUS)
    expect(session.snapshot.bestStars).toBeNull()
    expect(session.snapshot.bestSolveTimeMs).toBeNull()
  })
})
