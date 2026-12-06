import { describe, expect, it } from 'vitest'
import { createHandmadeMaze } from '../src/content/maze'
import { GameSession, SPOUT_HIT_RADIUS, TAP_MAX_DISTANCE, TAP_MAX_DURATION_MS } from '../src/session/game-session'
import { TICK_MS, runFor, tapSpout, turnRingTo } from './helpers/drive'

const maze = createHandmadeMaze()
const CX = maze.centre.x
const CY = maze.centre.y

const makeSession = (): GameSession => new GameSession(createHandmadeMaze())

/**
 * A stage point `distance` stage units horizontally from the Spout. The
 * offset is axis-aligned so the down→up distance is exact in floating
 * point: the boundary tests below pin the bounds themselves, not values
 * ε-away from them.
 */
const nearSpout = (distance: number): { x: number; y: number } => ({
  x: maze.spout.x + distance,
  y: maze.spout.y,
})

describe('tap versus drag: the distance boundary (spec: a slightly sloppy tap still releases; a short drag still turns a Ring)', () => {
  it('a tap that moves exactly the distance bound still releases (the bound is the forgiving side)', () => {
    const session = makeSession()
    // Down one unit off the Spout, up exactly TAP_MAX_DISTANCE away,
    // within the duration bound: sloppy, but a tap.
    session.pointerDown({ ...nearSpout(1), timestampMs: 0 })
    const up = nearSpout(1 + TAP_MAX_DISTANCE)
    session.pointerUp({ ...up, timestampMs: 100 })
    expect(session.takeEvents()).toEqual([{ type: 'released' }])
    expect(session.snapshot.phase).toBe('running')
  })

  it('a pointer that moves just past the distance bound is a drag, not a tap: nothing releases', () => {
    const session = makeSession()
    session.pointerDown({ ...nearSpout(1), timestampMs: 0 })
    const up = nearSpout(1 + TAP_MAX_DISTANCE + 1)
    session.pointerUp({ ...up, timestampMs: 100 })
    expect(session.takeEvents()).toEqual([])
    expect(session.snapshot.phase).toBe('ready')
    expect(session.snapshot.ball.state).toBe('held')
  })

  it('a short drag (just past the distance bound) still turns a Ring', () => {
    const session = makeSession()
    // Down in the Outer Ring's band, sweep an arc of just over the distance
    // bound: the Ring follows one-to-one (arc length ≈ chord at this size).
    const radius = 185
    const sweep = (TAP_MAX_DISTANCE + 1) / radius
    session.pointerDown({ x: CX + radius, y: CY, timestampMs: 0 })
    session.pointerMove({ x: CX + radius * Math.cos(sweep), y: CY + radius * Math.sin(sweep), timestampMs: 16 })
    session.pointerUp({ x: CX + radius * Math.cos(sweep), y: CY + radius * Math.sin(sweep), timestampMs: 32 })
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(sweep, 6)
    // The misfired gesture near the Rings never touches the Ball.
    expect(session.snapshot.ball.state).toBe('held')
  })

  it('a tap-sized movement (exactly the bound) in a Ring band is still a tap: no release, no wobble', () => {
    const session = makeSession()
    // Aligned Maze: if this movement were misread as a Spout tap it would
    // release; it lands nowhere near the Spout's hit area, so nothing fires.
    const radius = 185
    const sweep = TAP_MAX_DISTANCE / radius
    session.pointerDown({ x: CX - radius, y: CY, timestampMs: 0 })
    session.pointerMove({ x: CX - radius * Math.cos(sweep), y: CY + radius * Math.sin(sweep), timestampMs: 16 })
    session.pointerUp({ x: CX - radius * Math.cos(sweep), y: CY + radius * Math.sin(sweep), timestampMs: 32 })
    expect(session.takeEvents()).toEqual([])
    expect(session.snapshot.ball.state).toBe('held')
    // One-to-one: the small sweep still turned the Ring by its own arc.
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(-sweep, 6)
  })
})

describe('tap versus drag: the duration boundary', () => {
  it('a tap lasting exactly the duration bound still releases', () => {
    const session = makeSession()
    session.pointerDown({ ...nearSpout(2), timestampMs: 0 })
    session.pointerUp({ ...nearSpout(2), timestampMs: TAP_MAX_DURATION_MS })
    expect(session.takeEvents()).toEqual([{ type: 'released' }])
    expect(session.snapshot.phase).toBe('running')
  })

  it('a pointer held one millisecond past the duration bound is a drag: nothing releases', () => {
    const session = makeSession()
    session.pointerDown({ ...nearSpout(2), timestampMs: 0 })
    session.pointerUp({ ...nearSpout(2), timestampMs: TAP_MAX_DURATION_MS + 1 })
    expect(session.takeEvents()).toEqual([])
    expect(session.snapshot.phase).toBe('ready')
    expect(session.snapshot.ball.state).toBe('held')
  })
})

