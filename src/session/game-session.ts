import type { MazeModel, RingId } from '../content/maze'
import { dayKey } from '../content/day-identity'
import type { Pars } from '../content/pars'
import type { Route } from '../content/solver'
import { wrapToPi } from './geometry'
import { hintReveal, nextHintStepIndex, seatedInChute, stepPassed, type HintProgress } from './hints'
import { HOME_SENSOR_RADIUS, PhysicsWorld, type StepOutcome } from './physics-world'
import { ProgressStore } from './progress'
import { starsFor } from './scoring'
import type { SessionEvent } from './events'
import type { BallRegion, BallState, SessionSnapshot } from './snapshot'

/** Largest pointer movement, in stage units, that still counts as a tap.
 * Exported: thresholds are part of the Session's stage-unit contract so
 * tests can pin the boundaries. On a 360-wide phone (see
 * {@link SPOUT_HIT_RADIUS}) 12 units is about 7 CSS px of allowed
 * sloppiness — a nudge, not a drag. */
export const TAP_MAX_DISTANCE = 12
/** Longest pointer-down-to-up duration, in ms, that still counts as a tap.
 * Exported for boundary tests; 350 ms sits under the ~500 ms long-press of
 * mobile platforms, so holds read as presses, never as taps. */
export const TAP_MAX_DURATION_MS = 350
/** What a completed pointer gesture was, by the Session's own rule
 * (spec: "a tap to be distinguished from a drag by how far it moves and
 * how long it lasts"). Exported: the first-run coach classifies the
 * player's gestures with this same function, so the coach can never
 * call a gesture done that the game would not recognise. */
export type GestureKind = 'tap' | 'drag'
/**
 * Classify a completed gesture (pointer-down through pointer-up, in
 * stage coordinates) as tap or drag: anything that moves further than
 * {@link TAP_MAX_DISTANCE} or lasts longer than {@link TAP_MAX_DURATION_MS}
 * is a drag. Pointer-up exactly on either boundary is still a tap —
 * "a slightly sloppy tap still works".
 */
export function classifyGesture(down: PointerSample, up: PointerSample): GestureKind {
  const moved = Math.hypot(up.x - down.x, up.y - down.y)
  const duration = up.timestampMs - down.timestampMs
  return moved > TAP_MAX_DISTANCE || duration > TAP_MAX_DURATION_MS ? 'drag' : 'tap'
}
/**
 * Radius, in stage units, of the generous tap target around the Spout.
 * Exported: the spec sizes the target in stage units so it behaves
 * identically on every screen, and tests pin the conversion.
 *
 * Conversion to CSS pixels: the stage is 562.5 × 1000 stage units and
 * the presentation scales it uniformly, filling a phone's width. On the
 * narrowest phone the game supports — 320 × 568 CSS px — the scale is
 * about 0.55 CSS px per stage unit and the circular target is about 53
 * CSS px across; on 360 × 640 it is about 59 px and on 390 × 844 about
 * 65 px. All clear the ~48 CSS px minimum (Apple's 44 pt guidance,
 * Material's 48 dp); tests/layout.test.ts pins the conversion from the
 * stylesheet's own paddings.
 */
export const SPOUT_HIT_RADIUS = 48
/** Simulated milliseconds after a failed Attempt before the same Maze
 * restarts from the Spout (spec: "restarts... after about a second").
 * Exported: the presentation times its fail animation to it and tests pin
 * the boundary. The delay runs on fixed ticks: never on wall-clock time.
 * Shared by every fail: a Trap, an expired Timer and a Lost Ball alike. */
export const FAIL_RESTART_DELAY_MS = 1000
/** Hints available per Attempt (spec: "Hints — three per Attempt").
 * Exported: spending them is ticket #10; the counter and its reset on
 * every restart are lifecycle state. */
export const HINTS_PER_ATTEMPT = 3

/**
 * Construction options for a scored Maze. All are optional: a Session
 * built without pars is unscored (the dev fixture), and one without a
 * store keeps no bests.
 */
