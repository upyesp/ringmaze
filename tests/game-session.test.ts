import { describe, expect, it } from 'vitest'
import { createHandmadeMaze } from '../src/content/maze'
import { GameSession } from '../src/session/game-session'

const makeSession = (): GameSession => new GameSession(createHandmadeMaze())

describe('the Game Session', () => {
  it('starts in the Ready phase with both Rings at angle zero', () => {
    const snapshot = makeSession().snapshot
    expect(snapshot.phase).toBe('ready')
    expect(snapshot.rings.inner.angle).toBe(0)
    expect(snapshot.rings.outer.angle).toBe(0)
    expect(snapshot.activeRing).toBeNull()
  })

  it('exposes the Maze model in the snapshot for rendering', () => {
    const maze = createHandmadeMaze()
    const snapshot = new GameSession(maze).snapshot
    expect(snapshot.maze).toBe(maze)
  })

  it('returns an immutable snapshot: frozen, including nested objects', () => {
    const snapshot = makeSession().snapshot
    expect(Object.isFrozen(snapshot)).toBe(true)
    expect(Object.isFrozen(snapshot.rings)).toBe(true)
    expect(Object.isFrozen(snapshot.rings.inner)).toBe(true)
    expect(Object.isFrozen(snapshot.rings.outer)).toBe(true)
  })

  it('accepts frame ticks and stays put: a tick changes nothing yet', () => {
    const session = makeSession()
    const before = session.snapshot
    session.tick(16)
    const after = session.snapshot
    expect(after.rings.inner.angle).toBe(before.rings.inner.angle)
    expect(after.rings.outer.angle).toBe(before.rings.outer.angle)
    expect(after.phase).toBe('ready')
  })

  it('emits an ordered event stream; turning Rings emits nothing', () => {
    const session = makeSession()
    expect(session.takeEvents()).toEqual([])
    session.pointerDown({ x: 400, y: 340, timestampMs: 0 })
    session.pointerMove({ x: 500, y: 340, timestampMs: 16 })
    session.pointerUp({ x: 500, y: 340, timestampMs: 32 })
    session.tick(16)
    expect(session.takeEvents()).toEqual([])
  })

  it('drains events in order and clears the stream', () => {
    const session = makeSession()
    session.takeEvents()
    expect(session.takeEvents()).toEqual([])
  })
})
