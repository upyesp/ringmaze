import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, type MazeModel, type RingId } from '../src/content/maze'
import { GameSession } from '../src/session/game-session'
import type { SessionSnapshot } from '../src/session/snapshot'

const maze: MazeModel = createHandmadeMaze()
const CX = maze.centre.x
const CY = maze.centre.y
/** One 60 Hz tick in milliseconds. */
export const TICK_MS = 1000 / 60

const makeSession = (): GameSession => new GameSession(createHandmadeMaze())

/** A stage point at polar (radius, angle) around the Maze centre. */
const pointAt = (radius: number, angle: number): { x: number; y: number } => ({
  x: CX + radius * Math.cos(angle),
  y: CY + radius * Math.sin(angle),
})

/**
 * Turn a Ring to an absolute angle by dragging one-to-one: the pointer
 * sweeps the angle difference at a fixed radius inside that Ring's band.
 */
export const turnRingTo = (
  session: GameSession,
  ring: RingId,
  targetAngle: number,
  steps = 6,
  radius = ring === 'outer' ? 185 : 100,
): void => {
  const from = session.snapshot.rings[ring].angle
  let total = targetAngle - from
  if (total > Math.PI) {
    total -= 2 * Math.PI
  }
  if (total < -Math.PI) {
    total += 2 * Math.PI
  }
  const startPolar = ring === 'outer' ? 0 : Math.PI / 4
  session.pointerDown({ ...pointAt(radius, startPolar), timestampMs: 0 })
  for (let i = 1; i <= steps; i++) {
    session.pointerMove(
      {
        ...pointAt(radius, startPolar + (total * i) / steps),
        timestampMs: (16 * i * Math.abs(total)) / steps + 1,
      },
    )
  }
  session.pointerUp({
    ...pointAt(radius, startPolar + total),
    timestampMs: 16 * Math.abs(total) + 2,
  })
}

/** Advance the simulation by `ms` of 60 Hz ticks. */
export const runFor = (session: GameSession, ms: number): void => {
  const ticks = Math.round(ms / TICK_MS)
  for (let i = 0; i < ticks; i++) {
    session.tick(TICK_MS)
  }
}

/** Collect snapshots once per tick while the simulation runs. */
export const recordFor = (session: GameSession, ms: number): SessionSnapshot[] => {
  const snapshots: SessionSnapshot[] = []
  const ticks = Math.round(ms / TICK_MS)
  for (let i = 0; i < ticks; i++) {
    session.tick(TICK_MS)
    snapshots.push(session.snapshot)
  }
  return snapshots
}

export const speedOf = (snapshot: SessionSnapshot): number =>
  Math.hypot(snapshot.ball.vx, snapshot.ball.vy)

/** Tap the Spout (a pointer down/up in place, close to the Spout). */
const tapSpout = (session: GameSession, timestampMs = 100): void => {
  session.pointerDown({ x: maze.spout.x + 6, y: maze.spout.y - 4, timestampMs })
  session.pointerUp({ x: maze.spout.x + 4, y: maze.spout.y - 6, timestampMs: timestampMs + 80 })
}

describe('the Ball', () => {
  it('starts held in the Spout', () => {
    const ball = makeSession().snapshot.ball
    expect(ball.state).toBe('held')
    expect(ball.region).toBe('spout')
    expect(ball.x).toBeCloseTo(maze.spout.x, 6)
    expect(ball.y).toBeCloseTo(maze.spout.y, 6)
    expect(ball.radius).toBeGreaterThan(0)
  })

  it('has a frozen snapshot that stays put while held', () => {
    const session = makeSession()
    expect(Object.isFrozen(session.snapshot.ball)).toBe(true)
    runFor(session, 500)
    const ball = session.snapshot.ball
    expect(ball.state).toBe('held')
    expect(ball.x).toBeCloseTo(maze.spout.x, 3)
    expect(ball.y).toBeCloseTo(maze.spout.y, 3)
  })
})

describe('release: only with an Entry Gate under the Spout', () => {
  it('releases when the hand-made Maze starts aligned: the Ball falls into the Outer Ring', () => {
    const session = makeSession()
    tapSpout(session)
    expect(session.takeEvents()).toEqual([{ type: 'released' }])
    expect(session.snapshot.phase).toBe('running')
    expect(session.snapshot.ball.state).toBe('free')
  })

  it('wobbles and stays when no Entry Gate is beneath the Spout', () => {
    const session = makeSession()
    // The rim's Entry Gate starts under the Spout; turn it away first.
    turnRingTo(session, 'outer', Math.PI / 6)
    tapSpout(session)
    expect(session.takeEvents()).toEqual([{ type: 'wobbled' }])
    expect(session.snapshot.phase).toBe('ready')
    runFor(session, 400)
    const ball = session.snapshot.ball
    expect(ball.state).toBe('held')
    expect(ball.x).toBeCloseTo(maze.spout.x, 0)
    expect(ball.y).toBeCloseTo(maze.spout.y, 0)
  })

  it('does not release from a tap elsewhere in the play area', () => {
    const session = makeSession()
    session.pointerDown({ x: CX + 160, y: CY, timestampMs: 0 })
    session.pointerUp({ x: CX + 160, y: CY, timestampMs: 80 })
    expect(session.takeEvents()).toEqual([])
    expect(session.snapshot.phase).toBe('ready')
    expect(session.snapshot.ball.state).toBe('held')
  })

  it('releases after realignment: the wobble never spent the Ball', () => {
    const session = makeSession()
    turnRingTo(session, 'outer', Math.PI / 6)
    tapSpout(session)
    session.takeEvents()
    turnRingTo(session, 'outer', 0)
    tapSpout(session)
    expect(session.takeEvents()).toEqual([{ type: 'released' }])
    expect(session.snapshot.phase).toBe('running')
  })
})

describe('the Ball comes to rest in the Outer Ring (bounded time)', () => {
  const REST_TIMEOUT_MS = 3000

  const releaseAndRun = (): { session: GameSession; settled: SessionSnapshot } => {
    const session = makeSession()
    tapSpout(session)
    let settled: SessionSnapshot | null = null
    for (let elapsed = 0; elapsed < REST_TIMEOUT_MS; elapsed += TICK_MS) {
      session.tick(TICK_MS)
      const snapshot = session.snapshot
      if (settled === null && snapshot.ball.region === 'outer' && speedOf(snapshot) < 5) {
        settled = snapshot
        break
      }
    }
    if (settled === null) {
      throw new Error(`the Ball never came to rest within ${REST_TIMEOUT_MS} ms`)
    }
    return { session, settled }
  }

  it('rests in the Outer Ring within a bounded time after release', () => {
    const { session, settled } = releaseAndRun()
    expect(session.snapshot.phase).toBe('running')
    expect(settled.ball.region).toBe('outer')
    expect(speedOf(settled)).toBeLessThan(5)
  })

  it('stays at rest: the settled Ball neither drifts nor falls further', () => {
    const { session, settled } = releaseAndRun()
    runFor(session, 1000)
    const after = session.snapshot.ball
    expect(after.region).toBe('outer')
    expect(Math.hypot(after.x - settled.ball.x, after.y - settled.ball.y)).toBeLessThan(4)
    expect(speedOf(session.snapshot)).toBeLessThan(5)
  })
})
