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

import { TAU } from '../session/geometry'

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

/**
 * A Jump: a fixed Ramp beside a fixed Chasm in a channel floor's lower
 * reach (GLOSSARY: Ramp, Chasm, Jump; ADR 0017). The pair belongs to no
 * Ring and never turns — its angles are absolute, like a Pocket's. The
 * floor under both (the channel's wall face at `floorRadius`) is replaced
 * by fixed floor pieces, so the Chasm is a real hole: the Ball that rolls
 * into it falls through, and the Ramp beside it is a rising arc that
 * flings a fast Ball across. The Ball travels `rampStart` → `rampEnd` →
 * `chasmEnd` (the carry's direction decides which way the angles run),
 * climbing the Ramp (whose surface rises `rise` units inward) and leaving
 * its top edge — the cliff — airborne over the gap.
 */
export interface JumpModel {
  /** Absolute angle of the Ramp's base, where its surface meets the floor. */
  readonly rampStart: number
  /** Absolute angle of the Ramp's top edge — the cliff it launches from. */
  readonly rampEnd: number
  /** Absolute angle where the floor resumes past the Chasm. */
  readonly chasmEnd: number
  /** How far the Ramp's surface rises inward from the floor, stage units. */
  readonly rise: number
  /** The radius of the channel floor the pair sits in, stage units. */
  readonly floorRadius: number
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
   * The version of the content recipe that produced this Maze: a Maze
   * file carries the Maze-file language version that parsed it (the
   * loader's {@link MAZE_FILE_VERSION}); a generated Maze carries its
   * generator version (0 for the hand-made Maze). The same version,
   * seed and Tier always produce the same Maze, and older versions'
   * output never changes (ADR 0002); the field name is contentVersion
   * since Maze files are the definitive content (ADR 0020).
   */
  readonly contentVersion: number
  /** Whether this Maze carries a Timer (a Tier-3 mechanic). */
  readonly hasTimer: boolean
  /**
   * How gravity pulls the Ball (GLOSSARY: Black Hole). Absent means the
   * launch rule: down the screen. `'radial'` is the Black Hole Tier's
   * constant pull toward the Maze's centre, the same strength as the
   * vertical pull (ADR 0018). Optional, so the shipped versions' models
   * stay byte-identical (ADR 0002).
   */
  readonly gravityMode?: 'radial'
  /**
   * The Maze's fixed Ramp/Chasm pairs (GLOSSARY: Jump; ADR 0017). Absent
   * means none. Optional, so the shipped versions' models stay
   * byte-identical (ADR 0002).
   */
  readonly jumps?: readonly JumpModel[]
}

/**
 * The fixed gap sizes (ADR 0015, amended 2026-12-10), in stage units of
 * arc: each wall's Gates are cut at a small fixed band — the same band
 * for every Gate on the wall — so gaps no longer grow with their ring.
 *
 * {@link GAP_SIZE_MIN_UNITS}–{@link GAP_SIZE_MAX_UNITS} is the home
 * wall's own Gate size (version 1's home draw, 0.26–0.32 rad at radius
 * 70), the size the product owner picked as good, and the reference for
 * every other wall. The rim Gates are cut at their own band
 * ({@link RIM_GAP_SIZE_MIN_UNITS}–{@link RIM_GAP_SIZE_MAX_UNITS}): the
 * kicked entry drop's measured floor, above what a smaller Gate could
 * let through. The moat wall and its Transfer Gates keep version 1's
 * coupled ranges — one passage whose per-Gate variance the aligned
 * drop needs.
 */
export const GAP_SIZE_MIN_UNITS = 36.4
export const GAP_SIZE_MAX_UNITS = 44.8
export const RIM_GAP_SIZE_MIN_UNITS = 79.2
export const RIM_GAP_SIZE_MAX_UNITS = 88

/**
 * The narrowest opening a Maze may show (ADR 0015). Every wall's Gates
 * and merged openings must span at least this many stage units of arc
 * at the wall's radius, so no gap in a wall is ever too small for a
 * player to see. Beneath the fixed gap size ({@link GAP_SIZE_MIN_UNITS})
 * this floor is the safety net: it binds the Transfer Gates (which the
 * moat invariant keeps narrower than their host Gate), any merged
 * opening of overlapping Gates, and every future generator version.
 *
 * The size comes from Traps 6: its rim's only visible opening measured
 * 4.1688 units (a rendering hairline), and 4 × 4.1688 = 16.6753, rounded
 * up to 16.68. The v1 generator's Gate ranges cannot produce a smaller
 * opening; this floor pins that for every future version too.
 */
export const MIN_GAP_UNITS = 16.68

/** One arc piece of a wall: the wall between two of its openings. */
export interface WallArc {
  /** Start angle, radians, raw (unwrapped, as the model's angles sum). */
  readonly start: number
  /** Angular span, radians in (0, 2π). */
  readonly span: number
}

/** A stretch of angle, `start` < `end`, raw radians (unwrapped). */
export interface AngularSpan {
  readonly start: number
  readonly end: number
}

/** Unwrap `value` into [lo, lo + 2π). */const unwrapInto = (value: number, lo: number): number => {
  let v = value
  while (v < lo) {
    v += TAU
  }
  while (v >= lo + TAU) {
    v -= TAU
  }
  return v
}

/** True when the raw angle `value` lies in the span (start < end, raw). */
const inSpan = (value: number, span: AngularSpan): boolean => value >= span.start && value <= span.end

/**
 * The parts of the raw arc [start, start + span] that fall outside every
 * band (the fixed features that replace the wall there — a Jump's fixed
 * floor band). One rule for the physics world and the play scene and the
 * previews, like {@link wallArcs}: what is drawn is what the Ball
 * collides with. The bands are expected small and disjoint; each of a
 * band's edges is unwrapped into the arc's own coordinate line, and any
 * piece of arc inside a band contributes nothing.
 */
export function arcMinusBands(start: number, span: number, bands: readonly AngularSpan[]): AngularSpan[] {
  if (bands.length === 0) {
    return [{ start, end: start + span }]
  }
  const end = start + span
  const cuts = new Set<number>([start, end])
  for (const band of bands) {
    for (const edge of [band.start, band.end]) {
      const value = unwrapInto(edge, start)
      if (value > start && value < end) {
        cuts.add(value)
      }
    }
  }
  const sorted = [...cuts].sort((a, b) => a - b)
  const pieces: AngularSpan[] = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const from = sorted[i]!
    const to = sorted[i + 1]!
    const mid = (from + to) / 2
    const inside = bands.some((band) => {
      const bandStart = unwrapInto(band.start, start)
      return inSpan(mid, { start: bandStart, end: bandStart + (band.end - band.start) })
    })
    if (!inside && to > from) {
      pieces.push({ start: from, end: to })
    }
  }
  return pieces
}

