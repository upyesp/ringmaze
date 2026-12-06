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
