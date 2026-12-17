import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, type MazeModel } from '../src/content/maze'
import { PAR_MARGIN } from '../src/content/pars'
import { solveMaze, type Route } from '../src/content/solver'
import { GameSession } from '../src/session/game-session'
import { polarPoint } from '../src/session/geometry'

const TICK_MS = 1000 / 60
const maze: MazeModel = createHandmadeMaze()
const CX = maze.centre.x
const CY = maze.centre.y

/** Slow one-to-one drag that turns a Ring by an exact signed sweep. */
const turnSlowly = (session: GameSession, ring: 'inner' | 'outer', delta: number): void => {
  if (delta === 0) return
  const radius = ring === 'outer' ? 185 : 100
  const startPolar = ring === 'outer' ? 0 : Math.PI / 4
  const pointAt = (polar: number): { x: number; y: number } => polarPoint({ x: CX, y: CY }, radius, polar)
  const steps = Math.max(4, Math.ceil(Math.abs(delta) / 0.15))
  let now = 0
  session.pointerDown({ ...pointAt(startPolar), timestampMs: now })
  for (let i = 1; i <= steps; i++) {
    now += ((Math.abs(delta) / steps) / 2) * 1000 // reference speed 2 rad/s
    session.pointerMove({ ...pointAt(startPolar + (delta * i) / steps), timestampMs: now })
  }
  session.pointerUp({ ...pointAt(startPolar + delta), timestampMs: now + 300 })
  for (let i = 0; i < 20; i++) session.tick(TICK_MS)
}

const runFor = (session: GameSession, ms: number): void => {
  for (let i = 0; i < Math.round(ms / TICK_MS); i++) session.tick(TICK_MS)
}

/**
 * Execute a route blind: each step's Ring turns by exactly the step's
 * rotation, release happens after the pre-release steps, and nothing else
 * is known about the plan. A well-formed route must reach Home.
 */
const blindExecute = (maze: MazeModel, route: Route): boolean => {
  const session = new GameSession(maze)
  route.steps.forEach((step, index) => {
    turnSlowly(session, step.ring, step.rotation)
    if (index === 1) {
      // Pre-release steps done: tap the Spout.
      session.pointerDown({ x: maze.spout.x + 6, y: maze.spout.y - 4, timestampMs: 10_000 })
      session.pointerUp({ x: maze.spout.x + 4, y: maze.spout.y - 6, timestampMs: 10_080 })
    }
    runFor(session, index === 1 ? 2500 : 600)
  })
  let elapsed = 0
  while (elapsed < 30_000 && session.snapshot.ball.state !== 'home') {
    session.tick(TICK_MS)
    elapsed += TICK_MS
  }
  return session.snapshot.ball.state === 'home'
}

describe('the solver on the known hand-made Maze', () => {
  it('finds its Rotation-minimal route: release, drop, Home', () => {
    const solution = solveMaze(maze)
    expect(solution).not.toBeNull()
    const { route } = solution!
    // Hand-derived minimum: the forced Entry Gate needs no rotation; the
    // Transfer Gate aligns pre-release (free); the wide moat Gate at 0
    // (halfAngle 0.3) sweeps 1.216 rad to the rim Pocket and drops the
    // settled Ball straight into the hub Pocket's chute — no carry. There
    // lighter air friction leaves the Ball more of its fall speed, so it
    // comes to rest lower in the chute than it used to (near the chute's
    // clockwise lip, but closer to centre), and the home Gate turns only
    // 0.462 rad clockwise to sit under it: 1.678 post-release radians.
    // The still-cheaper candidate fails validation: the instant-drop
    // skip-carry (0.692) drops the Ball mid-flight through a narrower
    // Gate and it clips the Transfer Gate's edge.
    expect(route.rotation).toBeCloseTo(1.6779, 3)
    // Route shape: entry (pre-release), Transfer (pre-release), then the
    // post-release steps ending at Home, with no carry step.
    expect(route.steps[0]?.wall).toBe('entry')
    expect(route.steps[1]?.wall).toBe('transfer')
    expect(route.steps[route.steps.length - 1]?.wall).toBe('home')
    expect(route.steps.length).toBe(4)
    expect(route.steps.some((step) => step.role === 'carry')).toBe(false)
    // The entry is the forced Gate at 12 o'clock (already aligned); the
    // drop is the wide moat Gate at ring-relative 0.
    expect(route.steps[0]?.gateIndex).toBe(0)
    expect(route.steps[0]?.rotation).toBe(0)
    expect(route.steps[2]?.gateIndex).toBe(1)
    expect(route.steps[2]?.rotation).toBeCloseTo(-1.2159, 3)
    expect(route.steps[3]?.rotation).toBeCloseTo(0.4621, 3)
  })

  it('produces a route a blind executor can follow to Home', () => {
    const solution = solveMaze(maze)
    expect(solution).not.toBeNull()
    expect(blindExecute(maze, solution!.route)).toBe(true)
  })

  it('is deterministic and prices its route with the one margin', () => {
    const first = solveMaze(maze)
    const second = solveMaze(maze)
    expect(second).not.toBeNull()
    expect(JSON.stringify(first!.pars)).toBe(JSON.stringify(second!.pars))
    expect(JSON.stringify(first!.route)).toBe(JSON.stringify(second!.route))
    const { pars, route } = first!
    expect(pars.rotationPar).toBeCloseTo(route.rotation * (1 + PAR_MARGIN), 6)
    expect(pars.solveTimeParMs).toBeGreaterThan(0)
  })

  it('gives up on a Maze whose Transfer can never align', () => {
    const mazeWithoutTransfer: MazeModel = {
      ...maze,
      inner: { ...maze.inner, outerWall: { ...maze.inner.outerWall, gates: [] } },
    }
    expect(solveMaze(mazeWithoutTransfer)).toBeNull()
  })
})
