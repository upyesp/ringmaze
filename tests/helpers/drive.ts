import { createHandmadeMaze, type MazeModel, type RingId } from '../../src/content/maze'
import type { GameSession } from '../../src/session/game-session'
import type { SessionSnapshot } from '../../src/session/snapshot'

/**
 * Shared drivers for headless Session tests: small, composable scripts
 * that push pointer events and ticks through the Session's public input
 * surface. No assertions live here — each test asserts its own outcomes.
 */

/** The spike's hand-made Maze; every driver places pointers on it. */
export const maze: MazeModel = createHandmadeMaze()
export const CX = maze.centre.x
export const CY = maze.centre.y

/** One 60 Hz tick in milliseconds. */
export const TICK_MS = 1000 / 60

/** A stage point at polar (radius, angle) around the Maze centre. */
export const pointAt = (radius: number, angle: number): { x: number; y: number } => ({
  x: CX + radius * Math.cos(angle),
  y: CY + radius * Math.sin(angle),
})

/**
 * Turn a Ring to an absolute angle by dragging one-to-one: the pointer
 * sweeps the angle difference at a fixed radius inside that Ring's band,
 * with slow pointer timestamps so no flick velocity is injected.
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
        timestampMs: 200 * i,
      },
    )
  }
  session.pointerUp({
    ...pointAt(radius, startPolar + total),
    timestampMs: 200 * steps + 200,
  })
}

/**
 * Drag quickly and release mid-motion: the Ring keeps the recent angular
 * velocity as a flick.
 */
export const dragFlick = (
  session: GameSession,
  ring: RingId,
  totalAngle: number,
  radius = ring === 'outer' ? 185 : 100,
): void => {
  const startPolar = ring === 'outer' ? 0 : Math.PI / 4
  session.pointerDown({ ...pointAt(radius, startPolar), timestampMs: 0 })
  for (let i = 1; i <= 8; i++) {
    session.pointerMove({ ...pointAt(radius, startPolar + (totalAngle * i) / 8), timestampMs: 16 * i })
  }
  session.pointerUp({ ...pointAt(radius, startPolar + totalAngle), timestampMs: 144 })
}

/**
 * Turn a Ring by an exact signed sweep, taking the long way when asked
 * (unlike turnRingTo, which always takes the short way round).
 */
export const sweepRing = (
  session: GameSession,
  ring: RingId,
  delta: number,
  radius = ring === 'outer' ? 185 : 100,
): void => {
  const startPolar = ring === 'outer' ? 0 : Math.PI / 4
  const steps = Math.max(6, Math.ceil((Math.abs(delta) * 2) / 1))
  session.pointerDown({ ...pointAt(radius, startPolar), timestampMs: 0 })
  for (let i = 1; i <= steps; i++) {
    session.pointerMove({ ...pointAt(radius, startPolar + (delta * i) / steps), timestampMs: 200 * i })
  }
  session.pointerUp({ ...pointAt(radius, startPolar + delta), timestampMs: 200 * steps + 200 })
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
export const tapSpout = (session: GameSession, timestampMs = 100): void => {
  session.pointerDown({ x: maze.spout.x + 6, y: maze.spout.y - 4, timestampMs })
  session.pointerUp({ x: maze.spout.x + 4, y: maze.spout.y - 6, timestampMs: timestampMs + 80 })
}
