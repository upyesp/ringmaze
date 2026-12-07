import type { SessionEvent } from '../session/events'
import type { BallSnapshot } from '../session/snapshot'

/**
 * The audio engine's device seam (spec: "Audio — short sound effects …
 * governed by one toggle"): the headless decisions live in
 * {@link SoundEngine}, the browser's Web Audio synthesis in
 * `createWebAudioBackend`. Injected exactly like the storage adapter and
 * the theme DOM: tests pass a recording stub, the game passes the real
 * device, and every decision stays testable without a real
 * AudioContext.
 */
export interface AudioBackend {
  /**
   * Create and start the underlying context, called from inside a user
   * gesture (browsers refuse to start audio otherwise — spec: "started
   * on the first user gesture").
   */
  unlock(): void
  /** The underlying context's state, 'unavailable' before it exists. */
  contextState(): AudioContextState
  /** Play one short sound effect. */
  play(cue: SoundCue): void
  /** Begin the rolling loop (continuous while the Ball moves quickly). */
  startRolling(): void
  /** Modulate the rolling loop's intensity, clamped 0..1. */
  setRollingIntensity(intensity: number): void
  /** End the rolling loop (the Ball rests, or sound is muted). */
  stopRolling(): void
}

/** The one-shot moments (spec: "release, rolling, passing a Gate, Trap, fail and solve"). */
export type SoundCue = 'release' | 'gate' | 'trap' | 'fail' | 'solve'

/** The underlying context's state ('interrupted' is Safari's, for a context paused by the OS). */
export type AudioContextState = 'running' | 'suspended' | 'closed' | 'interrupted' | 'unavailable'

export interface SoundEngineOptions {
  /** The persisted sound toggle's state (PreferencesStore.sound). Default: on. */
  readonly enabled?: boolean
}

/** The Ball's speed above which the rolling loop plays (stage units/s). */
export const ROLL_START_SPEED = 40
/** The Ball's speed below which the rolling loop stops; the hysteresis
 * gap keeps a Ball hovering at the threshold from flapping the loop. */
export const ROLL_STOP_SPEED = 20
/** The Ball's speed the rolling intensity reads as full (stage units/s). */
export const ROLL_MAX_SPEED = 400

/**
 * The sound toggle's decision point: which Session event plays which
 * cue, when the first gesture unlocks audio, and when the rolling loop
 * runs. Presentation-side only — the Session is untouched; the scene
 * drains its event stream here every frame and hands over the Ball's
 * snapshot.
 *
 * Mapping (spec: six moments). A Transfer crosses a Gate in each Ring
 * within one tick — one perceivable moment, one gate cue: at most one
 * gate cue plays per drain. `trapEntered` names the Trap moment and
 * `attemptFailed` the fail moment (the Timer failure and a Lost Ball —
 * out past the rim, ADR 0014 — have only the latter), so a Trap failure
 * plays its thunk and then the fail sting.
 * `attemptSolved` carries the solve moment; `gameCompleted` adds the
 * celebration's visuals, not a second sound. Reduced motion gates the
 * scene's animations (ADR 0011), never audio — the spec's sound toggle
 * is the only mute.
 */
export class SoundEngine {
  readonly #backend: AudioBackend
  #enabled: boolean
  #unlocked: boolean
  #rolling: boolean

  constructor(backend: AudioBackend, options: SoundEngineOptions = {}) {
    this.#backend = backend
    this.#enabled = options.enabled ?? true
    this.#unlocked = false
    this.#rolling = false
  }

  /** Whether sound is on (the settings sheet reads this). */
  get enabled(): boolean {
    return this.#enabled
  }

  /** Whether a user gesture has unlocked audio yet. */
  get unlocked(): boolean {
    return this.#unlocked
  }

  /** The underlying context's state, 'unavailable' before it exists. */
  contextState(): AudioContextState {
    return this.#backend.contextState()
  }

  /** Whether the rolling loop is playing. */
  get rolling(): boolean {
    return this.#rolling
  }

  /**
   * Flip the persisted toggle's live half. Muting stops the rolling
   * loop at once (spec: "off means no sound at all"); the toggle is
   * persisted separately by the caller (PreferencesStore.setSound).
   */
  setEnabled(on: boolean): void {
    this.#enabled = on
    if (!on) {
      this.#stopRolling()
    }
  }

  /**
   * Unlock audio from inside a user gesture (the composition root wires
   * the document's first pointerdown here; the settings sheet's
   * sound-on click joins too). Before it, nothing plays — a browser
   * would keep a context created earlier suspended and warn about
   * blocked autoplay (spec: "started on the first user gesture"). While
   * sound is off the unlock waits: there is nothing to hear, and the
   * toggle's next click is itself a gesture. Idempotent.
   */
  unlock(): void {
    if (!this.#enabled || this.#unlocked) {
      return
    }
    this.#unlocked = true
    this.#backend.unlock()
  }

  /**
   * Consume one drain of the Session's ordered event stream (the scene
   * drains once per frame) and play the mapped cues in order.
   */
  handleEvents(events: readonly SessionEvent[]): void {
    if (!this.#enabled || !this.#unlocked) {
      return
    }
    let gateCued = false
    for (const event of events) {
      switch (event.type) {
        case 'released':
          this.#backend.play('release')
          break
        case 'gatePassed':
          // Several aligned Gates can cross in one tick (a Transfer):
          // one perceivable moment, one cue (see class doc).
          if (!gateCued) {
            gateCued = true
            this.#backend.play('gate')
          }
          break
        case 'trapEntered':
          this.#backend.play('trap')
          break
        case 'attemptFailed':
          this.#backend.play('fail')
          break
        case 'attemptSolved':
          this.#backend.play('solve')
          break
        default:
          break
      }
    }
  }

  /**
   * One frame of the rolling rule (the scene passes the open Attempt's
   * Ball, or null at the Gallery): the loop plays continuously while the
   * Ball moves quickly and stops when it rests (spec: "rolling is
   * continuous while the Ball moves quickly and stops when it rests").
   * The start/stop speeds differ by a hysteresis gap so a Ball sitting
   * at the threshold cannot flap the loop; the speed in between rides
   * the loop's intensity, so a fall roars and a crawl murmurs. Muted,
   * locked, or a Ball that is not free: the loop is off.
   */
  updateBall(ball: BallSnapshot | null): void {
    const eligible = this.#enabled && this.#unlocked && ball !== null && ball.state === 'free'
    if (!eligible) {
      this.#stopRolling()
      return
    }
    const speed = Math.hypot(ball.vx, ball.vy)
    if (this.#rolling) {
      if (speed <= ROLL_STOP_SPEED) {
        this.#stopRolling()
      } else {
        const intensity = Math.min(1, Math.max(0, (speed - ROLL_STOP_SPEED) / (ROLL_MAX_SPEED - ROLL_STOP_SPEED)))
        this.#backend.setRollingIntensity(intensity)
      }
    } else if (speed >= ROLL_START_SPEED) {
      this.#rolling = true
      this.#backend.startRolling()
    }
  }

  #stopRolling(): void {
    if (!this.#rolling) {
      return
    }
    this.#rolling = false
    this.#backend.stopRolling()
  }
}