export interface GameSessionOptions {
  /** The Maze's margined pars (content data — the same object the
   * curated list carries). Null or omitted: the Attempt earns nothing. */
  pars?: Pars | null
  /** The Maze's checked-in solver Route (content data, ADR 0002: the
   * route supplies the Maze's Hints). Null or omitted: Hints still spend
   * and cost, but nothing can be revealed — every played Maze carries
   * one. Never re-solved here: the solver takes seconds per Maze. */
  route?: Route | null
  /** Device persistence, injected (spec: "Storage is accessed through an
   * adapter injected into the Session"); tests use the in-memory
   * adapter's store. */
  progress?: ProgressStore | null
  /** The Maze's storage key (tier:seed); bests are recorded only when a
   * store, a key and pars are all present. */
  mazeKey?: string | null
  /** The Maze's Timer duration in milliseconds (content data: the
   * curated entry's `timerMs`, which the pipeline derives with
   * `timerFor` from the same pars this Session scores against — one
   * source of truth; the Session never recomputes it). Null or omitted:
   * the Maze has no Timer and the countdown never runs. */
  timerMs?: number | null
  /** Whether this Maze is the played set's last, so solving it completes
   * the game (spec: "A completion celebration after the thirtieth Maze").
   * The app — which knows the played set — passes it; the Session turns a
   * solved Attempt on such a Maze into the `gameCompleted` event and the
   * snapshot's `celebratesCompletion` state. Omitted: never celebrated. */
  completesGame?: boolean
  /**
   * The Tier Unlock this Maze's solve would celebrate, when the app
   * opened a boundary Maze whose celebration the device has not seen yet
   * (GLOSSARY: Tier Unlock; ADR 0017). The app computes it — it knows
   * the played set and the store's seen count — and the Session turns a
   * solved Attempt on such a Maze into the `tierUnlocked` event, the
   * snapshot's `tierUnlock` state, and the store's seen count (once per
   * boundary; tracked with the Bests). Null: nothing to celebrate.
   */
  tierUnlock?: { readonly cleared: string; readonly next: string } | null
  /**
   * Which Tier boundary this Maze is, 0-based within the played set
   * (Maze 10 is 0, Maze 20 is 1, …): the count the solve records as seen.
   * Only meaningful alongside `tierUnlock`.
   */
  boundaryCount?: number
  /**
   * The Puzzle of the Day this Attempt plays (ADR 0025), when it is
   * one: its solve records through the store's day path —
   * `recordDaySolve`, keyed `day:NNN` and validated 1…366 — never the
   * plain Tier path, and the Maze's storage key IS its day key. Null
   * (omitted): the Attempt records like any played or Custom Maze.
   * Injected by the app, which knows the collection.
   */
  day?: number
}
/** One 60 Hz simulation tick in milliseconds (the fixed timestep). */
const TICK_STEP_MS = 1000 / 60
/** Two physics substeps per tick keep fast turns from tunnelling walls. */
const SUBSTEPS_PER_TICK = 2
/** Flick velocity cap, radians per second. */
const MAX_FLICK_RAD_PER_S = 5
/** Below this angular speed a flick is treated as a plain stop. */
const FLICK_DEAD_RAD_PER_S = 0.4
/** How recent a drag sample must be to count toward the flick velocity,
 * milliseconds: older samples are stale history, not the gesture the
 * pointer-up ended. */
const FLICK_WINDOW_MS = 90
/** Exponential flick damping per second: v ← v · e^(−FLICK_DAMPING · t). */
const FLICK_DAMPING = 3

/** One sampled (timestamp, ring angle) pair, for the flick velocity. */
interface DragSample {
  timestampMs: number
  angle: number
}

/** The drag chosen at pointer-down: locked to its Ring until pointer-up. */
interface Drag {
  readonly ring: RingId
  /** The previous pointer polar angle, for unwrapping atan2's ±π seam. */
  previousPolar: number
  /** Accumulated pointer turn since pointer-down, radians. */
  turn: number
  /** The Ring's angle at pointer-down, radians. */
  readonly startRingAngle: number
  /** Recent samples, for the flick velocity. */
  readonly samples: DragSample[]
}

/**
 * A pointer sample in stage coordinates with a millisecond timestamp.
 * The presentation converts pixels to stage units; the Session never sees
 * the DOM (spec: "Architecture and seams").
 */
export interface PointerSample {
  readonly x: number
  readonly y: number
  readonly timestampMs: number
}

/**
 * The headless Game Session: every rule of the game as a deterministic
 * state machine. Its input is pointer events (down, move, up in stage
 * coordinates, with timestamps) and frame ticks; its output is an
 * immutable snapshot and an ordered event stream. It imports neither
 * Phaser nor the DOM.
 */