/**
 * A wall's arc pieces with the given bands cut out (the same reading
 * {@link arcMinusBands} makes, applied to {@link wallArcs}). The physics
 * world builds its chord pieces from this; the play scene and the
 * previews draw from it; a fixed feature a player can see is floor the
 * Ball can use (or a hole it falls through).
 */
export function wallArcsMinusBands(
  gates: readonly GateModel[],
  bands: readonly AngularSpan[],
): readonly AngularSpan[] {
  return wallArcs(gates).flatMap((arc) => arcMinusBands(arc.start, arc.span, bands))
}

/**
 * Which Ring's Channel (GLOSSARY: Channel) holds this radius: `'outer'`
 * between the Outer Ring's two Walls, `'inner'` between the Inner Ring's,
 * `null` outside both — the Moat, the Hub disc and everything beyond the
 * Rim belong to no Ring. Pure geometry on the model, so the play scene
 * and the preview markup read the same answer (ADR 0019: each Ring's
 * floor wears its own colour, and the Jumps' fixed floor must wear the
 * colour of the Channel it bridges).
 */
export function ringAtRadius(maze: MazeModel, radius: number): RingId | null {
  if (radius >= maze.outer.innerWall.radius && radius <= maze.outer.outerWall.radius) {
    return 'outer'
  }
  if (radius >= maze.inner.innerWall.radius && radius <= maze.inner.outerWall.radius) {
    return 'inner'
  }
  return null
}

/** How far past each end of a Jump the fixed floor band extends, radians:
 * a seam overlap, so the fixed floor and the rotating wall join without
 * a lip the Ball could catch on. */
export const JUMP_BAND_MARGIN_RAD = 0.08

/**
 * A Jump's fixed floor band: the stretch of its channel floor the pair
 * owns, past {@link JUMP_BAND_MARGIN_RAD} beyond the Ramp's base and the
 * Chasm's far edge. The rotating wall is cut out here; fixed floor
 * pieces (minus the Chasm) fill it.
 */
export function jumpBand(jump: JumpModel): AngularSpan {
  const start = Math.min(jump.rampStart, jump.chasmEnd) - JUMP_BAND_MARGIN_RAD
  const end = Math.max(jump.rampStart, jump.chasmEnd) + JUMP_BAND_MARGIN_RAD
  return { start, end }
}

/** All of a Maze's Jump bands, for the wall that carries them. */
export function jumpBands(jumps: readonly JumpModel[] | undefined, floorRadius: number): AngularSpan[] {
  return (jumps ?? []).filter((jump) => jump.floorRadius === floorRadius).map(jumpBand)
}

/**
 * The radius of a Jump's Ramp surface at an angle between its base and
 * its cliff: linear from the floor at `rampStart` to `rise` units inward
 * at `rampEnd` — a gentle spiral the Ball climbs. Outside the Ramp the
 * surface is the floor itself.
 */
