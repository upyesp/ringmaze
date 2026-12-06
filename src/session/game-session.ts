import type { MazeModel } from '../content/maze'
import type { SessionEvent } from './events'
import type { SessionSnapshot } from './snapshot'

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
  readonly #angles: { inner: number; outer: number } = { inner: 0, outer: 0 }
  #activeRing: 'inner' | 'outer' | null = null
  readonly #events: SessionEvent[] = []
  #snapshot: SessionSnapshot | undefined

  constructor(maze: MazeModel) {
    // Content is frozen data (see the Maze factory); the Session treats it
    // as immutable and shares it into every snapshot.
    this.#maze = maze
  }

  /** A pointer went down, in stage coordinates. */
  pointerDown(pointer: PointerSample): void {
    void pointer
  }

  /** A pointer moved, in stage coordinates. */
  pointerMove(pointer: PointerSample): void {
    void pointer
  }

  /** A pointer went up, in stage coordinates. */
  pointerUp(pointer: PointerSample): void {
    void pointer
  }

  /**
   * One frame of simulation. Ring inertia and physics steps arrive with the
   * physics ticket; for now a tick is a frame with no rules attached.
   */
  tick(dtMs: number): void {
    void dtMs
  }

  /** The current immutable snapshot. */
  get snapshot(): SessionSnapshot {
    this.#snapshot ??= Object.freeze({
      phase: 'ready',
      maze: this.#maze,
      rings: Object.freeze({
        inner: Object.freeze({ angle: this.#angles.inner }),
        outer: Object.freeze({ angle: this.#angles.outer }),
      }),
      activeRing: this.#activeRing,
    })
    return this.#snapshot
  }

  /** Drain the event stream: all events since the last call, in order. */
  takeEvents(): readonly SessionEvent[] {
    const drained = Object.freeze(this.#events.splice(0, this.#events.length))
    return drained
  }
}
