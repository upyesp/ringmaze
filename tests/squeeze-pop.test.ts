import { describe, expect, it } from 'vitest'
import { wrapToPi } from '../src/session/geometry'
import { createHandmadeMaze, deepFreeze, type MazeModel } from '../src/content/maze'
import { RECIPE } from '../src/content/recipe'
import { FAIL_RESTART_DELAY_MS, GameSession } from '../src/session/game-session'
import type { SessionSnapshot } from '../src/session/snapshot'
import {
  CX,
  CY,
  pointAt,
  runFor,
  speedOf,
  sweepRing,
  tapSpout,
  turnRingTo,
  maze as handmade,
} from './helpers/drive'

const COVE_ANGLE = -0.35

/** A Maze built to squeeze: one Cove sits in the upper right of the
 * Outer Ring's channel — the release drop rolls down the right side and
 * settles against the Cove's counter-clockwise lip — and the Outer
 * Paddle starts behind the Ball's journey (upper left), so a clockwise
 * grind sweeps the face up to the resting Ball and overrides it
 * against the lip. The Inner Ring's Gate parks harmlessly away. */
const squeezeMaze: MazeModel = deepFreeze({
  centre: handmade.centre,
  inner: {
    outerWall: { radius: 130, gates: [{ angle: Math.PI / 3, halfAngle: 0.22 }] },
    innerWall: { radius: 70, gates: [{ angle: 0, halfAngle: 0.3 }] },
    paddles: [
      {
        angle: 2.2,
        innerRadius: RECIPE.innerPaddle.innerRadius,
        outerRadius: RECIPE.innerPaddle.outerRadius,
      },
    ],
    traps: [],
  },
  outer: {
    innerWall: { radius: 150, gates: [{ angle: Math.PI / 3, halfAngle: 0.24 }] },
    outerWall: { radius: 220, gates: [{ angle: -Math.PI / 2, halfAngle: 0.26 }] },
    paddles: [
      {
        angle: -2.5,
        innerRadius: RECIPE.outerPaddle.innerRadius,
        outerRadius: RECIPE.outerPaddle.outerRadius,
      },
    ],
    traps: [],
  },
  spout: handmade.spout,
  pockets: [
    { angle: COVE_ANGLE, halfAngle: 0.09, innerRadius: 150, outerRadius: 220 },
    { angle: -Math.PI / 2, halfAngle: 0.35, innerRadius: 20, outerRadius: 88 },
  ],
  homeRadius: 20,
  contentVersion: 0,
  hasTimer: false,
})

const polarOf = (snapshot: SessionSnapshot): { radius: number; polar: number } => {
  const x = snapshot.ball.x - CX
  const y = snapshot.ball.y - CY
  return { radius: Math.hypot(x, y), polar: Math.atan2(y, x) }
}

/** Drop the Ball and let it settle against the Cove's lip. */
const restAtTheLip = (session: GameSession): void => {
  session.takeEvents()
  tapSpout(session)
  runFor(session, 600) // released
  runFor(session, 2400) // rolled down the right side and settled
}

/** Grind the Outer Paddle clockwise in one small step per tick — the
 * way a player's pointer drags — until the Ball pops or `maxSweep` is
 * reached. Returns how far the Ring turned. */
const grindClockwise = (session: GameSession, maxSweep: number): number => {
  session.pointerDown({ ...pointAt(185, -2.5), timestampMs: 0 })
  let swept = 0
  let popped = false
  for (let i = 1; swept < maxSweep && !popped; i++) {
    swept += 0.01
    session.pointerMove({ ...pointAt(185, -2.5 + swept), timestampMs: 100 * i })
    runFor(session, 17)
    popped = session.snapshot.ball.state === 'popped'
  }
  session.pointerUp({ ...pointAt(185, -2.5 + swept), timestampMs: 100 })
  return swept
}

