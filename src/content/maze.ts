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

/**
 * A radial wall fixed to a Ring: turning the Ring sweeps it through the
 * channel and pushes the Ball around (it acts as a paddle).
 */
export interface PaddleModel {
  /** Ring-relative angle of the wall, radians. */
  readonly angle: number
  /** Radial span, from the wall it hangs on to the wall it reaches. */
  readonly innerRadius: number
  readonly outerRadius: number
}

/**
 * A Trap: an annular sector on a Ring's floor. In the plan view the Trap is
 * a sensor region — when the Ball's centre passes over it, it is swallowed.
 */
export interface TrapModel {
  /** Ring-relative centre angle of the sector, radians. */
  readonly angle: number
  /** Half the angular span of the sector, radians. */
  readonly halfAngle: number
  readonly innerRadius: number
  readonly outerRadius: number
}

/** One of the two concentric, independently rotating circular mazes. */
export interface RingModel {
  readonly outerWall: WallModel
  readonly innerWall: WallModel
  readonly paddles: readonly PaddleModel[]
  readonly traps: readonly TrapModel[]
}

/**
 * A fixed Pocket: two short radial lips that keep the Ball at one position,
 * whatever the Rings are doing. Pockets near the top of a Ring are fixed to
 * the frame (not to a Ring): a Gate can only drop the Ball inward by arriving
 * under a Ball held against a wall, so the holder must stay still while the
 * Gates turn. Angles are absolute (screen) radians.
 */
export interface PocketModel {
  /** Absolute angle of the Pocket's centre, radians. */
  readonly angle: number
  /** Half the angular separation of the two lips, radians. */
  readonly halfAngle: number
  /** Radial span of the lips, from their root to their tip. */
  readonly innerRadius: number
  readonly outerRadius: number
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
  /** Fixed Pockets belonging to no Ring (see {@link PocketModel}). */
  readonly pockets: readonly PocketModel[]
  /** Radius of the fixed hub post at Home, which the Ball rests on. */
  readonly homeRadius: number
  /**
   * The version of the generator that produced this Maze (0 for the
   * hand-made Maze). The same seed, Tier and version always produce the
   * same Maze, and older versions' output never changes (ADR 0002).
   */
  readonly generatorVersion: number
  /** Whether this Maze carries a Timer (a Tier-3 mechanic). */
  readonly hasTimer: boolean
}

const gate = (angle: number, halfAngle: number): GateModel => ({ angle, halfAngle })

/**
 * The hand-made Maze: temporary scaffolding for the turnable-Rings and
 * physics tickets, and the test Maze for the physics spike. The two middle
 * walls share a Gate angle (π/3), so a Transfer Gate exists when both Rings
 * sit at their initial angles; the moat's outer wall also carries a return
 * Gate (ring-relative 0), which hands a misaligned drop back to the Outer
 * Ring once it reaches the moat's bottom. The Paddles sit at 2π/3 (Outer
 * Ring) and 2.2 (Inner Ring).
 */
export function createHandmadeMaze(): MazeModel {
  return deepFreeze({
    centre: { x: 281.25, y: 340 },
    inner: {
      outerWall: {
        radius: 130,
        // Exactly one Gate in the moat's inner wall: the Transfer Gate. A
        // Ball sliding down the moat must never find another way into the
        // Inner Ring, or a misaligned drop could sneak in.
        gates: [gate(Math.PI / 3, 0.22)],
      },
      innerWall: {
        radius: 70,
        gates: [gate(0, 0.3)],
      },
      paddles: [{ angle: 2.2, innerRadius: 74, outerRadius: 126 }],
      traps: [],
    },
    outer: {
      innerWall: {
        radius: 150,
        // The Transfer Gate and the return Gate. Nothing else: the rest of
        // the moat's outer wall is solid, so a misaligned Ball slides all
        // the way to the moat's bottom and waits for the return Gate.
        gates: [gate(Math.PI / 3, 0.24), gate(0, 0.3)],
      },
      outerWall: {
        radius: 220,
        gates: [gate(-Math.PI / 2, 0.26), gate(Math.PI / 6, 0.24), gate(Math.PI * (5 / 6), 0.24)],
      },
      paddles: [{ angle: (2 * Math.PI) / 3, innerRadius: 154, outerRadius: 240 }],
      // A Trap in the Outer Ring's lower-left quadrant, clear of every
      // resting place and carry path the spike uses. The Trap scenario
      // itself runs against a dedicated Trap-only Maze (see the tests).
      traps: [{ angle: 2.7, halfAngle: 0.2, innerRadius: 160, outerRadius: 210 }],
    },
    // 12 o'clock, 24 stage units above the rim.
    spout: { x: 281.25, y: 96 },
    // Fixed holders: the rim Pocket a third of a radian clockwise of 12
    // o'clock — outside the near-top dead zone, where gravity is too flat
    // to move a Ball, and exactly where the entry drop, launched with
    // tangential momentum from the ramped Spout, lands — and the hub
    // Pocket at 12 o'clock around Home (catches the Transfer drop and
    // releases it through the innermost wall's Gate).
    pockets: [
      { angle: -Math.PI / 2 + 0.355, halfAngle: 0.09, innerRadius: 150, outerRadius: 220 },
      { angle: -Math.PI / 2, halfAngle: 0.35, innerRadius: 20, outerRadius: 88 },
    ],
    homeRadius: 20,
    // The hand-made Maze predates the generator (version 0) and carries
    // no Timer (it is the physics spike's test Maze).
    generatorVersion: 0,
    hasTimer: false,
  })
}

/** Recursively freeze content data: shared Maze references cannot be mutated. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const property of Object.values(value as Record<string, unknown>)) {
      deepFreeze(property)
    }
    Object.freeze(value)
  }
  return value
}
