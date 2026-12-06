import type { MazeModel, RingId } from '../content/maze'

/**
 * Attempt phases (spec: "Attempt rules"). The Session starts a Maze in
 * Ready; release, running and results arrive with the physics ticket.
 */
export type Phase = 'gallery' | 'ready' | 'running' | 'results'

/** One Ring's part of the snapshot. Angles are unbounded radians. */
export interface RingSnapshot {
  readonly angle: number
}

/**
 * The Session's full observable state at an instant. Immutable: consumers
 * render it freely but never mutate it.
 */
export interface SessionSnapshot {
  readonly phase: Phase
  /** The Maze model being played (frozen content data). */
  readonly maze: MazeModel
  readonly rings: { readonly inner: RingSnapshot; readonly outer: RingSnapshot }
  /** The Ring chosen by the current drag, or null when no drag is active. */
  readonly activeRing: RingId | null
}
