import { describe, expect, it } from 'vitest'
import { wrapToPi } from '../src/session/geometry'
import { createHandmadeMaze, type MazeModel } from '../src/content/maze'
import { GameSession } from '../src/session/game-session'
import type { SessionSnapshot } from '../src/session/snapshot'
import {
  CX,
  CY,
  TICK_MS,
  dragFlick,
  maze,
  runFor,
  speedOf,
  sweepRing,
  tapSpout,
  turnRingTo,
} from './helpers/drive'

const makeSession = (): GameSession => new GameSession(createHandmadeMaze())

describe('the Ball', () => {
  it('starts held in the Spout', () => {
    const ball = makeSession().snapshot.ball
    expect(ball.state).toBe('held')
    expect(ball.region).toBe('spout')
    // Wedged in the ramped cup at the Spout.
    expect(ball.x).toBeCloseTo(maze.spout.x, 0)
    expect(ball.y).toBeCloseTo(maze.spout.y, 0)
    expect(ball.radius).toBeGreaterThan(0)
  })

  it('has a frozen snapshot that stays put while held', () => {
    const session = makeSession()
    expect(Object.isFrozen(session.snapshot.ball)).toBe(true)
    // The Ball settles down the cup's short ramp; from then on it is still.
    runFor(session, 500)
    const settled = session.snapshot.ball
    expect(settled.state).toBe('held')
    expect(Math.hypot(settled.x - maze.spout.x, settled.y - maze.spout.y)).toBeLessThan(8)
    runFor(session, 500)
    const ball = session.snapshot.ball
    expect(ball.state).toBe('held')
    expect(ball.x).toBeCloseTo(settled.x, 3)
    expect(ball.y).toBeCloseTo(settled.y, 3)
  })
})

describe('release: only with an Entry Gate under the Spout', () => {
  it('releases when the hand-made Maze starts aligned: the Ball falls into the Outer Ring', () => {
    const session = makeSession()
    tapSpout(session)
    expect(session.takeEvents()).toEqual([{ type: 'released' }])
    expect(session.snapshot.phase).toBe('running')
    expect(session.snapshot.ball.state).toBe('free')
  })

  it('wobbles and stays when no Entry Gate is beneath the Spout', () => {
    const session = makeSession()
    // The rim's Entry Gate starts under the Spout; turn it away first.
    turnRingTo(session, 'outer', Math.PI / 6)
    tapSpout(session)
    expect(session.takeEvents()).toEqual([{ type: 'wobbled' }])
    expect(session.snapshot.phase).toBe('ready')
    runFor(session, 400)
    const ball = session.snapshot.ball
    expect(ball.state).toBe('held')
    // The wobble sways it in the cup and it settles back there.
    expect(Math.hypot(ball.x - maze.spout.x, ball.y - maze.spout.y)).toBeLessThan(8)
  })

  it('does not release from a tap elsewhere in the play area', () => {
    const session = makeSession()
    session.pointerDown({ x: CX + 160, y: CY, timestampMs: 0 })
    session.pointerUp({ x: CX + 160, y: CY, timestampMs: 80 })
    expect(session.takeEvents()).toEqual([])
    expect(session.snapshot.phase).toBe('ready')
    expect(session.snapshot.ball.state).toBe('held')
  })

  it('releases after realignment: the wobble never spent the Ball', () => {
    const session = makeSession()
    turnRingTo(session, 'outer', Math.PI / 6)
    tapSpout(session)
    session.takeEvents()
    turnRingTo(session, 'outer', 0)
    tapSpout(session)
    expect(session.takeEvents()).toEqual([{ type: 'released' }])
    expect(session.snapshot.phase).toBe('running')
  })
})

