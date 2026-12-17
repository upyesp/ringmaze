import { describe, expect, it } from 'vitest'
import { createHandmadeMaze } from '../src/content/maze'
import { GameSession } from '../src/session/game-session'

const maze = createHandmadeMaze()
const CX = maze.centre.x
const CY = maze.centre.y

const pointAt = (radius: number, angle: number): { x: number; y: number } => ({
  x: CX + radius * Math.cos(angle),
  y: CY + radius * Math.sin(angle),
})

const BAND = 175
const INSIDE = 100

describe('drag: one-to-one with the pointer\'s polar angle', () => {
  it('the Outer Ring\'s angle follows the pointer exactly', () => {
    const session = new GameSession(maze)
    const theta0 = -Math.PI / 6
    session.pointerDown({ ...pointAt(BAND, theta0), timestampMs: 0 })
    session.pointerMove({ ...pointAt(BAND, theta0 + 0.5), timestampMs: 16 })
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(0.5, 10)
    session.pointerMove({ ...pointAt(BAND, theta0 + 1.25), timestampMs: 32 })
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(1.25, 10)
    expect(session.snapshot.rings.inner.angle).toBe(0)
  })

  it('the Inner Ring\'s angle follows the pointer exactly', () => {
    const session = new GameSession(maze)
    const theta0 = Math.PI / 4
    session.pointerDown({ ...pointAt(INSIDE, theta0), timestampMs: 0 })
    session.pointerMove({ ...pointAt(INSIDE, theta0 + 0.8), timestampMs: 16 })
    expect(session.snapshot.rings.inner.angle).toBeCloseTo(0.8, 10)
    expect(session.snapshot.rings.outer.angle).toBe(0)
  })

  it('turns both directions', () => {
    const session = new GameSession(maze)
    const theta0 = 0
    session.pointerDown({ ...pointAt(BAND, theta0), timestampMs: 0 })
    session.pointerMove({ ...pointAt(BAND, theta0 - 0.75), timestampMs: 16 })
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(-0.75, 10)
  })

  it('can cross the ±π seam of atan2', () => {
    const session = new GameSession(maze)
    const theta0 = Math.PI - 0.1
    session.pointerDown({ ...pointAt(BAND, theta0), timestampMs: 0 })
    session.pointerMove({ ...pointAt(BAND, theta0 + 0.2), timestampMs: 16 })
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(0.2, 10)
  })
})

describe('drag lock: the Ring chosen at pointer-down keeps turning until up', () => {
  it('wandering into the other Ring\'s band does not switch Rings', () => {
    const session = new GameSession(maze)
    const theta0 = 0
    session.pointerDown({ ...pointAt(INSIDE, theta0), timestampMs: 0 })
    // The finger moves outward into the band and keeps turning there.
    session.pointerMove({ ...pointAt(BAND, 0.4), timestampMs: 16 })
    session.pointerMove({ ...pointAt(BAND, 0.9), timestampMs: 32 })
    expect(session.snapshot.rings.inner.angle).toBeCloseTo(0.9, 10)
    expect(session.snapshot.rings.outer.angle).toBe(0)
    expect(session.snapshot.activeRing).toBe('inner')
  })

  it('wandering outside the rim keeps the locked Ring turning', () => {
    const session = new GameSession(maze)
    const theta0 = 0
    session.pointerDown({ ...pointAt(BAND, theta0), timestampMs: 0 })
    session.pointerMove({ ...pointAt(maze.outer.outerWall.radius + 60, 0.5), timestampMs: 16 })
    session.pointerMove({ ...pointAt(maze.outer.outerWall.radius + 60, 1.1), timestampMs: 32 })
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(1.1, 10)
    expect(session.snapshot.rings.inner.angle).toBe(0)
  })
})