export class GameSession {
  readonly #maze: MazeModel
  readonly #pars: Pars | null
  readonly #route: Route | null
  readonly #progress: ProgressStore | null
  readonly #mazeKey: string | null
  #world: PhysicsWorld
  readonly #angles: { inner: number; outer: number } = { inner: 0, outer: 0 }
  readonly #flick: { inner: number; outer: number } = { inner: 0, outer: 0 }
  #drag: Drag | null = null
  #downSample: PointerSample | null = null
  readonly #events: SessionEvent[] = []
  #snapshot: SessionSnapshot | undefined
  #phase: SessionSnapshot['phase'] = 'ready'
  #result: SessionSnapshot['result'] = null
  #ballState: BallState = 'held'
  #region: BallRegion = 'spout'
  #accumulatorMs = 0
  /** True from the release until the Attempt ends: the clocks run. */
  #attemptLive = false
  /** Solve Time: accumulated fixed-tick milliseconds while the Attempt is live. */
  #solveTimeMs = 0
  /** Rotation: accumulated absolute Ring-angle change while the Attempt is live. */
  #rotation = 0
  /** Hints left in this Attempt; every restart restores the full count. */
  #hintsRemaining = HINTS_PER_ATTEMPT
  /** The index of the route step the showing Hint reveals; null while no
   * Hint is showing (and always null without a Route to reveal from). */
  #activeHintStep: number | null = null
  /** Hints spent in this Attempt so far — the scoring cost. */
  get #hintsUsed(): number {
    return HINTS_PER_ATTEMPT - this.#hintsRemaining
  }
  /** Simulated milliseconds since the Attempt failed, for the restart delay. */
  #failElapsedMs = 0
  /** The Stars awarded at the solve; null until then. */
  #stars: number | null = null
  /** The Maze's Timer duration, injected (content data — the curated
   * entry's `timerMs`, derived once by `timerFor` from the same pars the
   * Session scores against). Null when the Maze has no Timer. */
  readonly #timerDurationMs: number | null
  /** Timer remaining in this Attempt; full until the release, ticking
   * down with the Solve Time clock, reset on every restart. */
  #timerRemainingMs: number | null
  /** Whether this Maze is the played set's last: a solved Attempt on it
   * completes the game (the `gameCompleted` event and the snapshot's
   * `celebratesCompletion`). Injected by the app, which knows the set. */
  readonly #completesGame: boolean
  /** The Tier Unlock this Maze's solve celebrates, or null (GLOSSARY:
   * Tier Unlock) — injected by the app, which knows the boundary and the
   * store's seen count. */
  readonly #tierUnlock: { readonly cleared: string; readonly next: string } | null
  /** Which Tier boundary this Maze is (0-based): the seen count a solve
   * records. Zero when the app passed no Tier Unlock. */
  readonly #boundaryCount: number
  /** The day number this Attempt's day Maze answers (ADR 0025), or null
   * for any other Maze. Non-null means the solve records through
   * `recordDaySolve` — never the plain recordSolve path. */
  readonly #day: number | null

  constructor(maze: MazeModel, options: GameSessionOptions = {}) {
    // Content is frozen data (see the Maze factory); the Session treats it
    // as immutable and shares it into every snapshot.
    this.#maze = maze
    this.#pars = options.pars ?? null
    this.#route = options.route ?? null
    this.#progress = options.progress ?? null
    // A day Maze's storage identity is its day key (ADR 0025): the very
    // key the checked-in pars and Routes are transcribed under, so best
    // reads and the day write name the Maze identically. `day` wins when
    // both are passed — the app passes only one.
    this.#day = options.day ?? null
    this.#mazeKey = this.#day !== null ? dayKey(this.#day) : options.mazeKey ?? null
    this.#timerDurationMs = options.timerMs ?? null
    this.#timerRemainingMs = this.#timerDurationMs
    this.#completesGame = options.completesGame ?? false
    this.#tierUnlock = options.tierUnlock ?? null
    this.#boundaryCount = options.boundaryCount ?? 0
    this.#world = new PhysicsWorld(maze)
  }

  /** A pointer went down, in stage coordinates. */
  pointerDown(pointer: PointerSample): void {
    if (this.#drag !== null) {
      // Single-pointer input for v1: a second touch mid-drag is ignored.
      return
    }
    this.#downSample = pointer
    const ring = this.#ringAt(pointer.x, pointer.y)
    if (ring === null) {
      return
    }
    this.#drag = {
      ring,
      previousPolar: this.#polarAngle(pointer.x, pointer.y),
      turn: 0,
      startRingAngle: this.#angles[ring],
      samples: [{ timestampMs: pointer.timestampMs, angle: this.#angles[ring] }],
    }
    this.#invalidate()
  }

  /** A pointer moved, in stage coordinates. */
  pointerMove(pointer: PointerSample): void {
    const drag = this.#drag
    if (drag === null) {
      return
    }
    // Accumulate each move's shortest angular step so a drag that crosses
    // atan2's ±π seam keeps turning in the same direction, one-to-one.
    const polar = this.#polarAngle(pointer.x, pointer.y)
    drag.turn += wrapToPi(polar - drag.previousPolar)
    drag.previousPolar = polar
    const previousAngle = this.#angles[drag.ring]
    this.#angles[drag.ring] = drag.startRingAngle + drag.turn
    if (this.#attemptLive) {
      this.#rotation += Math.abs(this.#angles[drag.ring] - previousAngle)
    }
    drag.samples.push({ timestampMs: pointer.timestampMs, angle: this.#angles[drag.ring] })
    this.#flick[drag.ring] = 0
    this.#invalidate()
  }

  /** A pointer went up, in stage coordinates. */
  pointerUp(pointer: PointerSample): void {
    const drag = this.#drag
    if (drag !== null) {
      this.#flick[drag.ring] = this.#flickVelocityOf(drag, pointer.timestampMs)
      this.#drag = null
      this.#invalidate()
    }
    const down = this.#downSample
    this.#downSample = null
    if (down === null) {
      return
    }
    if (classifyGesture(down, pointer) === 'drag') {
      return
    }
    this.#tap(pointer.x, pointer.y)
  }

  /**
   * A tap: inside the Spout's hit area it attempts a release — the Ball is
   * released only when an Entry Gate sits beneath the Spout, otherwise the
   * Ball wobbles and stays. A tap anywhere else does nothing to the Ball.
   */
  #tap(x: number, y: number): void {
    if (this.#phase !== 'ready') {
      return
    }
    const spout = this.#maze.spout
    if (Math.hypot(x - spout.x, y - spout.y) > SPOUT_HIT_RADIUS) {
      return
    }
    if (this.#entryGateAligned()) {
      this.#world.releaseBall()
      this.#ballState = 'free'
      this.#region = 'outer'
      this.#phase = 'running'
      this.#attemptLive = true
      this.#events.push({ type: 'released' })
    } else {
      this.#world.wobbleBall()
      this.#events.push({ type: 'wobbled' })
    }
    this.#invalidate()
  }

  /**
   * One frame of simulation. Input accumulates into fixed 60 Hz ticks; each
   * tick advances flick velocities and runs the physics substeps, so the
   * same input sequence always produces the same snapshot sequence.
   */
  tick(dtMs: number): void {
    this.#accumulatorMs += Math.min(dtMs, 250)
    const substepMs = TICK_STEP_MS / SUBSTEPS_PER_TICK
    while (this.#accumulatorMs >= TICK_STEP_MS) {
      this.#accumulatorMs -= TICK_STEP_MS
      for (let sub = 0; sub < SUBSTEPS_PER_TICK; sub++) {
        this.#substep(substepMs)
      }
      if (this.#phase === 'results' && this.#result === 'failed') {
        // The fail-restart delay runs on the same fixed ticks as every
        // other rule: the same input sequence always produces the same
        // restart instant (spec: "restarts the same Maze from the Spout
        // after about a second").
        this.#failElapsedMs += TICK_STEP_MS
        if (this.#failElapsedMs >= FAIL_RESTART_DELAY_MS) {
          this.#resetAttempt()
        }
      }
    }
  }

  /**
   * A failed Attempt restarts the same Maze from the Spout (retries are
   * unlimited). Everything the Attempt gathered — clocks, Hint counter,
   * Ring angles, Ball — resets, and the physics world is rebuilt from the
   * frozen Maze so the restarted session is byte-identical to a fresh one
   * under the same inputs (pinned by a test).
   */
  #resetAttempt(): void {
    this.#world = new PhysicsWorld(this.#maze)
    this.#attemptLive = false
    this.#solveTimeMs = 0
    this.#rotation = 0
    this.#hintsRemaining = HINTS_PER_ATTEMPT
    this.#activeHintStep = null
    this.#failElapsedMs = 0
    this.#phase = 'ready'
    this.#result = null
    this.#stars = null
    this.#ballState = 'held'
    this.#region = 'spout'
    this.#timerRemainingMs = this.#timerDurationMs
    this.#angles.inner = 0
    this.#angles.outer = 0
    this.#flick.inner = 0
    this.#flick.outer = 0
    this.#drag = null
    this.#downSample = null
    this.#accumulatorMs = 0
    this.#invalidate()
  }

  #substep(substepMs: number): void {
    const seconds = substepMs / 1000
    if (this.#attemptLive) {
      // Both clocks run on fixed ticks only: never on wall-clock time.
      // The Timer shares the Solve Time clock's ticks, so the same input
      // sequence expires at the same substep every run.
      this.#solveTimeMs += substepMs
      if (this.#timerRemainingMs !== null) {
        this.#timerRemainingMs -= substepMs
      }
    }
    for (const ring of ['inner', 'outer'] as const) {
      const velocity = this.#flick[ring]
      if (velocity === 0) {
        continue
      }
      const damped = velocity * Math.exp(-FLICK_DAMPING * seconds)
      this.#flick[ring] = Math.abs(damped) < 0.05 ? 0 : damped
      const delta = this.#flick[ring] * seconds
      this.#angles[ring] += delta
      if (this.#attemptLive) {
        this.#rotation += Math.abs(delta)
      }
    }
    this.#world.setRingTargets(this.#angles.inner, this.#angles.outer)
    const outcome = this.#world.step(substepMs)
    this.#observeBall(outcome)
    // Expiry is checked after the Ball's own outcome this substep, so a
    // Ball that reached Home — or a Trap that caught it, or a rim Gate
    // that let it out — in the same substep the clock ran out wins the tie
    // (ADR 0007); the failure the substep observed first stands. An expired
    // Timer fails the Attempt through the same fail path as a Trap or a
    // Lost Ball (spec: "A Trap or an expired Timer fails the Attempt"),
    // sharing its fail animation, its restart delay and the full reset
    // below.
    if (this.#attemptLive && this.#timerRemainingMs !== null && this.#timerRemainingMs <= 0) {
      this.#timerRemainingMs = 0
      this.#failAttempt({ type: 'timerExpired' })
    }
    // A Hint whose Gate (or, for a carry, whose seated Ball) the Ball has
    // now passed stops showing — even without a region event behind it.
    this.#clearPassedHint()
    // Invalidated even while the Ball is held: the Rings still move.
    this.#invalidate()
  }

  /**
   * Region and sensor rules: events fire as the Ball crosses boundaries.
   * Runs only while the Attempt is live: once it has ended — by Trap, by
   * Timer, by a Lost Ball or by Home — the fail window's ticks observe
   * nothing, so a Ball left rolling (a Timer expiry freezes nothing) can
   * neither solve the failed Attempt nor fail it again.
   */
  #observeBall(outcome: StepOutcome): void {
    if (!this.#attemptLive) {
      return
    }
    const { x, y } = this.#world.ball
    const distance = Math.hypot(x - this.#maze.centre.x, y - this.#maze.centre.y)
    // Region thresholds are the two middle walls' centrelines. The Ball's
    // centre is never near one while inside a channel: the Inner Ring's
    // channel tops out at r = 120, the moat holds it around r = 140, and
    // the Outer Ring's channel starts at r = 160. Crossing one of these
    // radii therefore means passing through a Gate in that wall — not
    // drifting across a region boundary.
    const innerBoundary = this.#maze.inner.outerWall.radius
    const moatBoundary = this.#maze.outer.innerWall.radius
    const region: BallRegion =
      distance <= HOME_SENSOR_RADIUS
        ? 'home'
        : distance < innerBoundary
          ? 'inner'
          : distance < moatBoundary
            ? 'moat'
            : 'outer'
    if (region !== this.#region) {
      this.#emitTransition(this.#region, region)
      this.#region = region
    }
    if (outcome.jumped) {
      // The Ball took a Ramp (GLOSSARY: Jump; ADR 0017): a moment in the
      // stream — the Jump's sound cue plays from it. No rule changes:
      // the physics said whether the flight clears the Chasm.
      this.#events.push({ type: 'ballJumped' })
    }
    if (outcome.trapHit) {
      this.#world.swallowBall()
      this.#ballState = 'trapped'
      this.#failAttempt({ type: 'trapEntered' })
    } else if (outcome.popped) {
      // Squeezed too hard (GLOSSARY: Popped; ADR 0024): the Ball gave up
      // between the Paddle and the Blocker. The pop removes it where it
      // stood — the burst animation plays there — and the Attempt fails
      // like any other, restarting the same Maze after the fail delay.
      this.#world.popBall()
      this.#ballState = 'popped'
      this.#failAttempt({ type: 'ballPopped' })
    } else if (outcome.fellOut) {
      // Out of the Maze for good (GLOSSARY: Lost; ADR 0021): the Ball's
      // centre is below the Maze's lowest part. The Ball is left in the
      // world: the Enclosure holds it in view, below the board, for the
      // fail window — the consequence on screen.
      this.#ballState = 'lost'
      this.#failAttempt({ type: 'ballLost' })
    } else if (outcome.homeReached) {
      this.#ballState = 'home'
      this.#phase = 'results'
      this.#result = 'solved'
      this.#attemptLive = false
      this.#activeHintStep = null
      // The award, and the bests it may raise: the clocks are frozen as
      // of this instant, so the pace at this moment IS the award.
      if (this.#pars !== null) {
        this.#stars = starsFor(this.#pars, this.#solveTimeMs, this.#rotation, this.#hintsUsed)
        if (this.#progress !== null && this.#mazeKey !== null && this.#stars !== null) {
          // The day path only: a day solve never writes the Tier path
          // (ADR 0025) — recordDaySolve keys `day:NNN`, validates the
          // day against the collection, and keeps day bests outside the
          // Gallery's lifetime total by construction.
          if (this.#day === null) {
            this.#progress.recordSolve(this.#mazeKey, this.#stars, this.#solveTimeMs)
          } else {
            this.#progress.recordDaySolve(this.#day, this.#stars, this.#solveTimeMs)
          }
        }
      }
      this.#events.push({ type: 'homeReached' }, { type: 'attemptSolved' })
      // A solved Attempt on the played set's last Maze completes the
      // game (spec: "A completion celebration after the thirtieth
      // Maze"): the one-shot moment in the stream, right after the
      // solve, and the results-long state the snapshot carries below.
      if (this.#completesGame) {
        this.#events.push({ type: 'gameCompleted' })
      }
      // A solved Attempt on an uncelebrated Tier boundary celebrates the
      // Tier Unlock (GLOSSARY: Tier Unlock; ADR 0017): the one-shot
      // moment in the stream, and the seen count recorded with the
      // Bests — once per boundary, reset with them.
      if (this.#tierUnlock !== null) {
        this.#events.push({ type: 'tierUnlocked', cleared: this.#tierUnlock.cleared, next: this.#tierUnlock.next })
        this.#progress?.recordTierUnlockSeen(this.#boundaryCount + 1)
      }
    }
  }

  /**
   * The fail path every fail shares (spec: "A Trap or an expired Timer
   * fails the Attempt"; a Lost Ball alike — ADR 0014): the Attempt ends
   * failed, the fail animation's window opens, and the same Maze restarts
   * from the Spout after about a second, everything reset. `firstEvent`
   * names the cause: the Trap's swallow, the Timer's expiry or the Ball
   * falling out of the Maze.
   */
  #failAttempt(firstEvent: SessionEvent): void {
    this.#phase = 'results'
    this.#result = 'failed'
    this.#attemptLive = false
    // The Attempt has ended: no Hint stays on screen (the same rule the
    // solve applies).
    this.#activeHintStep = null
    this.#events.push(firstEvent, { type: 'attemptFailed' })
    this.#invalidate()
  }

  /**
   * Gate and Transfer events follow from which regions the Ball joined.
   * A moat → inner crossing counts as a Transfer only when it happened
   * inside the Inner Gate's span; the region threshold is the wall's
   * centreline, so this guards a crossing that clips the Gate's edge as
   * the Ring turns.
   */
  #emitTransition(from: BallRegion, to: BallRegion): void {
    if (from === 'outer' && to === 'moat') {
      this.#events.push({ type: 'gatePassed' })
    } else if (from === 'moat' && to === 'inner') {
      this.#events.push({ type: 'gatePassed' })
      if (this.#ballInsideInnerGate()) {
        this.#events.push({ type: 'transferPassed' })
      }
    } else if (from === 'moat' && to === 'outer') {
      this.#events.push({ type: 'returnedToOuterRing' })
    } else if (from === 'inner' && to === 'moat') {
      this.#events.push({ type: 'gatePassed' })
    }
  }

  /** True when the Ball's polar sits inside the Inner Ring's Gate span. */
  #ballInsideInnerGate(): boolean {
    const polar = Math.atan2(this.#world.ball.y - this.#maze.centre.y, this.#world.ball.x - this.#maze.centre.x)
    const gate = this.#maze.inner.outerWall.gates[0]
    if (gate === undefined) {
      return false
    }
    // The physical Gate is where the Ring body is, not where the logical
    // target is: the body chases the target at a capped speed.
    return Math.abs(wrapToPi(polar - (gate.angle + this.#world.ringBodyAngle('inner')))) <= gate.halfAngle
  }

  /** The current immutable snapshot. */
  get snapshot(): SessionSnapshot {
    this.#snapshot ??= Object.freeze({
      phase: this.#phase,
      maze: this.#maze,
      rings: Object.freeze({
        inner: Object.freeze({ angle: this.#angles.inner }),
        outer: Object.freeze({ angle: this.#angles.outer }),
      }),
      activeRing: this.#drag?.ring ?? null,
      spoutReady: this.#entryGateAligned(),
      result: this.#result,
      solveTimeMs: this.#solveTimeMs,
      rotation: this.#rotation,
      hintsRemaining: this.#hintsRemaining,
      hint: this.#reveal(),
      hintConfirmationNeeded: this.#progress?.hintConfirmationNeeded() ?? false,
      timerRemainingMs: this.#timerRemainingMs,
      pars: this.#pars,
      starPace: this.#starPace(),
      stars: this.#stars,
      celebratesCompletion: this.#completesGame && this.#phase === 'results' && this.#result === 'solved',
      bestStars: this.#progress?.bestStars(this.#mazeKey ?? '') ?? null,
      bestSolveTimeMs: this.#progress?.bestSolveTimeMs(this.#mazeKey ?? '') ?? null,
      tierUnlock:
        this.#tierUnlock !== null && this.#phase === 'results' && this.#result === 'solved'
          ? Object.freeze({ cleared: this.#tierUnlock.cleared, next: this.#tierUnlock.next })
          : null,
      ball: Object.freeze({
        ...this.#world.ball,
        radius: this.#world.ballRadius,
        state: this.#ballState,
        region: this.#ballRegion(),
      }),
    })
    return this.#snapshot
  }

  /** Drain the event stream: all events since the last call, in order. */
  takeEvents(): readonly SessionEvent[] {
    const drained = Object.freeze(this.#events.splice(0, this.#events.length))
    return drained
  }

  /**
   * Spend one of the Attempt's Hints (spec: "three Hints per Attempt";
   * usable before the release too — the pre-release step is the Entry
   * Gate to align). Each spent Hint costs one Star, to a minimum of one;
   * the counter resets on every restart. Spending fires a hintShown
   * event and shows the reveal: the route's next unpassed step for the
   * Ball's observed progress (null without a Route — the dev fixture —
   * though the Hint is still spent and still costs). The reveal stands
   * until the Ball passes the revealed Gate (or the carry's Ball seats
   * itself), or the Attempt ends, or the Maze restarts.
   */
  useHint(): void {
    if (this.#phase === 'results' || this.#hintsRemaining <= 0) {
      return
    }
    this.#hintsRemaining -= 1
    this.#activeHintStep = this.#route === null ? null : nextHintStepIndex(this.#route, this.#hintProgress())
    this.#events.push({ type: 'hintShown' })
    this.#invalidate()
  }

  /**
   * The presentation's confirmation of the first-Hint cost dialog (spec:
   * "asks for confirmation the first time it is used, explaining the
   * cost"). Records the device's once-ever acknowledgement in the
   * progress store; a no-op without one. Asking is the presentation's
   * sequencing (see the snapshot's hintConfirmationNeeded); the store
   * owns the remembering.
   */
  confirmHintCost(): void {
    this.#progress?.recordHintConfirmation()
    this.#invalidate()
  }

  /** What the Ball has been observed to do, in the Hint logic's terms. */
  #hintProgress(): HintProgress {
    const ball = this.#world.ball
    return {
      released: this.#ballState !== 'held',
      region: this.#ballRegion(),
      seated: seatedInChute(this.#maze, ball.x, ball.y, this.#world.ballRadius),
    }
  }

  /** Stop showing the Hint once its step is passed (see hints.ts). */
  #clearPassedHint(): void {
    if (this.#activeHintStep === null || this.#route === null) {
      return
    }
    const step = this.#route.steps[this.#activeHintStep]
    if (step === undefined || stepPassed(step, this.#hintProgress())) {
      this.#activeHintStep = null
    }
  }

  /** The active Hint's reveal, built fresh so it tracks the Rings and Ball.
   * A step the Ball has already passed never shows: the state variable is
   * cleared on the next tick, but the reveal must be true at any instant. */
  #reveal(): SessionSnapshot['hint'] {
    if (this.#route === null || this.#activeHintStep === null) {
      return null
    }
    const step = this.#route.steps[this.#activeHintStep]
    if (step === undefined || stepPassed(step, this.#hintProgress())) {
      return null
    }
    const ball = this.#world.ball
    return hintReveal(this.#maze, step, this.#angles, this.#hintProgress(), ball.x, ball.y)
  }

  /**
   * Replay (the results summary's button): restart the same Maze from the
   * Spout. Retries are unlimited; nothing about the finished Attempt is
   * kept.
   */
  restart(): void {
    this.#resetAttempt()
  }

  /**
   * The HUD's back button: abandon the Attempt. The same Maze returns to
   * Ready with everything reset; nothing about the abandoned Attempt is
   * saved (spec: "The back button abandons the Attempt"). Returning to
   * the Gallery itself is the gallery ticket's concern.
   */
  abandon(): void {
    this.#resetAttempt()
  }

  /**
   * Hit areas: the touch's radial position decides the Ring. Inside the
   * Inner Ring's outer wall turns the Inner Ring; between that wall and
   * the rim turns the Outer Ring; outside the rim nothing (spec: "Input
   * rules").
   */
  #ringAt(x: number, y: number): RingId | null {
    const radius = Math.hypot(x - this.#maze.centre.x, y - this.#maze.centre.y)
    if (radius <= this.#maze.inner.outerWall.radius) {
      return 'inner'
    }
    if (radius <= this.#maze.outer.outerWall.radius) {
      return 'outer'
    }
    return null
  }

  /** The pointer's polar angle around the Maze centre, radians. */
  #polarAngle(x: number, y: number): number {
    return Math.atan2(y - this.#maze.centre.y, x - this.#maze.centre.x)
  }

  /** Flick velocity from the drag's recent samples, capped and dead-zoned:
   * the angle swept between the oldest sample still inside the flick
   * window and the pointer-up, per second. */
  #flickVelocityOf(drag: Drag, upTimestampMs: number): number {
    const samples = drag.samples
    const last = samples[samples.length - 1]
    if (last === undefined || samples.length < 2) {
      return 0
    }
    // The oldest sample still inside the flick window (samples are
    // chronological, so the first match is it).
    const first = samples.find(
      (sample) => upTimestampMs - sample.timestampMs <= FLICK_WINDOW_MS,
    )
    if (first === undefined) {
      // Every sample is older than the window: the gesture ended, no
      // flick is left.
      return 0
    }
    const seconds = (last.timestampMs - first.timestampMs) / 1000
    if (seconds <= 0) {
      return 0
    }
    const velocity = wrapToPi(last.angle - first.angle) / seconds
    const capped = Math.max(-MAX_FLICK_RAD_PER_S, Math.min(MAX_FLICK_RAD_PER_S, velocity))
    return Math.abs(capped) < FLICK_DEAD_RAD_PER_S ? 0 : capped
  }

  /** True when an Entry Gate of the rim sits beneath the Spout. */
  #entryGateAligned(): boolean {
    const spoutPolar = this.#polarAngle(this.#maze.spout.x, this.#maze.spout.y)
    return this.#maze.outer.outerWall.gates.some(
      (gate) =>
        Math.abs(wrapToPi(spoutPolar - (gate.angle + this.#angles.outer))) <= gate.halfAngle,
    )
  }

  #ballRegion(): BallRegion {
    return this.#ballState === 'held' ? 'spout' : this.#ballState === 'home' ? 'home' : this.#region
  }

  /**
   * The live star-pace (spec: "Live star-pace — the Stars the Attempt
   * would earn if it ended now, after Hints"): the Stars rule applied to
   * the clocks as they stand, so it equals the final Stars whenever the
   * Attempt ends at that moment. Null for an unscored Maze and once a
   * failed Attempt has ended: there is nothing left to earn.
   */
  #starPace(): number | null {
    if (this.#pars === null) {
      return null
    }
    if (this.#result === 'failed') {
      return null
    }
    if (this.#result === 'solved') {
      return this.#stars
    }
    return starsFor(this.#pars, this.#solveTimeMs, this.#rotation, this.#hintsUsed)
  }

  #invalidate(): void {
    this.#snapshot = undefined
  }
}
