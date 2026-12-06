import { describe, expect, it } from 'vitest'
import type { RingId } from '../src/content/maze'
import type { RouteGateWall } from '../src/content/solver'
import {
  GLOW_MAX_GLOWS,
  GateGlow,
  TRAIL_MAX_POINTS,
  BallTrail,
  type GateRef,
} from '../src/presentation/scene-fx'

/** Stage units per second, clearly rolling. */
const ROLLING = 500
/** Stage units per second, clearly at rest or seated. */
const AT_REST = 5

const ref = (ring: RingId, wall: RouteGateWall, gateIndex = 0): GateRef => ({ ring, wall, gateIndex })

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
    const [tail, head] = trail.points as [ { strength: number }, { strength: number } ]
    expect(head!.strength).toBe(1)
    expect(tail!.strength).toBeGreaterThan(0)
    expect(tail!.strength).toBeLessThan(head!.strength)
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