describe('drag lifecycle', () => {
  it('pointer-up ends the drag; later moves do nothing', () => {
    const session = new GameSession(maze)
    session.pointerDown({ ...pointAt(BAND, 0), timestampMs: 0 })
    session.pointerMove({ ...pointAt(BAND, 0.5), timestampMs: 16 })
    session.pointerUp({ ...pointAt(BAND, 0.5), timestampMs: 32 })
    expect(session.snapshot.activeRing).toBeNull()
    session.pointerMove({ ...pointAt(BAND, 1.5), timestampMs: 48 })
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(0.5, 10)
  })

  it('a move or up without a pointer-down does nothing', () => {
    const session = new GameSession(maze)
    session.pointerMove({ ...pointAt(BAND, 0.5), timestampMs: 16 })
    session.pointerUp({ ...pointAt(BAND, 0.5), timestampMs: 32 })
    expect(session.snapshot.rings.outer.angle).toBe(0)
    expect(session.snapshot.rings.inner.angle).toBe(0)
    expect(session.snapshot.activeRing).toBeNull()
  })

  it('a second pointer-down mid-drag is ignored; the first drag wins', () => {
    const session = new GameSession(maze)
    session.pointerDown({ ...pointAt(BAND, 0), timestampMs: 0 })
    session.pointerMove({ ...pointAt(BAND, 0.3), timestampMs: 16 })
    session.pointerDown({ ...pointAt(INSIDE, 0.3), timestampMs: 20 })
    session.pointerMove({ ...pointAt(BAND, 0.8), timestampMs: 32 })
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(0.8, 10)
    expect(session.snapshot.rings.inner.angle).toBe(0)
    expect(session.snapshot.activeRing).toBe('outer')
    session.pointerUp({ ...pointAt(BAND, 0.8), timestampMs: 40 })
    expect(session.snapshot.activeRing).toBeNull()
  })

  it('a fresh drag starts from the pointer\'s angle, not the last one\'s', () => {
    const session = new GameSession(maze)
    session.pointerDown({ ...pointAt(BAND, 0), timestampMs: 0 })
    session.pointerMove({ ...pointAt(BAND, 0.5), timestampMs: 16 })
    session.pointerUp({ ...pointAt(BAND, 0.5), timestampMs: 32 })
    // Second drag begins at a different polar angle; only its own delta turns.
    session.pointerDown({ ...pointAt(BAND, -1.0), timestampMs: 100 })
    session.pointerMove({ ...pointAt(BAND, -0.75), timestampMs: 116 })
    session.pointerUp({ ...pointAt(BAND, -0.75), timestampMs: 132 })
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(0.75, 10)
  })

  it('angles accumulate across drags', () => {
    const session = new GameSession(maze)
    session.pointerDown({ ...pointAt(BAND, 0), timestampMs: 0 })
    session.pointerMove({ ...pointAt(BAND, 0.5), timestampMs: 16 })
    session.pointerUp({ ...pointAt(BAND, 0.5), timestampMs: 32 })
    session.pointerDown({ ...pointAt(BAND, 0.5), timestampMs: 100 })
    session.pointerMove({ ...pointAt(BAND, 0.75), timestampMs: 116 })
    session.pointerUp({ ...pointAt(BAND, 0.75), timestampMs: 132 })
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(0.75, 10)
  })
})

describe('either Ring turns at any time, before any Ball exists', () => {
  it('both Rings turn freely in the Ready phase, with no Ball in play', () => {
    const session = new GameSession(maze)
    expect(session.snapshot.phase).toBe('ready')
    session.pointerDown({ ...pointAt(BAND, 0), timestampMs: 0 })
    session.pointerMove({ ...pointAt(BAND, 0.4), timestampMs: 16 })
    session.pointerUp({ ...pointAt(BAND, 0.4), timestampMs: 32 })
    session.pointerDown({ ...pointAt(INSIDE, 1), timestampMs: 100 })
    session.pointerMove({ ...pointAt(INSIDE, 1.3), timestampMs: 116 })
    session.pointerUp({ ...pointAt(INSIDE, 1.3), timestampMs: 132 })
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(0.4, 10)
    expect(session.snapshot.rings.inner.angle).toBeCloseTo(0.3, 10)
    expect(session.snapshot.phase).toBe('ready')
  })
})