describe('the Ball comes to rest in the Outer Ring (bounded time)', () => {
  const REST_TIMEOUT_MS = 3000

  const releaseAndRun = (): { session: GameSession; settled: SessionSnapshot; restMs: number } => {
    const session = makeSession()
    tapSpout(session)
    const ticks = Math.round(REST_TIMEOUT_MS / TICK_MS)
    for (let i = 0; i < ticks; i++) {
      session.tick(TICK_MS)
      const snapshot = session.snapshot
      if (snapshot.ball.region === 'outer' && speedOf(snapshot) < 5) {
        return { session, settled: snapshot, restMs: (i + 1) * TICK_MS }
      }
    }
    throw new Error(`the Ball never came to rest within ${REST_TIMEOUT_MS} ms`)
  }

  it('rests in the Outer Ring within a bounded time after release', () => {
    const { session, settled, restMs } = releaseAndRun()
    console.info(`rest after release: ${restMs.toFixed(0)} ms`)
    expect(restMs).toBeLessThan(2000)
    expect(session.snapshot.phase).toBe('running')
    expect(settled.ball.region).toBe('outer')
    expect(speedOf(settled)).toBeLessThan(5)
  })

  it('stays at rest: the settled Ball neither drifts nor falls further', () => {
    const { session, settled } = releaseAndRun()
    runFor(session, 1000)
    const settledNow = session.snapshot.ball
    runFor(session, 1000)
    const after = session.snapshot.ball
    expect(after.region).toBe('outer')
    expect(Math.hypot(after.x - settledNow.x, after.y - settledNow.y)).toBeLessThan(4)
    expect(Math.hypot(after.x - settled.ball.x, after.y - settled.ball.y)).toBeLessThan(12)
    expect(speedOf(session.snapshot)).toBeLessThan(5)
  })
})

