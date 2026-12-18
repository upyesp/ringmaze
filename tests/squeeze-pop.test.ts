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
  recordFor,
  runFor,
  speedOf,
  sweepRing,
  tapSpout,
  turnRingTo,
  maze as handmade,
} from './helpers/drive'

const BLOCKER_ANGLE = -0.35

/** A Maze built to squeeze: one Blocker sits in the upper right of the
 * Outer Ring's channel — the release drop rolls down the right side and
 * settles against the Blocker's counter-clockwise lip — and the Outer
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
    { angle: BLOCKER_ANGLE, halfAngle: 0.09, innerRadius: 150, outerRadius: 220 },
    { angle: -Math.PI / 2, halfAngle: 0.35, innerRadius: 20, outerRadius: 88 },
  ],
  homeRadius: 20,
  contentVersion: 0,
  hasTimer: false,
})

/** A variant of the fixture built to squeeze at the Blocker's clockwise
 * lip: the Outer Paddle starts at 12 o'clock and the Ball is carried
 * anticlockwise around the channel to the Blocker while the Inner Ring's
 * moat Gate parks out of the way. */
const clockwiseSqueezeMaze: MazeModel = deepFreeze({
  centre: squeezeMaze.centre,
  inner: squeezeMaze.inner,
  outer: {
    innerWall: { radius: 150, gates: [{ angle: -2.0, halfAngle: 0.24 }] },
    outerWall: squeezeMaze.outer.outerWall,
    paddles: [{ ...squeezeMaze.outer.paddles[0]!, angle: 0.0 }],
    traps: [],
  },
  spout: squeezeMaze.spout,
  pockets: squeezeMaze.pockets,
  homeRadius: squeezeMaze.homeRadius,
  contentVersion: squeezeMaze.contentVersion,
  hasTimer: squeezeMaze.hasTimer,
})

// Worked geometry bounds, independent of the source's own formulas:
// half the lip's 5u thickness (2.5) + the Ball's 7u radius + 3u hug
// slack = 12.5u along the arc. The Ball's 7u radius gives a 14u
// diameter, so one third of the distance across it is 14/3 u; the
// Paddle's 6u thickness puts its face's centre-line 3u + 7u = 10u
// behind the Ball's centre when its leading edge first touches.
const SQUEEZE_HUG_LIMIT = 12.5
const POP_BAND_UNITS = 14 / 3
const TOUCH_OFFSET_UNITS = 10
const CW_LIP = BLOCKER_ANGLE + 0.09
const ENTRY_LIP = BLOCKER_ANGLE - 0.09

/** Carry the Outer Ring anticlockwise from 12 o'clock — briskly first,
 * then slowly as the Ball comes up the right side — either until the
 * Ball pops or until `stopAtSweep` radians have been swept. Returns the
 * sweep and the snapshots taken after each tick. */
const carryAnticlockwise = (
  session: GameSession,
  stop: 'pop' | number,
): { swept: number; samples: { swept: number; snapshot: SessionSnapshot }[] } => {
  session.pointerDown({ ...pointAt(185, 0), timestampMs: 0 })
  let swept = 0
  const samples: { swept: number; snapshot: SessionSnapshot }[] = []
  let i = 0
  while (swept < 12 && !(stop === 'pop' && session.snapshot.ball.state === 'popped')) {
    if (typeof stop === 'number' && swept >= stop) {
      break
    }
    const step = i < 110 ? 0.04 : 0.0083
    i++
    swept += step
    session.pointerMove({ ...pointAt(185, -swept), timestampMs: 100 * i })
    runFor(session, 17)
    samples.push({ swept, snapshot: session.snapshot })
  }
  session.pointerUp({ ...pointAt(185, -swept), timestampMs: 100 })
  return { swept, samples }
}

const polarOf = (snapshot: SessionSnapshot): { radius: number; polar: number } => {
  const x = snapshot.ball.x - CX
  const y = snapshot.ball.y - CY
  return { radius: Math.hypot(x, y), polar: Math.atan2(y, x) }
}

/** Drop the Ball and let it settle against the Blocker's lip. */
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