describe('the Spout\'s generous hit area', () => {
  it('a tap at exactly the hit radius releases; one just beyond does nothing', () => {
    const onTheEdge = makeSession()
    onTheEdge.pointerDown({ ...nearSpout(SPOUT_HIT_RADIUS), timestampMs: 0 })
    onTheEdge.pointerUp({ ...nearSpout(SPOUT_HIT_RADIUS), timestampMs: 80 })
    expect(onTheEdge.takeEvents()).toEqual([{ type: 'released' }])

    const justOutside = makeSession()
    justOutside.pointerDown({ ...nearSpout(SPOUT_HIT_RADIUS + 1), timestampMs: 0 })
    justOutside.pointerUp({ ...nearSpout(SPOUT_HIT_RADIUS + 1), timestampMs: 80 })
    // Outside the generous target a tap does nothing to the Ball at all:
    // no release, and no wobble either (spec: "a tap elsewhere does
    // nothing to the Ball").
    expect(justOutside.takeEvents()).toEqual([])
    expect(justOutside.snapshot.phase).toBe('ready')
    expect(justOutside.snapshot.ball.state).toBe('held')
  })

  it('the generous target is at least about 48 CSS pixels across on a phone-sized screen', () => {
    // Conversion (documented beside SPOUT_HIT_RADIUS in the Session): the
    // stage is 562.5 × 1000 stage units; the reference phone-sized screen
    // is 360 × 640 CSS px (the narrowest common phone viewport), so the
    // presentation's uniform scale there is 640 / 1000 = 0.64 CSS px per
    // stage unit. The circular target's on-screen diameter is therefore
    // 2 × SPOUT_HIT_RADIUS × 0.64 CSS px, which must cover Apple's 44 pt
    // guidance and Material's 48 dp minimum.
    const STAGE_HEIGHT = 1000
    const referencePhoneHeightPx = 640
    const cssPixelsPerStageUnit = referencePhoneHeightPx / STAGE_HEIGHT
    const targetDiameterCssPx = 2 * SPOUT_HIT_RADIUS * cssPixelsPerStageUnit
    expect(targetDiameterCssPx).toBeGreaterThanOrEqual(48)
    // Pinned so a silent shrink cannot slip through: 40 stage units is the
    // reviewed value (51.2 CSS px on the reference phone).
    expect(SPOUT_HIT_RADIUS).toBe(40)
  })
})

describe('the misaligned tap: a wobble animation, and the Ball stays', () => {
  /** Turn the Entry Gate away from the Spout so a tap cannot release. */
  const misalignedSession = (): GameSession => {
    const session = makeSession()
    turnRingTo(session, 'outer', Math.PI / 6)
    session.takeEvents()
    return session
  }

  it('the wobble visibly sways the Ball before it settles back into the Spout', () => {
    const session = misalignedSession()
    session.pointerDown({ ...nearSpout(2), timestampMs: 0 })
    session.pointerUp({ ...nearSpout(2), timestampMs: 80 })
    expect(session.takeEvents()).toEqual([{ type: 'wobbled' }])

    // The animation: over the next half-second the Ball's position sways
    // well outside a still Ball's dead zone, then returns to the cup.
    let maxExcursion = 0
    for (let i = 0; i < 30; i++) {
      session.tick(TICK_MS)
      const ball = session.snapshot.ball
      maxExcursion = Math.max(maxExcursion, Math.hypot(ball.x - maze.spout.x, ball.y - maze.spout.y))
    }
    expect(maxExcursion).toBeGreaterThan(1)
    runFor(session, 600)
    const settled = session.snapshot.ball
    expect(settled.state).toBe('held')
    expect(settled.region).toBe('spout')
    expect(Math.hypot(settled.x - maze.spout.x, settled.y - maze.spout.y)).toBeLessThan(8)
  })

  it('a tap on the Spout after release does nothing: the Ball is already gone', () => {
    const session = makeSession()
    tapSpout(session)
    expect(session.takeEvents()).toEqual([{ type: 'released' }])
    tapSpout(session, 1000)
    expect(session.takeEvents()).toEqual([])
    expect(session.snapshot.phase).toBe('running')
    expect(session.snapshot.ball.state).toBe('free')
  })
})

