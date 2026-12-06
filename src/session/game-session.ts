import type { MazeModel, RingId } from '../content/maze'
import type { SessionEvent } from './events'
import type { SessionSnapshot } from './snapshot'

/** The drag chosen at pointer-down: locked to its Ring until pointer-up. */
interface Drag {
  readonly ring: RingId
  /** Pointer polar angle at pointer-down, radians. */
  readonly startPolar: number
  /** The Ring's angle at pointer-down, radians. */
  readonly startRingAngle: number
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
  readonly #angles: { inner: number; outer: number } = { inner: 0, outer: 0 }
  #drag: Drag | null = null
  readonly #events: SessionEvent[] = []
  #snapshot: SessionSnapshot | undefined

  constructor(maze: MazeModel) {
    // Content is frozen data (see the Maze factory); the Session treats it
    // as immutable and shares it into every snapshot.
    this.#maze = maze
  }

  /** A pointer went down, in stage coordinates. */
  pointerDown(pointer: PointerSample): void {
    if (this.#drag !== null) {
      // Single-pointer input for v1: a second touch mid-drag is ignored.
      return
    }
    const ring = this.#ringAt(pointer.x, pointer.y)
    if (ring === null) {
      return
    }
    this.#drag = {
      ring,
      startPolar: this.#polarAngle(pointer.x, pointer.y),
      startRingAngle: this.#angles[ring],
    }
    this.#invalidate()
  }

  /** A pointer moved, in stage coordinates. */
  pointerMove(pointer: PointerSample): void {
    const drag = this.#drag
    if (drag === null) {
      return
    }
    const delta = this.#polarAngle(pointer.x, pointer.y) - drag.startPolar
    this.#angles[drag.ring] = drag.startRingAngle + delta
    this.#invalidate()
  }

  /** A pointer went up, in stage coordinates. */
  pointerUp(pointer: PointerSample): void {
    void pointer
    if (this.#drag === null) {
      return
    }
    this.#drag = null
    this.#invalidate()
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
      activeRing: this.#drag?.ring ?? null,
    })
    return this.#snapshot
  }

  /** Drain the event stream: all events since the last call, in order. */
  takeEvents(): readonly SessionEvent[] {
    const drained = Object.freeze(this.#events.splice(0, this.#events.length))
    return drained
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

  #invalidate(): void {
    this.#snapshot = undefined
  }
}