describe('turning the Ring carries the Ball; a flick continues and damps', () => {
  const ballPolar = (session: GameSession): number =>
    Math.atan2(session.snapshot.ball.y - CY, session.snapshot.ball.x - CX)

  /**
   * Put the Ball at the Outer Ring's bottom resting place: release into the
   * rim Pocket, park the Inner Ring's Gate behind the drop, bring the Outer
   * Ring's Transfer Gate under the held Ball (the Ball drops into the moat
   * and runs to its bottom), then turn the return Gate to the moat's bottom
   * so the Ball falls back into the Outer Ring.
   */
  const releaseToOuterBottom = (maze: MazeModel = createHandmadeMaze()): { session: GameSession; events: string[] } => {
    const session = new GameSession(maze)
    const seen: string[] = []
    // The Pocket sits at -π/2 + 0.355, so the drop position is there too:
    // the Outer Ring's Transfer Gate meets it at -1.5708 + 0.355 - π/3.
    const dropAlignment = -Math.PI / 2 + 0.355 - Math.PI / 3
    tapSpout(session)
    runFor(session, 600)
    // Park the Inner Ring's only Gate behind the drop so the Ball cannot
    // slip into the Inner Ring on its way down. The Inner Paddle now
    // spans the Moat (ADR 0023), so it must also park OUT of the Ball's
    // slide path down the moat's right side: the paddle rides the
    // inner-ring-relative 2.2, so parking the Ring at π - 2.2 puts the
    // tip at 9 o'clock, clear of the slide from the Blocker to the moat's
    // bottom.
    turnRingTo(session, 'inner', Math.PI - 2.2)
    runFor(session, 400)
    turnRingTo(session, 'outer', dropAlignment)
    runFor(session, 2500)
    seen.push(...session.takeEvents().map((event) => event.type))
    // The return Gate (ring-relative 0) comes to the moat's bottom.
    turnRingTo(session, 'outer', Math.PI / 2)
    runFor(session, 3000)
    seen.push(...session.takeEvents().map((event) => event.type))
    return { session, events: seen }
  }

  /**
   * A Trap-free fixture with one rim Gate — the Entry Gate under the
   * Spout — for the two carry tests. The carried Ball rolls back down
   * afterwards, and on the hand-made Maze's rim a Gate reaches the bottom
   * under the resting Ball within the first quarter-turn of the sweep:
   * the Ball slips out past the rim below the Maze's centre, is Lost
   * (ADR 0014) and the Attempt restarts under the test. Sweeping
   * counter-clockwise from π/2, this one Gate stays clear of the bottom
   * until the Paddle has taken the Ball on, and sits in the upper half of
   * the rim when the Ball rolls back — so the Ball stays in play, which
   * is what these two tests are about.
   */
  const carryMaze: MazeModel = {
    ...maze,
    outer: {
      ...maze.outer,
      traps: [],
      outerWall: { ...maze.outer.outerWall, gates: [maze.outer.outerWall.gates[0]!] },
    },
  }

  it('turning the Outer Ring moves the resting Ball around the Ring', () => {
    const { session, events } = releaseToOuterBottom(carryMaze)
    expect(events).toContain('released')
    expect(events).toContain('returnedToOuterRing')
    expect(session.snapshot.ball.region).toBe('outer')
    // The Ball rests at the bottom (polar ≈ +π/2); the Paddle sweeps it up
    // the side of the Ring (it may then roll back to the bottom — what the
    // criterion asks is that turning carried it around).
    const theta0 = ballPolar(session)
    // Sweeping uphill wedges the Ball against the Paddle's leading face,
    // so it is carried with the Ring; it may then roll back downhill.
    // The sweep is long enough that the Paddle, 2π/3 uphill of the Ball,
    // reaches it and then carries it over the top and down the far side.
    sweepRing(session, 'outer', -7)
    let maxExcursion = 0
    for (let i = 0; i < 300; i++) {
      session.tick(TICK_MS)
      maxExcursion = Math.max(maxExcursion, Math.abs(wrapToPi(ballPolar(session) - theta0)))
    }
    expect(maxExcursion).toBeGreaterThan(1.0)
    // Whether the Ball is still in play after this violent sweep is not
    // asserted: the carry is designed to take it over the top, where the
    // fixture's one rim Gate (the Entry Gate) sits, and whether it slips
    // out on the way past is a millimetre question that platform physics
    // answers differently (ubuntu: Lost at 1.26×10⁻³ rad of drift where
    // macOS stays in — issue #33). The carry is the contract; the
    // survival rules have their own tests (ADR 0014).
  })

  it('a flick keeps the Ring turning after pointer-up and damps out', () => {
    // No Ball interaction is needed: with the Ball still held, the test
    // isolates the flick's persistence and damping.
    const session = makeSession()
    dragFlick(session, 'outer', 3.4)
    for (let i = 0; i < 5; i++) {
      session.tick(TICK_MS)
    }
    const afterFiveTicks = session.snapshot.rings.outer.angle
    for (let i = 0; i < 20; i++) {
      session.tick(TICK_MS)
    }
    const afterTwentyTicks = session.snapshot.rings.outer.angle
    // Still turning a quarter-second after the pointer lifted...
    expect(afterTwentyTicks).toBeGreaterThan(afterFiveTicks + 0.3)
    // ...and it settles: the angle stops changing entirely.
    runFor(session, 3000)
    const settledAngle = session.snapshot.rings.outer.angle
    session.tick(TICK_MS)
    session.tick(TICK_MS)
    expect(session.snapshot.rings.outer.angle).toBe(settledAngle)
  })

  it('the flick carries the Ball with it before damping out', () => {
    // Trap-free fixture (see carryMaze): a Trap is a sensor riding the
    // carried Ring, not a body, so removing it changes nothing about the
    // trajectory — but the violent flick's resting position is
    // ULP-sensitive (cross-platform libm drift, the same 2-ULP effect that
    // hit the pars pins in tests/content-played.test.ts), and on
    // ubuntu-latest/node 22 the Ball's drift perturbed path crossed the
    // fixture's Trap sector, resetting the Attempt mid-test (CI run
    // 47715130070). The Trap contract has its own dedicated test below.
    const { session } = releaseToOuterBottom(carryMaze)
    const theta0 = ballPolar(session)
    // Flicking uphill from the bottom wedges the Ball against the Paddle's
    // leading face; the Ring's inertia carries it a long way.
    dragFlick(session, 'outer', -5)
    let maxExcursion = 0
    for (let i = 0; i < 300; i++) {
      session.tick(TICK_MS)
      maxExcursion = Math.max(maxExcursion, Math.abs(wrapToPi(ballPolar(session) - theta0)))
    }
    // The carry: the whole excursion happens after pointer-up, so it is
    // the flick's momentum that carried the Ball (it plateaus near 2.9
    // rad — the Ring's architecture, not luck — far above the 1.0 bar).
    expect(maxExcursion).toBeGreaterThan(1.0)
    // What is pinned is the excursion, not the ending: after a spin this
    // violent the Ball's resting place (and whether it has left through
    // a Gate) is not a portable invariant — see the sweep above.
  })
})

/**
 * Turn a Ring by an exact signed sweep, taking the long way when asked
 * (unlike turnRingTo, which always takes the short way round): see
 * tests/helpers/drive.ts, which owns this and the other drivers.
 */

