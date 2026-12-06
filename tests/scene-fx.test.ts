import { describe, expect, it } from 'vitest'
import type { RingId } from '../src/content/maze'
import type { RouteGateWall } from '../src/content/solver'
import {
  GLOW_MAX_GLOWS,
  GateGlow,
  TRAIL_MAX_POINTS,
  BallTrail,
  gateNearBall,
  type GateRef,
} from '../src/presentation/scene-fx'
import type { MazeModel } from '../src/content/maze'
import type { BallSnapshot, SessionSnapshot } from '../src/session/snapshot'
import { playedMazes } from '../src/content/played-mazes'

/** Stage units per second, clearly rolling. */
const ROLLING = 500
/** Stage units per second, clearly at rest or seated. */
const AT_REST = 5

const ref = (ring: RingId, wall: RouteGateWall, gateIndex = 0): GateRef => ({ ring, wall, gateIndex })

/** A minimal hand-built Maze: one Gate per wall, at known angles. */
const maze: MazeModel = {
  centre: { x: 280, y: 340 },
  outer: {
    outerWall: { radius: 220, gates: [{ angle: -Math.PI / 2, halfAngle: 0.09 }] },
    innerWall: { radius: 150, gates: [{ angle: Math.PI / 2, halfAngle: 0.08 }] },
    paddles: [],
    traps: [],
  },
  inner: {
    outerWall: { radius: 130, gates: [{ angle: -Math.PI / 2, halfAngle: 0.1 }] },
    innerWall: { radius: 70, gates: [{ angle: 0, halfAngle: 0.35 }] },
    paddles: [],
    traps: [],
  },
  spout: { x: 280, y: 96 },
  pockets: [],
  homeRadius: 20,
  generatorVersion: 0,
  hasTimer: false,
}

const ballAt = (radius: number, worldAngle: number): BallSnapshot => ({
  x: maze.centre.x + radius * Math.cos(worldAngle),
  y: maze.centre.y + radius * Math.sin(worldAngle),
  vx: 0,
  vy: 0,
  radius: 7,
  state: 'free',
  region: 'outer',
})

const ringsAt = (outer = 0, inner = 0): SessionSnapshot['rings'] => ({
  outer: { angle: outer },
  inner: { angle: inner },
})

describe('locating the passed gate from the ball', () => {
  it('finds the rim gate the ball drops through', () => {
    expect(gateNearBall(maze, ringsAt(), ballAt(220, -Math.PI / 2))).toEqual(ref('outer', 'entry'))
  })

  it('reads the gate through the rotation of its ring', () => {
    expect(gateNearBall(maze, ringsAt(0.5), ballAt(220, -Math.PI / 2 + 0.5))).toEqual(
      ref('outer', 'entry'),
    )
  })

  it('finds the moat gate on the drop', () => {
    expect(gateNearBall(maze, ringsAt(), ballAt(150, Math.PI / 2))).toEqual(ref('outer', 'moat'))
  })

  it('finds no gate mid-channel, far from any wall', () => {
    expect(gateNearBall(maze, ringsAt(), ballAt(185, 0))).toBe(null)
  })

  it('settles for the nearest gate when the ball is between gates', () => {
    // Just past the home wall's radius at 9 o'clock; its only gate sits
    // at 3 o'clock. The sensor may fire a step past the gate's edge.
    expect(gateNearBall(maze, ringsAt(0, 0), ballAt(70, Math.PI))).toEqual(ref('inner', 'home'))
  })

  it('locates the entry gate of a real curated maze', () => {
    const real = playedMazes()[0]!.maze
    const gate = real.outer.outerWall.gates[0]!
    expect(
      gateNearBall(
        real,
        ringsAt(),
        ballAt(real.outer.outerWall.radius, gate.angle),
      ),
    ).toEqual(ref('outer', 'entry', 0))
  })
})