describe('Spout readiness (an Entry Gate under it) in the snapshot', () => {
  it('starts ready: the hand-made Maze opens with an Entry Gate under the Spout', () => {
    const session = makeSession()
    expect(session.snapshot.spoutReady).toBe(true)
    expect(Object.isFrozen(session.snapshot)).toBe(true)
  })

  it('follows the Outer Ring: away is not ready, back is ready again', () => {
    const session = makeSession()
    turnRingTo(session, 'outer', Math.PI / 6)
    expect(session.snapshot.spoutReady).toBe(false)
    turnRingTo(session, 'outer', 0)
    expect(session.snapshot.spoutReady).toBe(true)
    // The Inner Ring is irrelevant to entry readiness.
    turnRingTo(session, 'inner', 2)
    expect(session.snapshot.spoutReady).toBe(true)
  })

  it('is false in the misaligned-tap scenario the wobble test drives', () => {
    const session = makeSession()
    turnRingTo(session, 'outer', Math.PI / 6)
    tapSpout(session)
    expect(session.snapshot.spoutReady).toBe(false)
    expect(session.takeEvents()).toEqual([{ type: 'wobbled' }])
  })
})

describe('the Ring being dragged is highlighted for as long as the pointer is down', () => {
  it('activeRing is set at pointer-down, before any movement, and clears at pointer-up', () => {
    const session = makeSession()
    session.pointerDown({ x: CX + 185, y: CY, timestampMs: 0 })
    // Highlighted before the Ring has moved at all: the player sees which
    // Ring will move "before it does" (spec story 17).
    expect(session.snapshot.activeRing).toBe('outer')
    session.pointerMove({ x: CX + 185 * Math.cos(0.4), y: CY + 185 * Math.sin(0.4), timestampMs: 16 })
    expect(session.snapshot.activeRing).toBe('outer')
    session.pointerUp({ x: CX + 185 * Math.cos(0.4), y: CY + 185 * Math.sin(0.4), timestampMs: 32 })
    expect(session.snapshot.activeRing).toBeNull()
  })

  it('the same lifecycle holds for the Inner Ring', () => {
    const session = makeSession()
    session.pointerDown({ x: CX + 100 * Math.cos(1), y: CY + 100 * Math.sin(1), timestampMs: 0 })
    expect(session.snapshot.activeRing).toBe('inner')
    session.pointerUp({ x: CX + 100 * Math.cos(1), y: CY + 100 * Math.sin(1), timestampMs: 20 })
    expect(session.snapshot.activeRing).toBeNull()
  })
})

describe('either Ring turns at any time, including while the Ball runs', () => {
  it('both Rings follow drags after release, while the Ball is free', () => {
    const session = makeSession()
    tapSpout(session)
    expect(session.snapshot.phase).toBe('running')
    turnRingTo(session, 'outer', Math.PI / 6)
    expect(session.snapshot.rings.outer.angle).toBeCloseTo(Math.PI / 6, 6)
    expect(session.snapshot.phase).toBe('running')
    turnRingTo(session, 'inner', -Math.PI / 3)
    expect(session.snapshot.rings.inner.angle).toBeCloseTo(-Math.PI / 3, 6)
    expect(session.snapshot.ball.state).toBe('free')
  })
})

describe('flick feel: the dead zone and rest', () => {
  it('a slow, short drag lifts to an immediate stop: no flick is injected', () => {
    const session = makeSession()
    // 0.15 rad over 3 seconds: well inside the flick's dead zone.
    const radius = 185
    session.pointerDown({ x: CX + radius, y: CY, timestampMs: 0 })
    for (let i = 1; i <= 6; i++) {
      session.pointerMove({
        x: CX + radius * Math.cos((0.15 * i) / 6),
        y: CY + radius * Math.sin((0.15 * i) / 6),
        timestampMs: 500 * i,
      })
    }
    session.pointerUp({ x: CX + radius * Math.cos(0.15), y: CY + radius * Math.sin(0.15), timestampMs: 3200 })
    const atLift = session.snapshot.rings.outer.angle
    expect(atLift).toBeCloseTo(0.15, 6)
    runFor(session, 1000)
    expect(session.snapshot.rings.outer.angle).toBe(atLift)
  })
})