describe('the Transfer Gate and the moat', () => {
  const DROP_ALIGNMENT = -Math.PI / 2 + 0.355 - Math.PI / 3

  const releaseIntoPocket = (): GameSession => {
    const session = makeSession()
    tapSpout(session)
    runFor(session, 600)
    return session
  }

  it('passes into the Inner Ring only when a Gate in each Ring is aligned at the drop position', () => {
    const session = releaseIntoPocket()
    // Align the Inner Ring first so its Gate is waiting when the Outer
    // Ring's Gate sweeps under the held Ball.
    turnRingTo(session, 'inner', DROP_ALIGNMENT)
    runFor(session, 1600)
    turnRingTo(session, 'outer', DROP_ALIGNMENT)
    let entered = false
    let elapsed = 0
    while (elapsed < 4000 && !entered) {
      session.tick(TICK_MS)
      elapsed += TICK_MS
      entered = session.snapshot.ball.region === 'inner'
    }
    expect(entered).toBe(true)
    const events = session.takeEvents().map((event) => event.type)
    expect(events).toContain('gatePassed')
    expect(events).toContain('transferPassed')
    expect(session.snapshot.ball.region).toBe('inner')
  })

  it('does not pass into the Inner Ring when only the Outer Gate is aligned', () => {
    const session = releaseIntoPocket()
    // The Inner Ring's only Gate sits behind the drop: the Ball falls into
    // the moat and must stay there, unpocketed and untransferred.
    turnRingTo(session, 'inner', Math.PI)
    turnRingTo(session, 'outer', DROP_ALIGNMENT)
    runFor(session, 3000)
    const events = session.takeEvents().map((event) => event.type)
    expect(events).toContain('gatePassed')
    expect(events).not.toContain('transferPassed')
    expect(session.snapshot.ball.region).toBe('moat')
  })

  for (const misalignment of [-2.54, -2.74, -2.94]) {
    it(`returns a misaligned drop (inner Gate off by ${misalignment}) to the Outer Ring, never lost or stuck`, () => {
      const session = releaseIntoPocket()
      turnRingTo(session, 'inner', DROP_ALIGNMENT + misalignment)
      runFor(session, 1600)
      turnRingTo(session, 'outer', DROP_ALIGNMENT)
      let dropped = false
      let elapsed = 0
      while (elapsed < 3000 && !dropped) {
        session.tick(TICK_MS)
        elapsed += TICK_MS
        dropped = session.takeEvents().some((event) => event.type === 'gatePassed')
      }
      expect(dropped).toBe(true)
      // With no Inner Gate on its path the Ball runs to the moat's bottom
      // and waits there, pressed against the moat's outer wall.
      runFor(session, 2500)
      expect(session.snapshot.ball.region).toBe('moat')
      // Bring the return Gate (ring-relative 0) to the bottom.
      turnRingTo(session, 'outer', Math.PI / 2)
      let returned = false
      elapsed = 0
      while (elapsed < 3000 && !returned) {
        session.tick(TICK_MS)
        elapsed += TICK_MS
        returned = session.takeEvents().some((event) => event.type === 'returnedToOuterRing')
      }
      expect(returned).toBe(true)
      runFor(session, 1000)
      expect(session.snapshot.ball.region).toBe('outer')
      expect(session.snapshot.ball.state).not.toBe('trapped')
    })
  }
})

describe('reaching Home', () => {
  it('reaches Home from the Inner Ring through the Gate of the innermost wall', () => {
    const session = makeSession()
    const DROP_ALIGNMENT = -Math.PI / 2 + 0.355 - Math.PI / 3
    tapSpout(session)
    runFor(session, 600)
    turnRingTo(session, 'inner', DROP_ALIGNMENT)
    turnRingTo(session, 'outer', DROP_ALIGNMENT)
    runFor(session, 3000)
    expect(session.snapshot.ball.region).toBe('inner')
    // The Ball stops against the Inner Paddle (it blocks the channel just
    // downhill of the Transfer Gate). Sweep the Paddle counter-clockwise
    // to carry the Ball up the right side into the hub Pocket at the top,
    // away from the Inner Ring's Gate (ring-relative 0), which arrives
    // under the Ball once the Inner Ring sits at -π/2.
    sweepRing(session, 'inner', -1.508)
    runFor(session, 800)
    turnRingTo(session, 'inner', -Math.PI / 2)
    let home = false
    let elapsed = 0
    while (elapsed < 4000 && !home) {
      session.tick(TICK_MS)
      elapsed += TICK_MS
      home = session.snapshot.ball.state === 'home'
    }
    expect(home).toBe(true)
    const events = session.takeEvents().map((event) => event.type)
    expect(events).toContain('homeReached')
    expect(events).toContain('attemptSolved')
    expect(session.snapshot.phase).toBe('results')
    expect(session.snapshot.result).toBe('solved')
    expect(session.snapshot.ball.region).toBe('home')
  })
})

