import { classifyGesture, SPOUT_HIT_RADIUS, type PointerSample } from './game-session'

/**
 * The first-run coach (ticket #15, spec: "Presentation — Coach: on the
 * first Maze until both gestures have been performed once, two prompts:
 * drag to turn, tap the Spout to drop").
 *
 * The controller is the headless half of the coach: a small state
 * machine over the player's real gestures. It is fed the same stage-
 * coordinate pointer stream the Session gets and classifies each
 * completed gesture with the Session's own tap-versus-drag rule
 * ({@link classifyGesture}), so a step completes exactly when the player
 * has genuinely performed the gesture the game recognises — never on a
 * synthetic shortcut. The 'tap' step completes on a tap inside the
 * Spout's hit area (the release gesture, the same generous target the
 * game releases from); whether that tap actually releases the Ball is
 * the Maze's alignment, not the gesture the coach teaches.
 *
 * The state is per-Attempt: the app creates a controller when the first
 * Maze opens on a device that has not seen the coach yet, and the
 * coach-seen flag is persisted through the ProgressStore when the
 * second gesture lands, so the coach never returns (including after a
 * reload). The DOM half (`coach-screen.ts`) renders the current step's
 * prompt and lets every touch pass through to the play surface.
 */
export type CoachStep = 'drag' | 'tap' | 'done'

/** Observers of the coach's progress: the app persists the flag and
 * re-renders the prompt on step changes. */
export interface CoachCallbacks {
  /** Fired once per step transition, in order: 'tap' then 'done'. */
  onStepChange?: (step: CoachStep) => void
}

export class CoachController {
  #step: CoachStep = 'drag'
  #down: PointerSample | null = null
  readonly #spout: { readonly x: number; readonly y: number }
  readonly #callbacks: CoachCallbacks

  constructor(spout: { readonly x: number; readonly y: number }, callbacks: CoachCallbacks = {}) {
    this.#spout = spout
    this.#callbacks = callbacks
  }

  /** The prompt to show: 'drag' first, 'tap' after a real drag, 'done' after the release tap. */
  get step(): CoachStep {
    return this.#step
  }

  /** A pointer went down, in stage coordinates — the same stream the Session gets. */
  pointerDown(pointer: PointerSample): void {
    if (this.#step === 'done') {
      return
    }
    this.#down = pointer
  }

  /** A pointer went up, in stage coordinates: the gesture completes and is classified. */
  pointerUp(pointer: PointerSample): void {
    const down = this.#down
    this.#down = null
    if (down === null || this.#step === 'done') {
      return
    }
    if (this.#step === 'drag') {
      if (classifyGesture(down, pointer) === 'drag') {
        this.#advance('tap')
      }
      return
    }
    // The 'tap' step: the release gesture is a tap inside the Spout's
    // generous hit area — exactly the target the game releases from.
    const inSpout = Math.hypot(pointer.x - this.#spout.x, pointer.y - this.#spout.y) <= SPOUT_HIT_RADIUS
    if (classifyGesture(down, pointer) === 'tap' && inSpout) {
      this.#advance('done')
    }
  }

  #advance(step: CoachStep): void {
    this.#step = step
    this.#callbacks.onStepChange?.(step)
  }
}