describe('the gate glow', () => {
  it('glows the gate that was passed', () => {
    const glow = new GateGlow()
    glow.flash(ref('outer', 'entry'), 1_000)
    expect(glow.glows.length).toBe(1)
    expect(glow.glows[0]!.ref).toEqual(ref('outer', 'entry'))
    expect(glow.glows[0]!.strength).toBe(1)
  })

  it('decays and drops the glow once spent', () => {
    const glow = new GateGlow()
    glow.flash(ref('inner', 'transfer'), 1_000)
    glow.update(1_200)
    expect(glow.glows[0]!.strength).toBeGreaterThan(0)
    expect(glow.glows[0]!.strength).toBeLessThan(1)
    glow.update(1_200 + 10_000)
    expect(glow.glows.length).toBe(0)
  })

  it('re-flashes the same gate instead of stacking a second glow', () => {
    const glow = new GateGlow()
    glow.flash(ref('outer', 'moat'), 1_000)
    glow.flash(ref('outer', 'moat'), 1_100)
    expect(glow.glows.length).toBe(1)
    glow.update(1_100)
    expect(glow.glows[0]!.strength).toBe(1)
  })

  it('keeps at most a bounded set, oldest first out', () => {
    const glow = new GateGlow()
    for (let i = 0; i < GLOW_MAX_GLOWS + 2; i++) {
      glow.flash(ref('outer', 'entry', i), i * 10)
    }
    expect(glow.glows.length).toBe(GLOW_MAX_GLOWS)
    // The two oldest dropped; the newest remains last.
    expect(glow.glows[0]!.ref.gateIndex).toBe(2)
    expect(glow.glows.at(-1)!.ref.gateIndex).toBe(GLOW_MAX_GLOWS + 1)
  })

  it('starts fresh when the Attempt restarts', () => {
    const glow = new GateGlow()
    glow.flash(ref('outer', 'entry'), 1_000)
    glow.clear()
    expect(glow.glows.length).toBe(0)
  })
})

describe('the ball trail', () => {
  it('samples the ball while it rolls', () => {
    const trail = new BallTrail()
    trail.record(10, 20, ROLLING, 1_000)
    expect(trail.points.length).toBe(1)
    expect(trail.points[0]).toMatchObject({ x: 10, y: 20 })
  })

  it('adds nothing while the ball sits still', () => {
    const trail = new BallTrail()
    trail.record(10, 20, AT_REST, 1_000)
    trail.record(11, 21, 0, 1_100)
    expect(trail.points.length).toBe(0)
  })

  it('keeps only its last positions, oldest first', () => {
    const trail = new BallTrail()
    for (let i = 0; i < TRAIL_MAX_POINTS + 2; i++) {
      trail.record(i, 0, ROLLING, i * 16)
    }
    expect(trail.points.length).toBe(TRAIL_MAX_POINTS)
    // The two oldest samples fell off the front; the newest is last.
    expect(trail.points[0]!.x).toBe(2)
    expect(trail.points.at(-1)!.x).toBe(TRAIL_MAX_POINTS + 1)
  })

  it('fades with age, the head brightest', () => {
    const trail = new BallTrail()
    trail.record(0, 0, ROLLING, 1_000)
    trail.record(5, 0, ROLLING, 1_100)
    trail.update(1_100)
    const tail = trail.points[0]!
    const head = trail.points[1]!
    expect(head.strength).toBe(1)
    expect(tail.strength).toBeGreaterThan(0)
    expect(tail.strength).toBeLessThan(head.strength)
  })

  it('drops spent points, so it drains after the ball stops', () => {
    const trail = new BallTrail()
    trail.record(0, 0, ROLLING, 1_000)
    trail.record(5, 0, ROLLING, 1_200)
    trail.update(1_200 + 10_000)
    expect(trail.points.length).toBe(0)
  })

  it('starts fresh when the Attempt restarts', () => {
    const trail = new BallTrail()
    trail.record(0, 0, ROLLING, 1_000)
    trail.clear()
    trail.record(9, 9, ROLLING, 2_000)
    expect(trail.points.length).toBe(1)
    expect(trail.points[0]).toMatchObject({ x: 9, y: 9 })
  })
})