describe('determinism and cost', () => {
  /** A busy scripted Attempt: release, a drop into the moat, two flicks. */
  const playScript = (): { snapshots: string[]; events: string[] } => {
    const session = makeSession()
    const snapshots: string[] = []
    const events: string[] = []
    const recordFor = (ms: number): void => {
      const ticks = Math.round(ms / TICK_MS)
      for (let i = 0; i < ticks; i++) {
        session.tick(TICK_MS)
        snapshots.push(JSON.stringify(session.snapshot))
        events.push(...session.takeEvents().map((event) => event.type))
      }
    }
    tapSpout(session)
    recordFor(600)
    turnRingTo(session, 'inner', Math.PI)
    recordFor(400)
    const dropAlignment = -Math.PI / 2 + 0.355 - Math.PI / 3
    turnRingTo(session, 'outer', dropAlignment)
    recordFor(1500)
    dragFlick(session, 'outer', -2.5)
    recordFor(1500)
    dragFlick(session, 'inner', 2.2)
    recordFor(1000)
    return { snapshots, events }
  }

  it('the same inputs produce the same snapshot sequence', () => {
    const first = playScript()
    const second = playScript()
    expect(first.snapshots.length).toBeGreaterThan(0)
    expect(second.snapshots).toEqual(first.snapshots)
    expect(second.events).toEqual(first.events)
  })

  it('a headless step costs single-digit milliseconds', () => {
    const session = makeSession()
    tapSpout(session)
    runFor(session, 800)
    // Put both Rings in motion so the world rebuilds and carries the Ball.
    dragFlick(session, 'inner', 3.4)
    dragFlick(session, 'outer', -5)
    for (let i = 0; i < 10; i++) {
      session.tick(TICK_MS)
    }
    const ticks = 600
    const stepMs: number[] = []
    for (let i = 0; i < ticks; i++) {
      const stepStartMs = performance.now()
      session.tick(TICK_MS)
      stepMs.push(performance.now() - stepStartMs)
    }
    const sorted = [...stepMs].sort((a, b) => a - b)
    const at = (fraction: number): number =>
      sorted[Math.min(Math.floor(ticks * fraction), sorted.length - 1)] as number
    const medianMs = at(0.5)
    const p95Ms = at(0.95)
    const slowestMs = at(1)
    console.info(
      `headless step: ${medianMs.toFixed(3)} ms median, ${p95Ms.toFixed(3)} ms p95, ${slowestMs.toFixed(3)} ms slowest (${ticks} ticks)`,
    )
    // The step itself costs ~0.4 ms locally (slowest ~0.6). The old pin —
    // a mean under 2 ms — sat inside shared-runner noise and failed CI
    // twice in one day on comment-only diffs (2.09 and 2.25 ms means;
    // issue #30). Percentiles shrug off a few scheduler hiccups, and the
    // ceilings keep the spike's contract: a regression that multiplies
    // the real cost several-fold blows well past them (a step near the
    // 16.7 ms frame budget fails 4× over).
    expect(medianMs).toBeLessThan(4)
    expect(p95Ms).toBeLessThan(8)
  })
})

describe('the Trap', () => {
  it('swallows the Ball when it passes over it, reported as TrapEntered', () => {
    // A Trap-only variant: no fixed Pockets, so the entry Ball rolls
    // freely down the Outer Ring's channel and crosses this Trap on its
    // way. Parked on that path: the Ball sweeps down the channel and
    // flies out of it at the rim Gate at π/6 — past the rim below the
    // Maze's centre it would be Lost (ADR 0014) — so the Trap covers the
    // channel just counter-clockwise of that Gate, and catches the Ball
    // first.
    const maze = {
      ...createHandmadeMaze(),
      pockets: [],
      outer: {
        ...createHandmadeMaze().outer,
        traps: [{ angle: 0.3, halfAngle: 0.2, innerRadius: 156, outerRadius: 218 }],
      },
    }
    const session = new GameSession(maze)
    tapSpout(session)
    let trapped = false
    let elapsed = 0
    while (elapsed < 5000 && !trapped) {
      session.tick(TICK_MS)
      elapsed += TICK_MS
      trapped = session.snapshot.ball.state === 'trapped'
    }
    expect(trapped).toBe(true)
    const events = session.takeEvents().map((event) => event.type)
    expect(events).toContain('trapEntered')
    expect(events).toContain('attemptFailed')
    expect(session.snapshot.phase).toBe('results')
    expect(session.snapshot.result).toBe('failed')
  })
})