describe('Squeeze and Pop (ADR 0024)', () => {
  it('the Inner Paddle reaches across the Moat (recipe pin)', () => {
    expect(RECIPE.innerPaddle.innerRadius).toBe(74)
    // The tip's body spans 141–147, one unit clear of the Outer Ring's
    // inner wall body (148–152): the full Moat width — a Moat Ball
    // rests no deeper than centre 141 — yet no reach past the wall's
    // channel face, so a Ball resting in a Cove stays beyond it.
    expect(RECIPE.innerPaddle.outerRadius).toBe(144)
  })

  it('grinding a pinned Ball into a Cove pops it', () => {
    const session = new GameSession(squeezeMaze)
    restAtTheLip(session)
    const before = polarOf(session.snapshot)
    // Resting against the Cove's counter-clockwise lip, on the Inner
    // wall's channel face.
    expect(before.radius).toBeGreaterThan(145)
    expect(before.radius).toBeLessThan(175)
    expect(before.polar).toBeGreaterThan(-0.6)
    expect(before.polar).toBeLessThan(-0.39)
    expect(speedOf(session.snapshot)).toBeLessThan(5)

    const swept = grindClockwise(session, 2.6)
    expect(session.snapshot.ball.state).toBe('popped')
    expect(session.snapshot.phase).toBe('results')
    expect(session.snapshot.result).toBe('failed')
    // A deliberate grind: the Paddle sweeps most of a radian up to the
    // resting Ball before the override even begins, and the pop lands
    // about POP_SQUEEZE_RAD of grinding later — no accidental pop from
    // the approach or a light touch.
    expect(swept).toBeGreaterThan(2.05)
    expect(swept).toBeLessThan(2.6)
    // The Ball popped where it stood, at the lip — not swept around
    // the whole Ring.
    const after = polarOf(session.snapshot)
    expect(wrapToPi(after.polar - before.polar)).toBeGreaterThan(-0.35)
    expect(wrapToPi(after.polar - before.polar)).toBeLessThan(0.35)
    expect(after.radius).toBeGreaterThan(145)
    expect(after.radius).toBeLessThan(224)

    const events = session.takeEvents().map((event) => event.type)
    const pop = events.indexOf('ballPopped')
    const fail = events.indexOf('attemptFailed')
    expect(pop).toBeGreaterThanOrEqual(0)
    expect(fail).toBeGreaterThan(pop)

    // The failed Attempt restarts the same Maze like every other fail.
    runFor(session, FAIL_RESTART_DELAY_MS + 120)
    expect(session.snapshot.phase).toBe('ready')
    expect(session.snapshot.ball.state).toBe('held')
    expect(session.snapshot.ball.region).toBe('spout')
  })

  it('backing off a squeeze releases the Ball unharmed', () => {
    const session = new GameSession(squeezeMaze)
    restAtTheLip(session)
    // Grind just to the pin — the face reaches the Ball and the squeeze
    // engages, but stop short of the pop band.
    const toThePin = grindClockwise(session, 2.02)
    expect(toThePin).toBeLessThan(2.03)
    expect(session.snapshot.ball.state).toBe('free')
    expect(session.snapshot.phase).toBe('running')
    // Back the Paddle off a notch: the squeeze releases at once — the
    // Ring reversed hard enough (SQUEEZE_RESCUE_TURN_RAD) — the seal
    // drops, and the Ball stays at the lip. No pop.
    sweepRing(session, 'outer', -0.05)
    // Let the half-squeeze heal fully before the fresh grind: the
    // released depth can be a whole pop band (0.3 rad) and the heal
    // runs 0.003 rad/substep (~0.8 s to full), so 600 ms would leave a
    // leftover that makes this assertion read the heal, not the
    // mechanic.
    runFor(session, 1500)
    expect(session.takeEvents().map((event) => event.type)).not.toContain(
      'ballPopped',
    )
    expect(session.snapshot.ball.state).toBe('free')
    expect(session.snapshot.phase).toBe('running')
    // A fresh, deliberate grind still pops: the depth healed, the
    // mechanic did not.
    const swept = grindClockwise(session, 2.6)
    expect(session.snapshot.ball.state).toBe('popped')
    expect(swept).toBeGreaterThan(0.25)
  })

  it('a Ball resting at a Cove lip stays put while the Inner Paddle sweeps past', () => {
    const session = new GameSession(createHandmadeMaze())
    tapSpout(session)
    runFor(session, 2400) // rolled down the right side and settled
    const held = polarOf(session.snapshot)
    expect(session.snapshot.ball.state).toBe('free')
    // Resting against the Cove's counter-clockwise lip, on the Inner
    // wall's channel face — the natural post-drop rest.
    expect(
      Math.abs(wrapToPi(held.polar - (-Math.PI / 2 + 0.355 - 0.15))),
    ).toBeLessThan(0.06)
    expect(held.radius).toBeGreaterThan(150)
    expect(held.radius).toBeLessThan(172)

    // Turn the Inner Ring so its Paddle passes right through the Ball's
    // resting angle — the tip stops short of the wall face it rests on.
    turnRingTo(session, 'inner', held.polar - 2.2)
    runFor(session, 1400)

    const events = session.takeEvents().map((event) => event.type)
    expect(events).not.toContain('ballPopped')
    expect(events).not.toContain('attemptFailed')
    expect(session.snapshot.ball.state).toBe('free')
    const after = polarOf(session.snapshot)
    expect(Math.abs(wrapToPi(after.polar - held.polar))).toBeLessThan(0.06)
    expect(after.radius).toBeGreaterThan(150)
    expect(after.radius).toBeLessThan(172)
  })

  it('the extended Inner Paddle dams and sweeps a Ball resting in the Moat', () => {
    const session = new GameSession(createHandmadeMaze())
    tapSpout(session)
    runFor(session, 2400) // Ball held at the Cove's lip
    // Park the Inner Ring's Gate in the upper left (screen ≈ -1.86),
    // out of the moat slide path; the extended Paddle tip then sits at
    // screen ≈ -0.7 — a dam across the Moat's right-hand slide, below
    // the drop point.
    turnRingTo(session, 'inner', -0.7 - 2.2 + 2 * Math.PI)
    runFor(session, 900)
    // Drop the held Ball into the Moat through the transfer Gate.
    turnRingTo(session, 'outer', -Math.PI / 2 + 0.355 - Math.PI / 3)
    runFor(session, 2400)
    expect(session.snapshot.ball.region).toBe('moat')
    expect(session.snapshot.ball.state).toBe('free')
    expect(speedOf(session.snapshot)).toBeLessThan(5)
    // Dammed against the Paddle tip on the right side — *not* at the
    // Moat's bottom: the Paddle reaches across the Moat (ADR 0023).
    const dammed = polarOf(session.snapshot)
    expect(dammed.polar).toBeGreaterThan(-0.95)
    expect(dammed.polar).toBeLessThan(-0.55)
    expect(dammed.radius).toBeGreaterThan(132)
    expect(dammed.radius).toBeLessThan(152)

    // Sweep the Inner Ring clockwise: the dam releases and the Ball is
    // swept down the Moat ahead of the Paddle.
    sweepRing(session, 'inner', 1.5)
    runFor(session, 1200)
    const swept = polarOf(session.snapshot)
    expect(session.snapshot.ball.state).toBe('free')
    expect(wrapToPi(swept.polar - dammed.polar)).toBeGreaterThan(0.5)
    expect(session.snapshot.ball.region).toBe('moat')
  })
})