export function jumpSurfaceRadius(jump: JumpModel, angle: number): number {
  const from = jump.rampStart
  const to = jump.rampEnd
  const t = to === from ? 0 : (angle - from) / (to - from)
  const clamped = Math.min(1, Math.max(0, t))
  return jump.floorRadius - jump.rise * clamped
}

/** One opening in a wall: a Gate, or several overlapping Gates merged. */
export interface GateOpening {
  /** Start angle, radians in [0, 2π). */
  readonly start: number
  /** Angular span, radians in (0, 2π]. */
  readonly span: number
}

const normalize = (angle: number): number => ((angle % TAU) + TAU) % TAU

/**
 * A wall's arc pieces: the wall drawn between its Gates (ADR 0015). Each
 * pair of consecutive Gates contributes the arc from one Gate's edge to
 * the next Gate's edge; overlapping adjacent Gates are one continuous
 * opening and contribute no arc, and the piece that wraps ±π extends by a
 * full turn. This one rule is what the play scene draws, what the gallery
 * previews draw, and what the physics world builds walls from — the three
 * used to disagree on which pairs wrap, and a wrapped pair that should
 * have merged painted a near-full-circle wall over every Gate in the wall
 * (Traps 6's rim), leaving a hairline opening 4.17 units wide.
 *
 * Starts stay raw (never normalized): the physics world is deterministic
 * down to the float (ADR 0001), and the pieces' angles must keep the exact
 * values the pre-0015 code fed Matter for every Maze that never had
 * overlapping Gates.
 */
export function wallArcs(gates: readonly GateModel[]): readonly WallArc[] {
  const sorted = [...gates].sort((a, b) => a.angle - b.angle)
  const arcs: WallArc[] = []
  for (let i = 0; i < sorted.length; i++) {
    const current = sorted[i]!
    const next = sorted[(i + 1) % sorted.length]!
    const start = current.angle + current.halfAngle
    let end = next.angle - next.halfAngle
    if (i === sorted.length - 1) {
      // Wrapping from the last Gate to the first across ±π. The TAU goes
      // on `end` before the subtraction, not into the span afterwards:
      // the physics world is deterministic down to the float (ADR 0001)
      // and this keeps every piece angle bitwise where it always was.
      while (end <= start) {
        end += TAU
      }
    } else if (end <= start) {
      // Adjacent Gates overlap: one continuous opening, no arc between.
      continue
    }
    const span = end - start
    if (span > 0 && span < TAU) {
      arcs.push({ start, span })
    }
  }
  return arcs
}

/**
 * A wall's openings: its Gates, with overlapping adjacent Gates merged
 * into one continuous opening (the same reading {@link wallArcs} draws).
 * A wall with no Gates is one opening: the full circle. Opening spans are
 * in radians; a wall's opening in stage units is `span × wall.radius`.
 */
export function gateOpenings(gates: readonly GateModel[]): readonly GateOpening[] {
  const arcs = wallArcs(gates)
    .map(({ start, span }) => ({ start: normalize(start), span }))
  if (arcs.length === 0) {
    return [{ start: 0, span: TAU }]
  }
  const sorted = [...arcs].sort((a, b) => a.start - b.start)
  const openings: GateOpening[] = []
  let end = sorted[0]!.start + sorted[0]!.span
  for (let i = 1; i <= sorted.length; i++) {
    const arc = sorted[i % sorted.length]!
    const arcStart = arc.start + (i === sorted.length ? TAU : 0)
    if (arcStart > end) {
      openings.push({ start: normalize(end), span: arcStart - end })
    }
    end = Math.max(end, arcStart + arc.span)
  }
  return openings
}

/**
 * A Maze's narrowest player-visible opening, in stage units of arc: the
 * smallest of every wall's openings ({@link gateOpenings}) at its wall's
 * radius. Curation judges a generated Maze against
 * {@link MIN_GAP_UNITS} with this measure, so ADR 0015's floor binds
 * the pipeline itself — not only the content tests over shipped Mazes.
 */
export function minOpeningUnits(maze: MazeModel): number {
  const walls = [maze.outer.outerWall, maze.outer.innerWall, maze.inner.outerWall, maze.inner.innerWall]
  return Math.min(
    ...walls.flatMap((wall) => gateOpenings(wall.gates).map((opening) => opening.span * wall.radius)),
  )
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
      paddles: [{ angle: 2.2, innerRadius: 74, outerRadius: 144 }],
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
      paddles: [{ angle: (2 * Math.PI) / 3, innerRadius: 152, outerRadius: 240 }],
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
    // The hand-made Maze predates the generator (content version 0) and
    // carries no Timer (it is the physics spike's test Maze).
    contentVersion: 0,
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
