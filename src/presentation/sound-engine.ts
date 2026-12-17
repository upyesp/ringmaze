import type { SessionEvent } from '../session/events'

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
}

/** The one-shot moments: the Ball's release, passing a Gate, a Trap, a
 * Jump, a pop, a fail and a solve. The Ball's motion between them is
 * silent — there is no rolling loop. */
export type SoundCue = 'release' | 'gate' | 'trap' | 'jump' | 'pop' | 'fail' | 'solve'

/** The underlying context's state ('interrupted' is Safari's, for a context paused by the OS). */
export type AudioContextState = 'running' | 'suspended' | 'closed' | 'interrupted' | 'unavailable'

export interface SoundEngineOptions {
  /** The persisted sound toggle's state (PreferencesStore.sound). Default: on. */
  readonly enabled?: boolean
}

/**
 * The sound toggle's decision point: which Session event plays which
 * cue, and when the first gesture unlocks audio. Presentation-side
 * only — the Session is untouched; the scene drains its event stream
 * here every frame.
 *
 * Mapping. A Transfer crosses a Gate in each Ring within one tick —
 * one perceivable moment, one gate cue: at most one gate cue plays per
 * drain. `trapEntered` names the Trap moment and `attemptFailed` the
 * fail moment (the Timer failure and a Lost Ball — out of the Maze,
 * below the board, ADR 0021 — have only the latter), so a Trap failure plays its thunk
 * and then the fail sting. `attemptSolved` carries the solve moment;
 * `gameCompleted` adds the celebration's visuals, not a second sound.
 * Reduced motion gates the scene's animations (ADR 0011), never audio
 * — the spec's sound toggle is the only mute.
 */
export class SoundEngine {
  readonly #backend: AudioBackend
  #enabled: boolean
  #unlocked: boolean

  constructor(backend: AudioBackend, options: SoundEngineOptions = {}) {
    this.#backend = backend
    this.#enabled = options.enabled ?? true
    this.#unlocked = false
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

  /**
   * Flip the persisted toggle's live half: while off, nothing plays
   * (spec: "off means no sound at all"). The toggle is persisted
   * separately by the caller (PreferencesStore.setSound).
   */
  setEnabled(on: boolean): void {
    this.#enabled = on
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
        case 'ballPopped':
          // The pop's own cue (GLOSSARY: Popped; ADR 0024): the burst is
          // the moment, the fail sting follows with `attemptFailed`.
          this.#backend.play('pop')
          break
        case 'ballJumped':
          this.#backend.play('jump')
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
}
