/**
 * The abstract Maze model (spec: "The Maze model"): two Rings sharing a
 * centre, each with an outer and an inner concentric arc wall pierced by
 * Gates, plus the fixed Spout above the rim.
 *
 * This module is content, not physics: it carries pure geometry only, so the
 * next ticket can hang Matter.js bodies off the same model. The hand-made
 * Maze below is temporary scaffolding for this and the next ticket; the
 * generator replaces it later.
 *
 * Angles are radians, ring-relative: a Gate's on-screen angle is its
 * `angle` plus the owning Ring's angle. The Maze centre is the origin for
 * all radii and for pointer polar angles.
 */

export interface Vec2 {
  readonly x: number
  readonly y: number
}

/** Which Ring: the Inner Ring at the centre, or the Outer Ring at the rim. */
export type RingId = 'inner' | 'outer'

/** An angular opening in a wall. */
export interface GateModel {
  /** Centre of the opening, ring-relative radians in [-π, π). */
  readonly angle: number
  /** Half the angular span of the opening, radians. */
  readonly halfAngle: number
}

/** A concentric arc wall: a radius with Gates cut into it. */
export interface WallModel {
  /** Distance from the Maze centre, in stage units. */
  readonly radius: number
  readonly gates: readonly GateModel[]
}

/** One of the two concentric, independently rotating circular mazes. */
export interface RingModel {
  readonly outerWall: WallModel
  readonly innerWall: WallModel
}

/**
 * One complete puzzle: both Rings and the Spout. The Outer Ring's outer wall
 * is the rim; its Gates are the Entry Gates. The Spout sits fixed above the
 * rim at 12 o'clock and belongs to neither Ring.
 */
export interface MazeModel {
  /** Shared centre of both Rings, in stage units. */
  readonly centre: Vec2
  readonly inner: RingModel
  readonly outer: RingModel
  /** The fixed Spout position above the rim, in stage units. */
  readonly spout: Vec2
}

const gate = (angle: number, halfAngle: number): GateModel => ({ angle, halfAngle })

/**
 * The hand-made Maze: temporary scaffolding for the turnable-Rings and
 * physics tickets. The two middle walls share a Gate angle, so a Transfer
 * Gate exists when both Rings sit at their initial angles.
 */
export function createHandmadeMaze(): MazeModel {
  return deepFreeze({
    centre: { x: 281.25, y: 340 },
    inner: {
      outerWall: {
        radius: 130,
        gates: [gate(Math.PI / 3, 0.22), gate(Math.PI / 2, 0.22), gate(-Math.PI / 2, 0.24)],
      },
      innerWall: {
        radius: 70,
        gates: [gate(0, 0.3)],
      },
    },
    outer: {
      innerWall: {
        radius: 150,
        gates: [gate(Math.PI / 3, 0.24), gate(-Math.PI, 0.22)],
      },
      outerWall: {
        radius: 220,
        gates: [gate(-Math.PI / 2, 0.26), gate(Math.PI / 6, 0.24), gate(Math.PI * (5 / 6), 0.24)],
      },
    },
    // 12 o'clock, 24 stage units above the rim.
    spout: { x: 281.25, y: 96 },
  })
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const property of Object.values(value as Record<string, unknown>)) {
      deepFreeze(property)
    }
    Object.freeze(value)
  }
  return value
}
