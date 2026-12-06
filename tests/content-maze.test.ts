import { describe, expect, it } from 'vitest'
import { createHandmadeMaze } from '../src/content/maze'

describe('the hand-made Maze', () => {
  const maze = createHandmadeMaze()

  it('has two concentric Rings whose walls nest in order', () => {
    const [innerInner, innerOuter, outerInner, outerOuter] = [
      maze.inner.innerWall.radius,
      maze.inner.outerWall.radius,
      maze.outer.innerWall.radius,
      maze.outer.outerWall.radius,
    ]
    expect(innerInner).toBeLessThan(innerOuter)
    expect(innerOuter).toBeLessThan(outerInner)
    expect(outerInner).toBeLessThan(outerOuter)
  })

  it('sits inside the stage with the rim below the Spout', () => {
    const rim = maze.outer.outerWall.radius
    expect(maze.centre.x - rim).toBeGreaterThan(0)
    expect(maze.centre.y - rim).toBeGreaterThan(0)
    // The Spout sits fixed above the rim at 12 o'clock.
    expect(maze.spout.x).toBe(maze.centre.x)
    expect(maze.spout.y).toBeLessThan(maze.centre.y - rim)
  })

  it('has Gates in every wall, expressed as ring-relative angles', () => {
    for (const wall of [
      maze.inner.innerWall,
      maze.inner.outerWall,
      maze.outer.innerWall,
      maze.outer.outerWall,
    ]) {
      expect(wall.gates.length).toBeGreaterThan(0)
      for (const gate of wall.gates) {
        expect(gate.halfAngle).toBeGreaterThan(0)
        expect(gate.halfAngle).toBeLessThan(Math.PI)
        expect(gate.angle).toBeGreaterThanOrEqual(-Math.PI)
        expect(gate.angle).toBeLessThan(Math.PI)
      }
    }
  })

  it('places a Transfer Gate when both middle walls are at their initial angles', () => {
    // A Gate in the Outer Ring's inner wall and one in the Inner Ring's
    // outer wall coincide at the same ring-relative angle.
    const outerGates = maze.outer.innerWall.gates.map((gate) => gate.angle)
    const innerGates = maze.inner.outerWall.gates.map((gate) => gate.angle)
    expect(outerGates.some((angle) => innerGates.includes(angle))).toBe(true)
  })

  it('is frozen: content data cannot be mutated through shared references', () => {
    expect(Object.isFrozen(maze)).toBe(true)
    expect(Object.isFrozen(maze.inner.outerWall.gates)).toBe(true)
  })
})