/** Back the Outer Ring off from a clockwise grind at a slow, sub-threshold
 * pace — 0.005 rad per tick, well below the rescue threshold — ticking the
 * simulation between pointer moves so the Ring really creeps backwards. */
const backOffSlowly = (
  session: GameSession,
  fromSweep: number,
  total: number,
): { back: number; popped: boolean } => {
  session.pointerDown({ ...pointAt(185, -2.5 + fromSweep), timestampMs: 0 })
  let back = 0
  let popped = false
  for (let i = 1; back < total; i++) {
    back += 0.005
    session.pointerMove({
      ...pointAt(185, -2.5 + fromSweep - back),
      timestampMs: 100 * i,
    })
    runFor(session, 17)
    popped ||= session.snapshot.ball.state === 'popped'
  }
  session.pointerUp({
    ...pointAt(185, -2.5 + fromSweep - back),
    timestampMs: 100,
  })
  return { back, popped }
}

describe('Squeeze and Pop (ADR 0024)', () => {
  it('the Inner Paddle reaches across the Moat (recipe pin)', () => {
    expect(RECIPE.innerPaddle.innerRadius).toBe(74)
    // The tip's body spans 141–147, one unit clear of the Outer Ring's
    // inner wall body (148–152): the full Moat width — a Moat Ball
    // rests no deeper than centre 141 — yet no reach past the wall's
    // channel face, so a Ball resting in a Blocker stays beyond it.
    expect(RECIPE.innerPaddle.outerRadius).toBe(144)
  })

  it('grinding a pinned Ball into a Blocker pops it', () => {
    const session = new GameSession(squeezeMaze)
    restAtTheLip(session)
    const before = polarOf(session.snapshot)
    // Resting against the Blocker's counter-clockwise lip, on the Inner
    // wall's channel face.
    expect(before.radius).toBeGreaterThan(145)
    expect(before.radius).toBeLessThan(175)
    expect(before.polar).toBeGreaterThan(-0.6)
    expect(before.polar).toBeLessThan(-0.39)
    expect(speedOf(session.snapshot)).toBeLessThan(5)

    const restRing = session.snapshot.rings.outer.angle
    const swept = grindClockwise(session, 2.6)
    expect(session.snapshot.ball.state).toBe('popped')
    expect(session.snapshot.phase).toBe('results')
    expect(session.snapshot.result).toBe('failed')
    // The Paddle sweeps most of a radian up to the resting Ball; the
    // squeeze then pops when the face has moved one third of the Ball's
    // diameter across it toward the Blocker — still short of its centre.
    const touchSweep = wrapToPi(
      before.polar - TOUCH_OFFSET_UNITS / before.radius - (-2.5) - restRing,
    )
    const bandSweep = POP_BAND_UNITS / before.radius
    expect(swept).toBeGreaterThan(touchSweep + bandSweep * 0.8)
    expect(swept).toBeLessThan(touchSweep + bandSweep * 1.5)
    expect(swept - touchSweep).toBeLessThan(TOUCH_OFFSET_UNITS / before.radius)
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

  it('a fast face pops only after the band, not at first touch', () => {
    const session = new GameSession(squeezeMaze)
    restAtTheLip(session)
    const before = polarOf(session.snapshot)
    const restRing = session.snapshot.rings.outer.angle
    const touchSweep = wrapToPi(
      before.polar - TOUCH_OFFSET_UNITS / before.radius - (-2.5) - restRing,
    )
    const bandSweep = POP_BAND_UNITS / before.radius
    // Step at the Ring chase's maximum (0.03 rad/substep) so the face
    // can jump into the window by nearly the whole band in one tick.
    session.pointerDown({ ...pointAt(185, -2.5), timestampMs: 0 })
    let swept = 0
    let i = 0
    let contactSweep = 0
    while (contactSweep === 0) {
      i++
      swept += 0.03
      session.pointerMove({
        ...pointAt(185, -2.5 + swept),
        timestampMs: 100 * i,
      })
      runFor(session, 17)
      if (swept >= touchSweep) {
        contactSweep = swept
      }
    }
    expect(contactSweep).toBeLessThan(touchSweep + bandSweep)
    // The whole Ring step that crossed the touch line was wider than the
    // band, yet the squeeze counts only the distance actually past touch:
    // the Ball must not pop on the contact tick.
    expect((contactSweep - touchSweep) * before.radius).toBeLessThan(
      POP_BAND_UNITS,
    )
    expect(session.snapshot.ball.state).toBe('free')
    i++
    swept += 0.03
    session.pointerMove({
      ...pointAt(185, -2.5 + swept),
      timestampMs: 100 * i,
    })
    runFor(session, 17)
    session.pointerUp({ ...pointAt(185, -2.5 + swept), timestampMs: 100 })
    expect(session.snapshot.ball.state).toBe('popped')
  })

  it('backing off a squeeze releases the Ball unharmed', () => {
    const session = new GameSession(squeezeMaze)
    restAtTheLip(session)
    // Grind just to the pin — the face reaches the Ball and the squeeze
    // engages, but stop short of the pop band.
    const toThePin = grindClockwise(session, 1.95)
    expect(toThePin).toBeCloseTo(1.95, 2)
    expect(session.snapshot.ball.state).toBe('free')
    expect(session.snapshot.phase).toBe('running')
    // Back the Paddle off a notch: the squeeze releases at once — the
    // Ring reversed hard enough (SQUEEZE_RESCUE_TURN_RAD) — the seal
    // drops, and the Ball stays at the lip. No pop.
    sweepRing(session, 'outer', -0.05)
    // Let the half-squeeze heal fully before the fresh grind: the
    // released depth can be a whole pop band (about 4.7u) and the heal
    // runs 0.047u/substep (~0.8 s to full), so 600 ms would leave a
    // leftover that makes this assertion read the heal, not the
    // mechanic.
    runFor(session, 1500)
    expect(session.takeEvents().map((event) => event.type)).not.toContain(
      'ballPopped',
    )
    expect(session.snapshot.ball.state).toBe('free')
    expect(session.snapshot.phase).toBe('running')
    // A fresh grind still pops: the depth healed, the mechanic did not.
    const swept = grindClockwise(session, 2.6)
    expect(session.snapshot.ball.state).toBe('popped')
    expect(swept).toBeGreaterThan(0.04)
    expect(swept).toBeLessThan(0.15)
  })

  it("holds a Ball at the Blocker's clockwise lip and pops it at the lip", () => {
    const session = new GameSession(clockwiseSqueezeMaze)
    restAtTheLip(session)
    const before = polarOf(session.snapshot)
    expect(before.polar).toBeLessThan(CW_LIP)

    const { swept, samples } = carryAnticlockwise(session, 'pop')
    expect(session.snapshot.ball.state).toBe('popped')
    expect(session.snapshot.phase).toBe('results')
    expect(session.snapshot.result).toBe('failed')
    // A deliberate carry up to the clockwise lip, then the one-third-of-
    // the-Ball pop band of grinding at the lip.
    expect(swept).toBeGreaterThan(6.4)
    expect(swept).toBeLessThan(7.0)
    // The Ball stayed at the clockwise lip the whole time it was held:
    // it neither tunneled through the ghosted face nor was gripped away
    // along another radius. (It engages inside the hug limit and sits
    // on the lip's face from then on.)
    const heldSamples = samples.filter(
      (sample) => sample.swept > 6.44 && sample.snapshot.ball.state === 'free',
    )
    expect(heldSamples.length).toBeGreaterThan(0)
    for (const sample of heldSamples) {
      const { radius, polar } = polarOf(sample.snapshot)
      expect(Math.abs(wrapToPi(polar - CW_LIP)) * radius).toBeLessThan(
        SQUEEZE_HUG_LIMIT,
      )
    }
    // It popped at the lip, on the clockwise side, not remotely.
    const after = polarOf(session.snapshot)
    const hug = Math.abs(wrapToPi(after.polar - CW_LIP)) * after.radius
    expect(wrapToPi(after.polar - CW_LIP)).toBeGreaterThan(0)
    expect(hug).toBeLessThan(SQUEEZE_HUG_LIMIT)
    expect(after.radius).toBeGreaterThan(180)

    const events = session.takeEvents().map((event) => event.type)
    const pop = events.indexOf('ballPopped')
    const fail = events.indexOf('attemptFailed')
    expect(pop).toBeGreaterThanOrEqual(0)
    expect(fail).toBeGreaterThan(pop)
    runFor(session, FAIL_RESTART_DELAY_MS + 120)
    expect(session.snapshot.phase).toBe('ready')
    expect(session.snapshot.ball.state).toBe('held')
  })

  it("backing off a squeeze at the clockwise lip releases the Ball without a pop", () => {
    const session = new GameSession(clockwiseSqueezeMaze)
    restAtTheLip(session)
    // Carry anticlockwise to the clockwise lip and grind just past the
    // pin, short of the pop band.
    const { swept } = carryAnticlockwise(session, 6.45)
    expect(swept).toBeGreaterThanOrEqual(6.45)
    expect(session.snapshot.ball.state).toBe('free')
    const pinned = polarOf(session.snapshot)
    const pinnedHug = Math.abs(wrapToPi(pinned.polar - CW_LIP)) * pinned.radius
    expect(pinnedHug).toBeLessThan(SQUEEZE_HUG_LIMIT)
    expect(wrapToPi(pinned.polar - CW_LIP)).toBeGreaterThan(0)

    // Back the Ring off hard: the squeeze releases at once, no pop, and
    // gravity pulls the Ball clockwise away from the clockwise lip.
    sweepRing(session, 'outer', 0.4)
    runFor(session, 900)
    expect(session.takeEvents().map((event) => event.type)).not.toContain(
      'ballPopped',
    )
    expect(session.snapshot.ball.state).toBe('free')
    expect(session.snapshot.phase).toBe('running')
    const fallen = polarOf(session.snapshot)
    expect(wrapToPi(fallen.polar - CW_LIP)).toBeGreaterThan(0.3)
    expect(Math.abs(wrapToPi(fallen.polar - CW_LIP)) * fallen.radius).toBeGreaterThan(
      SQUEEZE_HUG_LIMIT,
    )
  })

  it('a squeeze ends when the Ball leaves the lip: no grip, no remote pop', () => {
    const session = new GameSession(clockwiseSqueezeMaze)
    restAtTheLip(session)
    const { swept } = carryAnticlockwise(session, 6.455)
    expect(swept).toBeGreaterThanOrEqual(6.455)

    // A short hesitation still holds the Ball at the lip (the grace).
    runFor(session, 200)
    expect(session.snapshot.ball.state).toBe('free')
    const kept = polarOf(session.snapshot)
    expect(Math.abs(wrapToPi(kept.polar - CW_LIP)) * kept.radius).toBeLessThan(
      SQUEEZE_HUG_LIMIT,
    )

    // The grace runs out: the hold ends and the Ball rolls away from the
    // clockwise lip under normal gravity (the Squeeze no longer owns it).
    const awaySamples = recordFor(session, 900)
    expect(session.takeEvents().map((event) => event.type)).not.toContain(
      'ballPopped',
    )
    expect(session.snapshot.ball.state).toBe('free')
    expect(session.snapshot.phase).toBe('running')
    const away = polarOf(session.snapshot)
    expect(Math.abs(wrapToPi(away.polar - CW_LIP)) * away.radius).toBeGreaterThan(
      SQUEEZE_HUG_LIMIT,
    )
    // No radius pin holds the fallen Ball on its held circle: while it
    // rolls down the right side its radius gives and recovers.
    const radii = awaySamples.map((sample) => polarOf(sample).radius)
    expect(Math.min(...radii)).toBeLessThan(kept.radius - 2)

    // Turning the Ring at the Blocker afterwards does nothing to the far
    // Ball: no squeeze re-engages, no pop fires, no grip returns; it
    // settles normally at the bottom.
    sweepRing(session, 'outer', -0.1)
    runFor(session, 1800)
    expect(session.takeEvents().map((event) => event.type)).not.toContain(
      'ballPopped',
    )
    expect(session.takeEvents().map((event) => event.type)).not.toContain(
      'attemptFailed',
    )
    expect(session.snapshot.ball.state).toBe('free')
    expect(session.snapshot.phase).toBe('running')
    const settled = polarOf(session.snapshot)
    expect(settled.polar).toBeGreaterThan(1.0)
    expect(settled.polar).toBeLessThan(2.2)
    expect(settled.radius).toBeGreaterThan(190)
  })

  it('a Ball resting at a Blocker lip stays put while the Inner Paddle sweeps past', () => {
    const session = new GameSession(createHandmadeMaze())
    tapSpout(session)
    runFor(session, 2400) // rolled down the right side and settled
    const held = polarOf(session.snapshot)
    expect(session.snapshot.ball.state).toBe('free')
    // Resting against the Blocker's counter-clockwise lip, on the Inner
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
    runFor(session, 2400) // Ball held at the Blocker's lip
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
  it('a slow back-off holds the squeeze without adding depth and releases the Ball at the lip', () => {
    const session = new GameSession(squeezeMaze)
    restAtTheLip(session)
    const resting = polarOf(session.snapshot)
    // Mid-grind: the face is grinding into the Ball, but the grind is
    // still short of the one-third-diameter pop band.
    const swept = grindClockwise(session, 1.96)
    expect(swept).toBeGreaterThan(1.95)
    expect(swept).toBeLessThan(1.97)
    expect(session.snapshot.ball.state).toBe('free')

    // Back off slowly — a sub-threshold reversal that must not add pop
    // depth. The retreat is longer than the 0.35 rad hold window, so the
    // face leaves the window and the squeeze releases on its own.
    const { back, popped } = backOffSlowly(session, swept, 0.45)
    expect(back).toBeGreaterThanOrEqual(0.45)
    expect(popped).toBe(false)
    // Let the grace expire and the released Ball settle.
    runFor(session, 900)
    expect(session.takeEvents().map((event) => event.type)).not.toContain(
      'ballPopped',
    )
    expect(session.snapshot.ball.state).toBe('free')
    expect(session.snapshot.phase).toBe('running')
    const released = polarOf(session.snapshot)
    expect(Math.abs(wrapToPi(released.polar - resting.polar))).toBeLessThan(0.05)
    expect(released.radius).toBeGreaterThan(145)
    expect(released.radius).toBeLessThan(175)

    // Let the released depth heal and make a fresh grind: it still pops
    // about one pop band of face travel after re-engaging.
    runFor(session, 1500)
    const regrind = grindClockwise(session, 1.2)
    expect(session.snapshot.ball.state).toBe('popped')
    expect(regrind).toBeGreaterThan(0.4)
    expect(regrind).toBeLessThan(0.52)
  })

  it('a hard back-off from a deep squeeze leaves the Ball resting at the lip', () => {
    const session = new GameSession(squeezeMaze)
    restAtTheLip(session)
    const resting = polarOf(session.snapshot)
    // Grind deep: the face is nearly a third of the way across the
    // Ball, but the grind stays under the pop band.
    const swept = grindClockwise(session, 1.96)
    expect(swept).toBeGreaterThan(1.95)
    expect(swept).toBeLessThan(1.97)
    expect(session.snapshot.ball.state).toBe('free')

    // Pull the Ring back hard: the squeeze releases at once (no pop), and
    // the returning face must pass over the Ball rather than shove it off
    // the lip along the channel.
    sweepRing(session, 'outer', -0.4)
    runFor(session, 900)
    expect(session.takeEvents().map((event) => event.type)).not.toContain(
      'ballPopped',
    )
    expect(session.snapshot.ball.state).toBe('free')
    expect(session.snapshot.phase).toBe('running')
    const after = polarOf(session.snapshot)
    expect(Math.abs(wrapToPi(after.polar - resting.polar))).toBeLessThan(0.05)
    expect(after.radius).toBeGreaterThan(145)
    expect(after.radius).toBeLessThan(175)
  })

  it('a wave of sub-threshold corrections mid-grind neither pops nor unpicks a nearly-full grind', () => {
    const session = new GameSession(squeezeMaze)
    restAtTheLip(session)
    const resting = polarOf(session.snapshot)
    // A nearly-full grind, still under the pop band.
    const swept = grindClockwise(session, 1.96)
    expect(swept).toBeGreaterThan(1.95)
    expect(swept).toBeLessThan(1.97)
    expect(session.snapshot.ball.state).toBe('free')

    // A wave of tiny forward-and-back corrections: each step is below the
    // hard-rescue threshold, and the wave nets to zero, so it must neither
    // accumulate to a pop nor undo the held grind.
    session.pointerDown({
      ...pointAt(185, -2.5 + swept),
      timestampMs: 0,
    })
    for (let cycle = 1; cycle <= 10; cycle++) {
      session.pointerMove({
        ...pointAt(185, -2.5 + swept + 0.005),
        timestampMs: 100 * cycle,
      })
      runFor(session, 17)
      expect(session.snapshot.ball.state).toBe('free')
      session.pointerMove({
        ...pointAt(185, -2.5 + swept),
        timestampMs: 100 * cycle + 50,
      })
      runFor(session, 17)
      expect(session.snapshot.ball.state).toBe('free')
    }
    const held = polarOf(session.snapshot)
    expect(Math.abs(wrapToPi(held.polar - resting.polar))).toBeLessThan(0.05)
    expect(session.takeEvents().map((event) => event.type)).not.toContain(
      'ballPopped',
    )

    // Pushing on deliberately finishes the last tiny stretch of the
    // nearly-full grind and pops: the wave left the accumulated depth
    // intact.
    let extra = 0
    for (let i = 1; extra < 0.3 && session.snapshot.ball.state !== 'popped'; i++) {
      extra += 0.001
      session.pointerMove({
        ...pointAt(185, -2.5 + swept + extra),
        timestampMs: 1000 + 100 * i,
      })
      runFor(session, 17)
    }
    session.pointerUp({
      ...pointAt(185, -2.5 + swept + extra),
      timestampMs: 100,
    })
    expect(session.snapshot.ball.state).toBe('popped')
    expect(extra).toBeGreaterThan(0)
    expect(extra).toBeLessThan(0.01)
  })

  it('holds a Ball at the entry lip face with a stable radius through the grind', () => {
    const session = new GameSession(squeezeMaze)
    restAtTheLip(session)
    const radii: number[] = []
    const hugs: number[] = []
    // Grind clockwise to just under the pop band in fine steps, sampling
    // every tick: the face reaches the resting Ball and pins it at the
    // entry lip through the squeeze.
    session.pointerDown({ ...pointAt(185, -2.5), timestampMs: 0 })
    let swept = 0
    for (let i = 1; swept < 1.96; i++) {
      swept += 0.002
      session.pointerMove({
        ...pointAt(185, -2.5 + swept),
        timestampMs: 100 * i,
      })
      runFor(session, 17)
      expect(session.snapshot.ball.state).toBe('free')
      const { radius, polar } = polarOf(session.snapshot)
      radii.push(radius)
      hugs.push(Math.abs(wrapToPi(polar - ENTRY_LIP)) * radius)
    }
    session.pointerUp({ ...pointAt(185, -2.5 + swept), timestampMs: 100 })
    // The Ball stayed on the entry lip's face (natural contact arc ~9.5u
    // along the arc) the whole grind, and its radius never drifted.
    expect(Math.max(...hugs)).toBeLessThan(SQUEEZE_HUG_LIMIT)
    expect(Math.min(...hugs)).toBeGreaterThan(9)
    expect(Math.max(...hugs)).toBeLessThan(10.5)
    expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(0.5)
  })

  it('restores a ghosted face once the Ball leaves the lip, so it collides again', () => {
    const session = new GameSession(clockwiseSqueezeMaze)
    restAtTheLip(session)
    // A just-engaged anticlockwise squeeze: the face has reached the
    // Ball and is ghosted, with the squeeze still short of the pop band.
    carryAnticlockwise(session, 6.455)
    expect(session.snapshot.ball.state).toBe('free')
    // Let the hesitation grace expire: the squeeze releases, the Ball
    // rolls away from the clockwise lip and settles at the bottom.
    runFor(session, 200)
    runFor(session, 6000)
    const settled = polarOf(session.snapshot)
    expect(session.snapshot.phase).toBe('running')
    expect(
      Math.abs(wrapToPi(settled.polar - CW_LIP)) * settled.radius,
    ).toBeGreaterThan(SQUEEZE_HUG_LIMIT)
    // Control: the settled Ball stays put over 300 ms with no Ring turn.
    runFor(session, 300)
    const before = polarOf(session.snapshot)
    expect(Math.abs(wrapToPi(before.polar - settled.polar))).toBeLessThan(0.02)
    // Turn the Outer Ring so the previously ghosted face sweeps into the
    // Ball at the bottom from its approach side: the restored collision
    // pushes the Ball ahead of the face instead of passing through it.
    const faceAngle = session.snapshot.rings.outer.angle // base angle 0
    const delta = wrapToPi(before.polar - faceAngle)
    sweepRing(session, 'outer', delta + 0.25)
    runFor(session, 1000)
    const after = polarOf(session.snapshot)
    expect(session.snapshot.ball.state).toBe('free')
    expect(session.snapshot.phase).toBe('running')
    expect(wrapToPi(after.polar - before.polar)).toBeGreaterThan(0.15)
  })

  it('a back-heavy wave of sub-threshold corrections leaves the count intact', () => {
    const session = new GameSession(squeezeMaze)
    restAtTheLip(session)
    // Grind mid-band, short of the pop threshold.
    const swept = grindClockwise(session, 1.95)
    expect(swept).toBeGreaterThan(1.94)
    expect(swept).toBeLessThan(1.96)
    expect(session.snapshot.ball.state).toBe('free')

    // A back-heavy correction wave: a small forward peak (+0.015 rad)
    // sets the furthest point, then repeated deeper reversals to
    // -0.024 rad with forward corrections only back to +0.015 rad,
    // ending at the trough. Every step is 0.006 rad/tick, below the
    // hard-rescue threshold, and the wave stays inside the hold window.
    session.pointerDown({
      ...pointAt(185, -2.5 + swept),
      timestampMs: 0,
    })
    let target = swept
    let t = 0
    const moveTo = (goal: number): void => {
      while (Math.abs(goal - target) > 1e-9) {
        const step = Math.max(-0.006, Math.min(0.006, goal - target))
        target += step
        t++
        session.pointerMove({
          ...pointAt(185, -2.5 + target),
          timestampMs: 100 * t,
        })
        runFor(session, 17)
        expect(session.snapshot.ball.state).toBe('free')
      }
    }
    for (let cycle = 0; cycle < 3; cycle++) {
      moveTo(swept + 0.015)
      moveTo(swept - 0.024)
    }
    moveTo(swept + 0.015)
    moveTo(swept - 0.024)
    session.pointerUp({
      ...pointAt(185, -2.5 + target),
      timestampMs: 100,
    })
    expect(session.snapshot.ball.state).toBe('free')
    expect(session.snapshot.phase).toBe('running')

    // Release cleanly (hard back-off), then regrind the same Blocker before
    // the depth has healed: the furthest point (+0.015 rad) is still
    // counted, not the signed dip (-0.024 rad), so the deliberate push
    // pops sooner.
    sweepRing(session, 'outer', -0.03)
    runFor(session, 17)
    expect(session.snapshot.ball.state).toBe('free')
    expect(session.snapshot.phase).toBe('running')
    session.pointerDown({ ...pointAt(185, -2.5), timestampMs: 0 })
    let extra = 0
    for (
      let i = 1;
      extra < 0.5 && session.snapshot.ball.state !== 'popped';
      i++
    ) {
      extra += 0.01
      session.pointerMove({
        ...pointAt(185, -2.5 + extra),
        timestampMs: 100 * i,
      })
      runFor(session, 17)
    }
    session.pointerUp({ ...pointAt(185, -2.5 + extra), timestampMs: 100 })
    expect(session.snapshot.ball.state).toBe('popped')
    expect(extra).toBeGreaterThan(0.035)
    // A signed-back-down count would lose ~0.039 rad here and need ~0.08.
    expect(extra).toBeLessThan(0.07)
  })

})
