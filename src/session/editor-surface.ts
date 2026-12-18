import { degreeToRadians, type GateEntry } from '../content/maze-file'
import type { EditorDraft, PartRef } from './editor'
import type { EditorFlow } from './editor-flow'

/**
 * The editor surface (ticket #50; spec #41 stories 7–15): the game
 * screen's drag and hit-area vocabulary applied to the editor's
 * parts. A pointer down picks the NEAREST part within reach — the
 * hit-area rule — and the part chosen at pointer-down keeps following
 * the pointer until pointer-up (the drag-lock rule, exactly as a
 * Ring's drag locks in the game). Every move hands the pointer's
 * polar angle to the flow, which hands it to the T8 model, which
 * snaps to whole degrees and re-loads the file — so what a drag
 * leaves behind is always a parse-valid Maze file (ADR 0020: the
 * file is the truth).
 *
 * The surface is DOM-free: points are maze-model stage units — the
 * same coordinates the scene speaks — so the presentation only maps
 * real pointer events into them. It owns no draft: the flow does.
 * The screen reads {@link partPositions} to place each part's marker
 * over the board, and the hit areas use the same geometry — what you
 * can grab is exactly what you can see. The Maze's structural parts
 * ({@link isStructuralPart}) are the exception on both counts: no
 * marker, no grab.
 */

/** A part's on-board position: where its selection ring is drawn
 * (hidden at rest) and where a pointer grabs it. Radius and angle in
 * maze-model units (angle in the model's own radians — 12 o'clock is
 * −π/2). */
export interface PartPosition {
  readonly ref: PartRef
  readonly radius: number
  readonly angle: number
}

/** How close a pointer-down must land to grab a part, in stage units:
 * a fingertip's reach. The nearest part within this radius wins. */
export const EDITOR_HIT_RADIUS = 42

/** The wall a Gate sits on, as its model radius. */
const gateRadius = (draft: EditorDraft, gate: GateEntry): number => {
  const maze = draft.file.maze
  switch (gate.wall) {
    case 'rim':
      return maze.outer.outerWall.radius
    case 'moat-outer':
      return maze.outer.innerWall.radius
    case 'moat-inner':
      return maze.inner.outerWall.radius
    case 'home':
      return maze.inner.innerWall.radius
  }
}

/**
 * Every part of the draft with its on-board position — gates on their
 * walls, paddles mid-lip, blockers matching their pockets (the hub Pocket
 * last, as the loader builds it), traps and jumps on their floors.
 * This is the ONE geometry the markers and the hit areas read.
 */
export function partPositions(draft: EditorDraft): PartPosition[] {
  const content = draft.file.content
  const maze = draft.file.maze
  const positions: PartPosition[] = []
  for (const [index, gate] of content.gates.entries()) {
    positions.push({ ref: { kind: 'gate', index }, radius: gateRadius(draft, gate), angle: degreeToRadians(gate.degree) })
  }
  for (const [index, paddle] of content.paddles.entries()) {
    const model = maze[paddle.ring].paddles[0]
    if (model === undefined) continue
    positions.push({ ref: { kind: 'paddle', index }, radius: (model.innerRadius + model.outerRadius) / 2, angle: degreeToRadians(paddle.degree) })
  }
  // The loader builds pockets as the blockers then the hub Pocket, so
  // blocker i IS pocket i (GLOSSARY: Blocker; maze-file's pocketShape).
  for (const [index, blocker] of content.blockers.entries()) {
    const pocket = maze.pockets[index]
    if (pocket === undefined) continue
    positions.push({ ref: { kind: 'blocker', index }, radius: (pocket.innerRadius + pocket.outerRadius) / 2, angle: degreeToRadians(blocker.degree) })
  }
  if (content.pocket !== undefined) {
    const hub = maze.pockets[maze.pockets.length - 1]
    if (hub !== undefined) {
      positions.push({ ref: { kind: 'pocket', index: 0 }, radius: (hub.innerRadius + hub.outerRadius) / 2, angle: degreeToRadians(content.pocket.degree) })
    }
  }
  for (const [index, trap] of content.traps.entries()) {
    const model = maze.outer.traps[index]
    if (model === undefined) continue
    positions.push({ ref: { kind: 'trap', index }, radius: (model.innerRadius + model.outerRadius) / 2, angle: degreeToRadians(trap.degree) })
  }
  for (const [index, jump] of content.jumps.entries()) {
    const model = maze.jumps?.[index]
    if (model === undefined) continue
    // The grab point is the take-off cliff: where a drag steers from.
    positions.push({ ref: { kind: 'jump', index }, radius: model.floorRadius, angle: degreeToRadians(jump.from) })
  }
  return positions
}

