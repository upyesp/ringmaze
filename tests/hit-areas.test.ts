import { describe, expect, it } from 'vitest'
import { createHandmadeMaze } from '../src/content/maze'
import { GameSession } from '../src/session/game-session'

const maze = createHandmadeMaze()
const CX = maze.centre.x
const CY = maze.centre.y
const INNER_OUTER_WALL = maze.inner.outerWall.radius
const RIM = maze.outer.outerWall.radius

/** A stage point at polar (radius, angle) around the Maze centre. */
const pointAt = (radius: number, angle: number): { x: number; y: number } => ({
  x: CX + radius * Math.cos(angle),
  y: CY + radius * Math.sin(angle),
})

/** Drag from radius r at angle 0 by dAngle radians, in one move. */
const dragBy = (session: GameSession, radius: number, dAngle: number): void => {
  session.pointerDown({ ...pointAt(radius, 0), timestampMs: 0 })
  session.pointerMove({ ...pointAt(radius, dAngle), timestampMs: 16 })
  session.pointerUp({ ...pointAt(radius, dAngle), timestampMs: 32 })
}

describe('hit areas: the radial position at pointer-down chooses the Ring', () => {
  it('inside the Inner Ring, including near Home, turns the Inner Ring', () => {
    const session = new GameSession(maze)
    dragBy(session, 100, 0.5)
    expect(session.snapshot.rings.inner.angle).toBeCloseTo(0.5)
    expect(session.snapshot.rings.outer.angle).toBe(0)

    const nearHome = new GameSession(maze)
    dragBy(nearHome, 30, 0.5)
    expect(nearHome.snapshot.rings.inner.angle).toBeCloseTo(0.5)
    expect(nearHome.snapshot.rings.outer.angle).toBe(0)
  })

  it('the band between the Inner Ring and the rim turns the Outer Ring', () => {
    const session = new GameSession(maze)
    dragBy(session, 175, 0.5)
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(0.5)
    expect(session.snapshot.rings.inner.angle).toBe(0)
  })

  it('outside the rim turns nothing', () => {
    const session = new GameSession(maze)
    dragBy(session, RIM + 40, 0.5)
    expect(session.snapshot.rings.inner.angle).toBe(0)
    expect(session.snapshot.rings.outer.angle).toBe(0)
    expect(session.snapshot.activeRing).toBeNull()
  })

  it('on the Inner Ring\'s outer wall counts as inside; on the rim counts as the band', () => {
    const onInnerWall = new GameSession(maze)
    dragBy(onInnerWall, INNER_OUTER_WALL, 0.5)
    expect(onInnerWall.snapshot.rings.inner.angle).toBeCloseTo(0.5)
    expect(onInnerWall.snapshot.rings.outer.angle).toBe(0)

    const onRim = new GameSession(maze)
    dragBy(onRim, RIM, 0.5)
    expect(onRim.snapshot.rings.outer.angle).toBeCloseTo(0.5)
    expect(onRim.snapshot.rings.inner.angle).toBe(0)
  })
})
