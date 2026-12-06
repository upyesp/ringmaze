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

export type AudioContextState = 'running' | 'suspended' | 'closed' | 'unavailable'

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
 * `attemptFailed` the fail moment (the Timer failure has only the
 * latter), so a Trap failure plays its thunk and then the fail sting.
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

  /** Stub until the gesture-unlock slice. */
  unlock(): void {
    this.#unlocked = true
  }

  /**
   * Consume one drain of the Session's ordered event stream (the scene
   * drains once per frame) and play the mapped cues in order.
   */
  handleEvents(events: readonly SessionEvent[]): void {
    if (!this.#enabled) {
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

  /** Stub until the rolling slice. */
  updateBall(_ball: BallSnapshot | null): void {}

  #stopRolling(): void {
    this.#rolling = false
  }
}