/**
 * The Maze's structural parts: the plumbing every Maze is built on,
 * which the editor offers no editing of — no marker, no grab, no
 * Remove. The Entry Gate (GLOSSARY: the rim Gate at 12 o'clock that
 * admits the Ball from the Spout) and the hub Pocket (the centre
 * Pocket, pinned at 12 o'clock by the language) carry the Maze's
 * identity; a Custom Maze is authored around them, never by moving
 * or deleting them.
 */
export function isStructuralPart(draft: EditorDraft, ref: PartRef): boolean {
  if (ref.kind === 'pocket') {
    return true
  }
  if (ref.kind === 'gate') {
    const gate = draft.file.content.gates[ref.index]
    return gate !== undefined && gate.wall === 'rim' && gate.degree === 0
  }
  return false
}

/** The nearest editable position to a point, with its distance — or
 * null when everything in reach is out of reach. The structural
 * parts never win a pointer: a grab at the Entry Gate or the hub
 * Pocket behaves as open water (the selection clears, nothing
 * drags). */
const nearestPart = (draft: EditorDraft, point: { x: number; y: number }): { position: PartPosition; distance: number } | null => {
  const centre = draft.file.maze.centre
  let best: { position: PartPosition; distance: number } | null = null
  for (const position of partPositions(draft)) {
    if (isStructuralPart(draft, position.ref)) {
      continue
    }
    const px = centre.x + position.radius * Math.cos(position.angle)
    const py = centre.y + position.radius * Math.sin(position.angle)
    const distance = Math.hypot(point.x - px, point.y - py)
    if (distance <= EDITOR_HIT_RADIUS && (best === null || distance < best.distance)) {
      best = { position, distance }
    }
  }
  return best
}

/**
 * The drag controller over one open editor flow. It speaks the game's
 * three-gesture vocabulary — pointerDown/pointerMove/pointerUp with
 * stage points — and never holds state beyond the drag in flight: the
 * draft lives in the flow, the selection with it.
 */
export class EditorSurface {
  readonly #flow: EditorFlow
  /** The drag in flight's part, or null between gestures. */
  #dragging: PartRef | null = null
  /** A refused move's reason (the loader's own words) for the screen
   * to surface inline — the Pocket dragged off 12 o'clock, say. */
  onRefusal: ((reason: string) => void) | null = null

  constructor(flow: EditorFlow) {
    this.#flow = flow
  }

  /** Whether a drag is in flight (the screen skips its rebuild while
   * it is, so the grabbed element never vanishes mid-gesture). */
  get dragging(): boolean {
    return this.#dragging !== null
  }

  /** The drag in flight's part, or null — the screen highlights it. */
  get draggingRef(): PartRef | null {
    return this.#dragging
  }

  /** Pointer down: pick the nearest part within reach — the hit-area
   * rule — selecting it (the Remove button's target) and starting its
   * drag. Open water clears the selection and starts nothing. */
  pointerDown(point: { x: number; y: number }): void {
    this.#dragging = null
    if (this.#flow.state.phase !== 'editing') {
      return
    }
    const hit = nearestPart(this.#flow.state.draft, point)
    const ref = hit?.position.ref ?? null
    this.#flow.select(ref)
    this.#dragging = ref
  }

  /** Pointer move: the locked part follows the pointer's polar angle.
   * A refused move reports through {@link EditorSurface.onRefusal} and
   * the drag continues — the draft is untouched, the finger still
   * holds the part. */
  pointerMove(point: { x: number; y: number }): void {
    if (this.#dragging === null || this.#flow.state.phase !== 'editing') {
      return
    }
    const centre = this.#flow.state.draft.file.maze.centre
    const angle = Math.atan2(point.y - centre.y, point.x - centre.x)
    const mutation = this.#flow.movePart(this.#dragging, angle)
    if (!mutation.ok) {
      this.onRefusal?.(mutation.reason)
    }
  }

  /** Pointer up: the drag ends; the selection stays (a tap was a
   * select, a drag leaves the part selected for Remove). */
  pointerUp(): void {
    this.#dragging = null
  }
}
