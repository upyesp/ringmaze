import {
  deepFreeze,
  type GateModel,
  type JumpModel,
  type MazeModel,
  MIN_GAP_UNITS,
  type PaddleModel,
  type PocketModel,
  RIM_GAP_SIZE_MAX_UNITS,
  RIM_GAP_SIZE_MIN_UNITS,
  type RingModel,
  type TrapModel,
} from './maze'
import { wrapToPi } from '../session/geometry'
import { createRng, type Rng } from './rng'
import { TIER_RULES, type Tier } from './tiers'

/**
 * The Maze generator (spec: "Content pipeline — Generator"): a pure
 * function of (seed, generator version, Tier) producing a complete
 * MazeModel with a seeded deterministic random source.
 *
 * ## The fixed frame (learned by the physics spike, ticket #4)
 *
 * The generator varies only what the physics tolerates: Gate angles and
 * counts, Paddle angles, Trap angles and counts, and the presence of an
 * extra Pocket. Everything else is the spike's proven construction and
 * must never drift, because the Session and the physics world are built
 * around it:
 *
 * - Wall radii 70 / 130 / 150 / 220; the moat is the 16-unit annulus
 *   between the two middle walls; the Ball (r = 7) clears it with 2
 *   units to spare.
 * - The Spout sits 24 units above the rim at 12 o'clock; its ramped cup
 *   kicks the released Ball tangentially so the entry drop lands in the
 *   rim Pocket at `POCKET_ANGLE` = 12 o'clock + 0.355 rad (deliberately
 *   outside the near-top dead zone, where gravity is too flat to move a
 *   Ball).
 * - The hub Pocket at 12 o'clock around Home catches the Transfer drop
 *   and releases it through the innermost wall's Gate.
 * - Paddles span their channel exactly (Outer 154–240, Inner 74–126):
 *   radial walls fixed to a Ring, sweeping it as the Ring turns.
 * - The enclosure arc (r = 242) and the Spout cup are built by the
 *   physics world and are not part of the Maze model.
 *
 * ## Placement constraints (why the RNG is not free)
 *
 * - One Entry Gate always starts under the Spout, so releasing at the
 *   initial angles always works — which keeps the "no straight drop"
 *   guarantee non-vacuous: the Ball can be released without turning, and
 *   still must never reach Home without further input. The generator
 *   guarantees that for the initial angles and for every free alignment
 *   that would drop the Ball straight into the chute (below); curation
 *   completes it by rejecting any seed whose best route is a straight
 *   drop, however it arises.
 * - No moat-wall Gate may sit within ±0.6 rad of the rim Pocket's angle
 *   at the initial Ring angles: that would let a released Ball drop
 *   inward immediately (part of a straight drop).
 * - No moat-wall Gate may sit within ±0.55 rad of 12 o'clock at the
 *   initial angles: the entry drop crosses the moat wall's radius there,
 *   and an open Gate would steal the Ball into the moat at entry.
 * - Traps live only in the Outer Ring's channel, and only where they can
 *   never meet a Ball on a route the solver may take: not near 12
 *   o'clock (the entry corridor at the initial angles) and not within
 *   ±2.0 rad of the rim Pocket's angle (the Pocketed Ball's zone across
 *   the drop turn's sweep). Anything else would put a Trap on the only
 *   viable route of some seed, which the spec forbids.
 * - Transfer Gates coincide exactly with moat-wall Gates (and are
 *   narrower): a Ball sliding down the moat must never find a way into
 *   the Inner Ring on its own (the spike's invariant).
 * - No home Gate may sit within reach of the hub chute while any
 *   Transfer Gate sits under the rim Pocket. Alignments before the
 *   release are free, so without this a player could line everything up,
 *   release, and watch the Ball fall Home: a route of zero Rotation,
 *   a Par nobody could beat. The guarantee holds for every Transfer
 *   Gate, not only the one the standard route uses.
 *
 * ## RNG discipline
 *
 * Draws are consumed in one fixed order (rim Gates, moat Gates, Transfer
 * Gates, the Inner Paddle's offset past the bottom, Home Gates, the
 * Outer Paddle, Traps, extra Pocket). Rejection sampling is bounded and
 * falls back to a deterministic grid scan, so every seed terminates with
 * the same Maze. Any change here is a generator version bump; each
 * shipped version's output is pinned by golden tests.
 *
 * ## Version 2: fixed gap sizes (ADR 0015, amended 2026-12-10)
 *
 * Version 2 keeps version 1's placements — its RNG stream is version
 * 1's, draw for draw, so every seed keeps version 1's Gate angles,
 * Paddle angles, Trap placements and Pockets — and changes only how a
 * rim Gate's drawn half-angle is read: as a fraction of the wall's
 * version 1 draw range, mapped onto the rim's fixed size band
 * (RIM_GAP_SIZE_MIN_UNITS–RIM_GAP_SIZE_MAX_UNITS) and cut at the Rim's
 * radius. Before, every wall drew roughly the same *angle*, so a
 * Gate's arc — and the gap a player sees — grew with its ring: a Rim
 * Gate spanned about three times what a home Gate did. The rim Gates
 * now span 57.2–66 units — the kicked entry drop's own floor, measured
 * (a 44-unit Gate let the kicked Ball land on the Rim's face instead
 * of through the Gate; 57.2-unit Gates pocket the drop cleanly), and
 * every rim Gate carries the same band.
 *
 * The home wall already sits at the reference size
 * (GAP_SIZE_MIN_UNITS–GAP_SIZE_MAX_UNITS) and is untouched. The moat
 * wall and its Transfer Gates keep version 1's sizes, because they are
 * one coupled passage and cannot take a uniform band: the aligned drop
 * threads both walls in one falling slide, and uniform bands there
 * left as few as 7–9 of the thirty curated Mazes solvable — the
 * passage needs version 1's per-Gate variance. Version 1's pair ranges
 * are its proven floor and stay.
 *
 * ## Version 3: the rim never overlaps itself (issue #24)
 *
 * Version 3 keeps version 2's bands and every other placement rule, and
 * changes only how the rim's extra Gates sit beside the forced Entry
 * Gate. Three defects, one wall:
 *
 * - The forced Entry Gate was invisible to separation: `placeWall`
 *   seeded `placed: []` per wall, and the Entry Gate is pushed straight
 *   onto `rimGates` before the extras are sampled — so an extra could
 *   overlap the Entry Gate's arc, and the one-arc rule drew, played and
 *   built the pair as one merged opening. Seven shipped entries carried
 *   such overlaps (the v1 audit; v2 kept the placements bit for bit).
 *   The Entry Gate now starts in the wall's placed set.
 * - Separation compared centre windows only (`near(angle, other.angle,
 *   minSep)`), ignoring half-angles — two wide Gates inside the window
 *   could still cross edges (the separation ladder's own last rung,
 *   0.45 rad, is narrower than two rim halves at 0.28). Rim separation
 *   now reads arcs: a new Gate's arc keeps a wall piece from every
 *   placed arc, at least the minimum gap wide where the layout allows
 *   (ladder: 16.68, 8, 4 units).
 * - The extras' bans covered the Pocket zone and the moat bottom but
 *   not the entry corridor at 12 o'clock. They now keep out of the
 *   corridor: the Entry Gate's arc plus the Spout kick's 12 units of
 *   clear Rim wall on each side — the drift the released Ball carries
 *   sideways while it crosses the Rim (ADR 0015, amended), so no other
 *   opening can catch the kicked drop or read as a second mouth merged
 *   with the first.
 *
 * The RNG stream: the draw ORDER is unchanged (rim count, Entry Gate
 * half, then each extra's half-then-angle attempts, then moat, Transfer,
 * home, Paddles, Traps, Pocket), but a seed whose version 2 rim layout
 * breaks one of the new constraints re-draws from its first rejected
 * placement onward, so its Maze differs from version 2's. A seed whose
 * version 2 rim already clears every new constraint regenerates
 * version 2's Maze bit for bit. Stream identity with version 2 is not
 * the contract (v3 is a new version); reproducibility within v3 is, and
 * the golden hashes pin it.
 */

/** The version of the generator implemented in this module. */
export const GENERATOR_VERSION = 4

/** Absolute angle of the rim Pocket — and so of every inward drop (the
 * entry drop lands here; the solver aligns Gates to this angle). */
export const POCKET_ANGLE_DROP_ZONE = -Math.PI / 2 + 0.355
/** Absolute angle of the hub Pocket at 12 o'clock around Home. */
export const HUB_POCKET_ANGLE = -Math.PI / 2
/** Absolute angle of the Entry Gate: one is forced under the Spout,
 * which sits over the centre at 12 o'clock. */
export const ENTRY_GATE_ANGLE = -Math.PI / 2
/** Stage angle of a Ring channel's lowest point (6 o'clock), where the Ball comes to rest. */
export const BOTTOM_ANGLE = Math.PI / 2

/** Half the chute lips' thickness, stage units (the physics world's). */
const LIP_HALF_THICKNESS = 2.5
/** The Ball's radius, stage units: the content model's own constant —
 * the generator clears the hub Pocket's chute and the Spout around it,
 * and the physics world builds the Ball body with it. The moat is 16
 * wide between its wall faces; a radius of 7 leaves 2 units of clearance
 * so the Ball slides through it instead of being wedged between both
 * walls. */
export const BALL_RADIUS = 7

/** The spike's fixed frame: radii, centre, Spout, hub, Paddle spans. */
const FRAME = {
  centre: { x: 281.25, y: 340 },
  spout: { x: 281.25, y: 96 },
  innermostWall: 70,
  innerOuterWall: 130,
  outerInnerWall: 150,
  rim: 220,
  homeRadius: 20,
  rimPocket: { halfAngle: 0.09, innerRadius: 150, outerRadius: 220 },
  hubPocket: { halfAngle: 0.35, innerRadius: 20, outerRadius: 88 },
  outerPaddle: { innerRadius: 154, outerRadius: 240 },
  innerPaddle: { innerRadius: 74, outerRadius: 126 },
  trap: { innerRadius: 160, outerRadius: 210 },
} as const

/** Minimum separation of Home Gates (there are at most two). */
const HOME_GATE_SEPARATION = 0.9
/**
 * How far (radians) a home Gate's edge must stay from the chute's apex
 * at every Transfer alignment. A Ball at rest in the chute leans on a
 * lip 0.23 rad from the apex and is 0.09 rad wide there; 0.3 clears it.
 */
const HOME_GATE_CHUTE_CLEARANCE = 0.3
/**
 * Where a carried Ball comes to rest in the hub Pocket's chute: against
 * the chute's counter-clockwise lip (a free Ball never rests at the
 * apex), at the lip's face plus the Ball's radius, measured at the
 * radius where the Ball rides the hub wall (70 + 7).
 */
const CARRIED_BALL_REST_ANGLE =
  HUB_POCKET_ANGLE - (FRAME.hubPocket.halfAngle - (LIP_HALF_THICKNESS + BALL_RADIUS) / (FRAME.innermostWall + BALL_RADIUS))

const gate = (angle: number, halfAngle: number): GateModel => ({
  angle: wrapToPi(angle),
  halfAngle,
})

/** True when `angle` sits within `window` radians of `centre` (mod 2π). */
const near = (angle: number, centre: number, window: number): boolean =>
  Math.abs(wrapToPi(angle - centre)) <= window

/** True when no already-placed Gate of this wall is too close. */
const separated = (angle: number, placed: readonly GateModel[], minSep: number): boolean =>
  placed.every((other) => !near(angle, other.angle, minSep))

interface Placement {
  readonly angle: number
  readonly halfAngle: number
}

/**
 * Separation ladder for wall Gates: five Gates plus the placement windows
 * around the Pocket and the entry corridor can make a wide separation
 * unsatisfiable for unlucky layouts, so the wall retries at narrower
 * separations (still wide enough that openings never merge). The ladder
 * is fixed, so every seed still draws the same sequence and terminates
 * with the same Maze.
 */
const SEPARATION_LADDER = [0.55, 0.5, 0.45] as const

/**
 * Place `count` Gates in one wall, satisfying `bans` pairwise-separated.
 * Returns the placements in draw order; throws only if every rung fails
 * (which the ladder makes effectively impossible).
 */
const placeWall = (
  rng: Rng,
  count: number,
  halfAngleRange: { min: number; max: number },
  bans: (angle: number, halfAngle: number) => boolean,
): Placement[] => {
  let lastError: Error | null = null
  for (const separation of SEPARATION_LADDER) {
    try {
      const placed: GateModel[] = []
      const placements: Placement[] = []
      for (let i = 0; i < count; i++) {
        const placement = placeGate(
          rng,
          halfAngleRange,
          (angle, halfAngle) => separated(angle, placed, separation) && bans(angle, halfAngle),
          'wall gate',
        )
        placed.push(gate(placement.angle, placement.halfAngle))
        placements.push(placement)
      }
      return placements
    } catch (error) {
      lastError = error as Error
    }
  }
  throw lastError ?? new Error('the generator could not place a wall')
}

/**
 * True when an arc at `angle`/`halfAngle` keeps at least `clearance`
 * radians of wall from every placed Gate's arc. Unlike `separated`'s
 * centre windows this reads edges — the Gates' half-angles count — so
 * two wide Gates cannot cross edges while their centres hold the window
 * (issue #24: the ladder's own last rung, 0.45 rad, is narrower than two
 * rim halves at 0.28).
 */
const arcsSeparated = (
  angle: number,
  halfAngle: number,
  placed: readonly GateModel[],
  clearance: number,
): boolean => placed.every((other) => Math.abs(wrapToPi(angle - other.angle)) >= halfAngle + other.halfAngle + clearance)

/**
 * The moat wall's own entry-corridor window: no moat Gate may sit within
 * ±0.55 rad of the Entry Gate's angle at the initial angles — the entry
 * drop crosses the moat wall's radius at 12 o'clock, and an open Gate
 * there would steal the Ball into the moat at entry. The moat wall has
 * kept this window since version 1.
 */
export const MOAT_ENTRY_CORRIDOR_WINDOW = 0.55

/**
 * The entry corridor (issue #24): the Entry Gate's arc plus 12 units of
 * clear Rim wall on each side. Twelve units is the Spout's kick — the
 * drift the released Ball carries sideways while it crosses the Rim
 * (ADR 0015, amended) — so an opening nearer than that to the Entry Gate
 * could catch the kicked drop on its way in, or read as a second mouth
 * merged with the first. The moat wall's Gates have always kept their
 * own corridor window (MOAT_ENTRY_CORRIDOR_WINDOW); this is the Rim's.
 */
export const ENTRY_CORRIDOR_CLEARANCE_UNITS = 12

/**
 * The wall piece between two rim Gates, in stage units, retried at
 * narrower widths by the ladder. Two Gates that touch draw as one
 * opening — the merged-openings failure ADR 0015 exists for — and a
 * sliver of wall between them reads as a crack, so the rim keeps its
 * wall pieces at least the minimum gap wide where it can (16.68 units,
 * the same floor an opening has), falling back to narrower-but-visible
 * pieces for unlucky layouts. The ladder is fixed, so every seed still
 * draws the same sequence and terminates with the same Maze.
 */
const RIM_WALL_PIECE_LADDER = [MIN_GAP_UNITS, 8, 4] as const

/**
 * Place a rim wall's extra Gates beside the forced Entry Gate (issue
 * #24). The wall's own rules are version 2's, unchanged: the draw range
 * and the Pocket-zone and moat-bottom bans. What changes is separation:
 * the Entry Gate starts in the placed set, every constraint reads arc
 * edges instead of centre windows, and the corridor keeps the Entry
 * Gate's arc plus 12 clear units. The ladder retries at narrower wall
 * pieces; the fallback grid scan is `placeGate`'s, so every seed
 * terminates identically. Rim-only: the moat wall keeps version 2's
 * centre-window placement, whose windows are wide enough that its Gates
 * cannot cross edges.
 */
const placeRimWall = (
  rng: Rng,
  count: number,
  entryGate: GateModel,
  extraBan: (angle: number, halfAngle: number) => boolean = () => true,
): Placement[] => {
  // The constraints see the drawn half-angle cut at the rim's fixed size
  // band (version 2's reading), so every ban is arc-aware at the size
  // the Gate actually ships.
  const cut = (rawHalf: number): number => gapAt(rawHalf, RIM_GATE_DRAW, RIM_GAP_SIZE, FRAME.rim)
  const corridor = ENTRY_CORRIDOR_CLEARANCE_UNITS / FRAME.rim
  let lastError: Error | null = null
  for (const wallPieceUnits of RIM_WALL_PIECE_LADDER) {
    try {
      const placed: GateModel[] = [entryGate]
      const placements: Placement[] = []
      for (let i = 0; i < count; i++) {
        const placement = placeGate(
          rng,
          RIM_GATE_DRAW,
          (angle, rawHalf) => {
            const half = cut(rawHalf)
            return (
              !near(angle, POCKET_ANGLE_DROP_ZONE, 0.7) &&
              !near(angle, Math.PI / 2, 0.7) &&
              arcsSeparated(angle, half, placed, wallPieceUnits / FRAME.rim) &&
              Math.abs(wrapToPi(angle - entryGate.angle)) >= half + entryGate.halfAngle + corridor &&
              extraBan(angle, half)
            )
          },
          'rim gate',
        )
        placed.push(gate(placement.angle, cut(placement.halfAngle)))
        placements.push(placement)
      }
      return placements
    } catch (error) {
      lastError = error as Error
    }
  }
  throw lastError ?? new Error('the generator could not place the rim wall')
}

/**
 * Rejection-sample a placement; if rejections run long, fall back to a
 * deterministic grid scan so every seed terminates identically. The
 * constraint sees the drawn half-angle, so bans can be edge-aware.
 */
const placeGate = (
  rng: Rng,
  halfAngleRange: { min: number; max: number },
  allowed: (angle: number, halfAngle: number) => boolean,
  label = 'gate',
): Placement => {
  const halfAngle = rng.range(halfAngleRange.min, halfAngleRange.max)
  for (let attempt = 0; attempt < 64; attempt++) {
    const angle = rng.range(-Math.PI, Math.PI)
    if (allowed(angle, halfAngle)) {
      return { angle, halfAngle }
    }
  }

  for (let k = 0; k < 256; k++) {
    const angle = wrapToPi(-Math.PI + (k * Math.PI) / 128)
      if (allowed(angle, halfAngle)) {
      return { angle, halfAngle }
    }
  }
  throw new Error(`the generator could not place a Gate (${label}); constraints are unsatisfiable`)
}

/** version 1 of the generator. Frozen: its output never changes. */
function generateV1(seed: string, tier: Tier): MazeModel {
  const rng = createRng(seed)
  const rules = TIER_RULES[tier]

  // 1. Entry Gates: one forced under the Spout, the rest sampled. Extras
  //    avoid the rim Pocket's zone (no outward escape at the drop point)
  //    and the moat-bottom resting zone (no alcove traps for the return).
  const rimGates: GateModel[] = []
  const rimCount = rng.int(rules.rimGates.min, rules.rimGates.max)
  rimGates.push(gate(ENTRY_GATE_ANGLE, rng.range(0.24, 0.28)))
  for (const { angle, halfAngle } of placeWall(
    rng,
    rimCount - 1,
    { min: 0.22, max: 0.28 },
    (angle) => !near(angle, POCKET_ANGLE_DROP_ZONE, 0.7) && !near(angle, Math.PI / 2, 0.7),
  )) {
    rimGates.push(gate(angle, halfAngle))
  }

  // 2. Moat-wall Gates (Transfer + return candidates). Avoid the rim
  //    Pocket's zone (no straight drop) and the entry corridor.
  const moatGates: GateModel[] = []
  const moatCount = rng.int(rules.moatGates.min, rules.moatGates.max)
  for (const { angle, halfAngle } of placeWall(
    rng,
    moatCount,
    { min: 0.22, max: 0.26 },
    (angle) => !near(angle, POCKET_ANGLE_DROP_ZONE, 0.6) && !near(angle, ENTRY_GATE_ANGLE, MOAT_ENTRY_CORRIDOR_WINDOW),
  )) {
    moatGates.push(gate(angle, halfAngle))
  }

  // 3. Transfer Gates: an exact-angle subset of the moat Gates, always
  //    narrower than the Gate they ride in.
  const transferGates: GateModel[] = []
  const transferCount = rng.int(rules.transferGates.min, rules.transferGates.max)
  const order = moatGates.map((_, index) => index)
  for (let i = order.length - 1 > 0 ? order.length - 1 : 0; i > 0; i--) {
    const j = rng.int(0, i)
    const swap = order[i]!
    order[i] = order[j]!
    order[j] = swap
  }
  for (const index of order.slice(0, transferCount)) {
    const host = moatGates[index]!
    transferGates.push(gate(host.angle, Math.min(rng.range(0.18, 0.22), host.halfAngle - 0.04)))
  }

  // 4. Home Gates in the innermost wall, and 5. the Inner Paddle —
  //    placed together, from the route every Maze has in common. After
  //    a turned drop the Ball comes to rest at the bottom of the Inner
  //    Ring; the Inner Paddle is set just clockwise of that bottom once
  //    the first Transfer Gate sits under the rim Pocket, so it reaches
  //    the Ball at once and carries it counter-clockwise up to the hub
  //    Pocket in about half a turn — the carry a route cannot avoid,
  //    kept near its floor. The carried Ball then rests against the
  //    chute's counter-clockwise lip, the Paddle just clockwise of the
  //    apex; the first home Gate is set a little counter-clockwise of
  //    that resting place, so the home turn is a short nudge clockwise
  //    that carries the Gate to the Ball while the Paddle moves away —
  //    it cannot pin the Ball against the lip first. Later home Gates
  //    are free.
  const firstTransfer = transferGates[0]
  const transferAlignment =
    firstTransfer === undefined ? 0 : wrapToPi(POCKET_ANGLE_DROP_ZONE - firstTransfer.angle)
  const carryOffset = rng.range(0.15, 0.6)
  const plannedCarry = -(Math.PI + carryOffset)
  const innerPaddle: PaddleModel = {
    angle: wrapToPi(BOTTOM_ANGLE + carryOffset - transferAlignment),
    innerRadius: FRAME.innerPaddle.innerRadius,
    outerRadius: FRAME.innerPaddle.outerRadius,
  }
  // A home Gate within reach of the chute at any Transfer alignment
  // would let a released Ball drop straight Home once the Rings are
  // lined up before the release (which is free).
  const transferAlignments = transferGates.map((transfer) => wrapToPi(POCKET_ANGLE_DROP_ZONE - transfer.angle))
  const underChute = (angle: number, halfAngle: number): boolean =>
    transferAlignments.some(
      (alignment) => Math.abs(wrapToPi(angle + alignment - HUB_POCKET_ANGLE)) <= halfAngle + HOME_GATE_CHUTE_CLEARANCE,
    )
  const homeGates: GateModel[] = []
  const homeCount = rng.int(rules.homeGates.min, rules.homeGates.max)
  for (let i = 0; i < homeCount; i++) {
    if (i === 0) {
      const halfAngle = rng.range(0.26, 0.32)
      const angle = wrapToPi(CARRIED_BALL_REST_ANGLE - rng.range(0.15, 0.5) - transferAlignment - plannedCarry)
      // Should another Transfer alignment put it under the chute, slide
      // it counter-clockwise past that alignment's reach: the home turn
      // lengthens, but never to nothing.
      let slid = angle
      while (underChute(slid, halfAngle)) {
        slid = wrapToPi(slid - 0.1)
      }
      homeGates.push(gate(slid, halfAngle))
      continue
    }
    const { angle, halfAngle } = placeGate(
      rng,
      { min: 0.26, max: 0.32 },
      (angle, halfAngle) => separated(angle, homeGates, HOME_GATE_SEPARATION) && !underChute(angle, halfAngle),
      'home gate',
    )
    homeGates.push(gate(angle, halfAngle))
  }

  // The Outer Paddle is free (the spike's proven span).
  const outerPaddle: PaddleModel = {
    angle: rng.range(-Math.PI, Math.PI),
    innerRadius: FRAME.outerPaddle.innerRadius,
    outerRadius: FRAME.outerPaddle.outerRadius,
  }

  // 6. Traps (Outer Ring only, per the module constraints).
  const traps: TrapModel[] = []
  const trapCount = rng.int(rules.traps.min, rules.traps.max)
  for (let i = 0; i < trapCount; i++) {
    const placedTraps = traps
    const placement = placeGate(
      rng,
      { min: 0.15, max: 0.24 },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (angle, halfAngle) =>
        // Sector bans: a Trap must never sweep across the entry corridor
        // (at the initial angles) nor across the Pocketed Ball's zone
        // during the drop turn (whose sweep the solver keeps under about
        // 1.6 radians; longer sweeps are pruned by route validation).
        // The corridor window sits inside the Pocket window, so the two
        // bans together remove one 3.6-rad arc, leaving room for three
        // separated Traps in what remains.
        !near(angle, -Math.PI / 2, 1.0) &&
        !near(angle, POCKET_ANGLE_DROP_ZONE, 1.8) &&
        placedTraps.every(
          (trap) => !near(angle, trap.angle, 0.25 + trap.halfAngle + halfAngle),
        ),
      'trap',
    )
    traps.push({
      angle: placement.angle,
      halfAngle: placement.halfAngle,
      innerRadius: FRAME.trap.innerRadius,
      outerRadius: FRAME.trap.outerRadius,
    })
  }

  // 7. Pockets: the rim and hub Pockets always; a third Pocket (an
  //    alternate drop point mirrored on the counter-clockwise side of the
  //    Spout, where the entry drop can never land) when the Tier asks.
  const pockets: PocketModel[] = [
    { angle: POCKET_ANGLE_DROP_ZONE, ...FRAME.rimPocket },
    { angle: HUB_POCKET_ANGLE, ...FRAME.hubPocket },
  ]
  const pocketCount = rng.int(rules.pockets.min, rules.pockets.max)
  if (pocketCount > 2) {
    pockets.push({ angle: -Math.PI / 2 - 0.355, ...FRAME.rimPocket })
  }

  const inner: RingModel = {
    outerWall: { radius: FRAME.innerOuterWall, gates: transferGates },
    innerWall: { radius: FRAME.innermostWall, gates: homeGates },
    paddles: [innerPaddle],
    traps: [],
  }
  const outer: RingModel = {
    outerWall: { radius: FRAME.rim, gates: rimGates },
    innerWall: { radius: FRAME.outerInnerWall, gates: moatGates },
    paddles: [outerPaddle],
    traps,
  }
  return deepFreeze({
    centre: FRAME.centre,
    inner,
    outer,
    spout: FRAME.spout,
    pockets,
    homeRadius: FRAME.homeRadius,
    // Version 1, named: the module's GENERATOR_VERSION moved on (version
    // 2 is the fixed gap size), and version 1's output — its name
    // included — never changes (ADR 0002).
    generatorVersion: 1,
    hasTimer: rules.timer,
  })
}

/**
 * The fixed gap sizes (ADR 0015, amended 2026-12-10), in stage units of
 * arc. Each wall's Gates are cut at a small fixed band — the same band
 * for every Gate on the wall — instead of growing with their ring:
 *
 * - The **home wall** keeps the reference size, 36.4–44.8 units (the
 *   size the product owner picked as good).
 * - The **rim Gates** shrink to 79.2–88.0 units. The Spout's kick
 *   carries the Ball sideways about 12 units while it crosses the Rim
 *   (and the wall's chord pieces overhang each Gate mouth), so a
 *   44-unit Gate let the Ball land on the Rim's face instead of
 *   through the Gate; and a Gate near that floor makes the whole Maze's
 *   route platform-fragile — the pocketed Ball's arrival differs
 *   enough between CI's Ubuntu and macOS that checked-in Routes stop
 *   reproducing. 79.2-unit Gates cross cleanly and reproduce.
 * - The **moat wall and its Transfer Gates** keep version 1's ranges:
 *   one coupled passage, whose per-Gate variance is load-bearing —
 *   uniform bands there left as few as 7–9 of the thirty curated
 *   Mazes solvable (the aligned drop threads both walls in one
 *   falling slide).
 */
const RIM_GAP_SIZE = { min: RIM_GAP_SIZE_MIN_UNITS, max: RIM_GAP_SIZE_MAX_UNITS } as const

/** Version 1's per-wall half-angle draw ranges, named so the size
 * mapping can read a draw as a fraction of its own range. The draws
 * themselves stay version 1's, bit for bit. */
const ENTRY_GATE_DRAW = { min: 0.24, max: 0.28 } as const
const RIM_GATE_DRAW = { min: 0.22, max: 0.28 } as const

/**
 * Read a version 1 half-angle draw as a fixed gap size: the draw as a
 * fraction of its wall's draw range, mapped onto the wall's size band
 * and cut at the Gate's own wall radius (`halfAngle = size / (2 ×
 * radius)`). The RNG stream is untouched — the same draw, read
 * differently — so every seed keeps version 1's angles throughout.
 */
const gapAt = (
  drawn: number,
  drawRange: { readonly min: number; readonly max: number },
  sizeBand: { readonly min: number; readonly max: number },
  radius: number,
): number => {
  const fraction = (drawn - drawRange.min) / (drawRange.max - drawRange.min)
  const size = sizeBand.min + fraction * (sizeBand.max - sizeBand.min)
  return size / (2 * radius)
}

/**
 * Version 2 of the generator: version 1's placements with the rim Gates
 * cut at their fixed size band (ADR 0015, amended). The body is version
 * 1's, draw for draw; only where a rim Gate is built is its drawn
 * half-angle read at the rim band, cut at the Rim's radius. The moat
 * wall and its Transfer Gates keep version 1's sizes — one coupled
 * passage whose per-Gate variance the aligned drop needs (see the
 * Transfer Gates in the body). Home Gates already sit at the reference
 * size (radius 70 is its home). Version 2's output is pinned by golden
 * tests.
 */
function generateV2(seed: string, tier: Tier): MazeModel {
  const rng = createRng(seed)
  const rules = TIER_RULES[tier]

  // 1. Entry Gates: one forced under the Spout, the rest sampled. Extras
  //    avoid the rim Pocket's zone (no outward escape at the drop point)
  //    and the moat-bottom resting zone (no alcove traps for the return).
  const rimGates: GateModel[] = []
  const rimCount = rng.int(rules.rimGates.min, rules.rimGates.max)
  rimGates.push(gate(ENTRY_GATE_ANGLE, gapAt(rng.range(ENTRY_GATE_DRAW.min, ENTRY_GATE_DRAW.max), ENTRY_GATE_DRAW, RIM_GAP_SIZE, FRAME.rim)))
  for (const { angle, halfAngle } of placeWall(
    rng,
    rimCount - 1,
    RIM_GATE_DRAW,
    (angle) => !near(angle, POCKET_ANGLE_DROP_ZONE, 0.7) && !near(angle, Math.PI / 2, 0.7),
  )) {
    rimGates.push(gate(angle, gapAt(halfAngle, RIM_GATE_DRAW, RIM_GAP_SIZE, FRAME.rim)))
  }

  // 2. Moat-wall Gates (Transfer + return candidates). Avoid the rim
  //    Pocket's zone (no straight drop) and the entry corridor. These
  //    keep version 1's sizes: the moat Gate and its Transfer Gate are
  //    one coupled passage, and the aligned drop that threads both
  //    walls floors their sizes together (see the Transfer Gates
  //    below).
  const moatGates: GateModel[] = []
  const moatCount = rng.int(rules.moatGates.min, rules.moatGates.max)
  for (const { angle, halfAngle } of placeWall(
    rng,
    moatCount,
    { min: 0.22, max: 0.26 },
    (angle) => !near(angle, POCKET_ANGLE_DROP_ZONE, 0.6) && !near(angle, ENTRY_GATE_ANGLE, MOAT_ENTRY_CORRIDOR_WINDOW),
  )) {
    moatGates.push(gate(angle, halfAngle))
  }

  // 3. Transfer Gates: an exact-angle subset of the moat Gates, always
  //    narrower than the Gate they ride in.
  const transferGates: GateModel[] = []
  const transferCount = rng.int(rules.transferGates.min, rules.transferGates.max)
  const order = moatGates.map((_, index) => index)
  for (let i = order.length - 1 > 0 ? order.length - 1 : 0; i > 0; i--) {
    const j = rng.int(0, i)
    const swap = order[i]!
    order[i] = order[j]!
    order[j] = swap
  }
  for (const index of order.slice(0, transferCount)) {
    const host = moatGates[index]!
    // Version 1's sizes, unchanged: the Transfer Gate is the inner half
    // of the aligned double-wall drop — the Ball falls through the moat
    // Gate and the Transfer Gate in one fall, sliding tangentially as
    // it goes. Uniform bands there broke the drop: every uniform width
    // tried (from the fixed size up to version 1's own maximum, moat
    // one clearance wider) left at most 9 of the thirty curated Mazes
    // solvable, while version 1's drawn ranges solve all thirty — the
    // passage needs the per-Gate variance. The moat Gate must stay
    // wider than its Transfer Gate by the 0.04-rad anti-sneak
    // clearance; version 1's ranges already sit on those floors.
    transferGates.push(gate(host.angle, Math.min(rng.range(0.18, 0.22), host.halfAngle - 0.04)))
  }

  // 4. Home Gates in the innermost wall, and 5. the Inner Paddle —
  //    placed together, from the route every Maze has in common. After
  //    a turned drop the Ball comes to rest at the bottom of the Inner
  //    Ring; the Inner Paddle is set just clockwise of that bottom once
  //    the first Transfer Gate sits under the rim Pocket, so it reaches
  //    the Ball at once and carries it counter-clockwise up to the hub
  //    Pocket in about half a turn — the carry a route cannot avoid,
  //    kept near its floor. The carried Ball then rests against the
  //    chute's counter-clockwise lip, the Paddle just clockwise of the
  //    apex; the first home Gate is set a little counter-clockwise of
  //    that resting place, so the home turn is a short nudge clockwise
  //    that carries the Gate to the Ball while the Paddle moves away —
  //    it cannot pin the Ball against the lip first. Later home Gates
  //    are free.
  const firstTransfer = transferGates[0]
  const transferAlignment =
    firstTransfer === undefined ? 0 : wrapToPi(POCKET_ANGLE_DROP_ZONE - firstTransfer.angle)
  const carryOffset = rng.range(0.15, 0.6)
  const plannedCarry = -(Math.PI + carryOffset)
  const innerPaddle: PaddleModel = {
    angle: wrapToPi(BOTTOM_ANGLE + carryOffset - transferAlignment),
    innerRadius: FRAME.innerPaddle.innerRadius,
    outerRadius: FRAME.innerPaddle.outerRadius,
  }
  // A home Gate within reach of the chute at any Transfer alignment
  // would let a released Ball drop straight Home once the Rings are
  // lined up before the release (which is free).
  const transferAlignments = transferGates.map((transfer) => wrapToPi(POCKET_ANGLE_DROP_ZONE - transfer.angle))
  const underChute = (angle: number, halfAngle: number): boolean =>
    transferAlignments.some(
      (alignment) => Math.abs(wrapToPi(angle + alignment - HUB_POCKET_ANGLE)) <= halfAngle + HOME_GATE_CHUTE_CLEARANCE,
    )
  const homeGates: GateModel[] = []
  const homeCount = rng.int(rules.homeGates.min, rules.homeGates.max)
  for (let i = 0; i < homeCount; i++) {
    if (i === 0) {
      const halfAngle = rng.range(0.26, 0.32)
      const angle = wrapToPi(CARRIED_BALL_REST_ANGLE - rng.range(0.15, 0.5) - transferAlignment - plannedCarry)
      // Should another Transfer alignment put it under the chute, slide
      // it counter-clockwise past that alignment's reach: the home turn
      // lengthens, but never to nothing.
      let slid = angle
      while (underChute(slid, halfAngle)) {
        slid = wrapToPi(slid - 0.1)
      }
      homeGates.push(gate(slid, halfAngle))
      continue
    }
    const { angle, halfAngle } = placeGate(
      rng,
      { min: 0.26, max: 0.32 },
      (angle, halfAngle) => separated(angle, homeGates, HOME_GATE_SEPARATION) && !underChute(angle, halfAngle),
      'home gate',
    )
    homeGates.push(gate(angle, halfAngle))
  }

  // The Outer Paddle is free (the spike's proven span).
  const outerPaddle: PaddleModel = {
    angle: rng.range(-Math.PI, Math.PI),
    innerRadius: FRAME.outerPaddle.innerRadius,
    outerRadius: FRAME.outerPaddle.outerRadius,
  }

  // 6. Traps (Outer Ring only, per the module constraints).
  const traps: TrapModel[] = []
  const trapCount = rng.int(rules.traps.min, rules.traps.max)
  for (let i = 0; i < trapCount; i++) {
    const placedTraps = traps
    const placement = placeGate(
      rng,
      { min: 0.15, max: 0.24 },
      // Sector bans: a Trap must never sweep across the entry corridor
      // (at the initial angles) nor across the Pocketed Ball's zone
      // during the drop turn (whose sweep the solver keeps under about
      // 1.6 radians; longer sweeps are pruned by route validation).
      // The corridor window sits inside the Pocket window, so the two
      // bans together remove one 3.6-rad arc, leaving room for three
      // separated Traps in what remains.
      (angle, halfAngle) =>
        !near(angle, -Math.PI / 2, 1.0) &&
        !near(angle, POCKET_ANGLE_DROP_ZONE, 1.8) &&
        placedTraps.every(
          (trap) => !near(angle, trap.angle, 0.25 + trap.halfAngle + halfAngle),
        ),
      'trap',
    )
    traps.push({
      angle: placement.angle,
      halfAngle: placement.halfAngle,
      innerRadius: FRAME.trap.innerRadius,
      outerRadius: FRAME.trap.outerRadius,
    })
  }

  // 7. Pockets: the rim and hub Pockets always; a third Pocket (an
  //    alternate drop point mirrored on the counter-clockwise side of the
  //    Spout, where the entry drop can never land) when the Tier asks.
  const pockets: PocketModel[] = [
    { angle: POCKET_ANGLE_DROP_ZONE, ...FRAME.rimPocket },
    { angle: HUB_POCKET_ANGLE, ...FRAME.hubPocket },
  ]
  const pocketCount = rng.int(rules.pockets.min, rules.pockets.max)
  if (pocketCount > 2) {
    pockets.push({ angle: -Math.PI / 2 - 0.355, ...FRAME.rimPocket })
  }

  const inner: RingModel = {
    outerWall: { radius: FRAME.innerOuterWall, gates: transferGates },
    innerWall: { radius: FRAME.innermostWall, gates: homeGates },
    paddles: [innerPaddle],
    traps: [],
  }
  const outer: RingModel = {
    outerWall: { radius: FRAME.rim, gates: rimGates },
    innerWall: { radius: FRAME.outerInnerWall, gates: moatGates },
    paddles: [outerPaddle],
    traps,
  }
  return deepFreeze({
    centre: FRAME.centre,
    inner,
    outer,
    spout: FRAME.spout,
    pockets,
    homeRadius: FRAME.homeRadius,
    // Version 2, named: the map keys this function as version 2, and a
    // version's output — its name included — never changes (ADR 0002).
    generatorVersion: 2,
    hasTimer: rules.timer,
  })
}

/**
 * Version 3 of the generator: version 2's placements with the rim's
 * extra Gates separated from the forced Entry Gate, arc-aware, and kept
 * out of the entry corridor (issue #24). The body is version 2's, draw
 * order and all, except the rim's step 1: the Entry Gate becomes a
 * separation obstacle, `placeRimWall` reads arc edges instead of centre
 * windows, and the extras keep the Entry Gate's arc plus the kick's 12
 * units of clear wall. A seed whose version 2 rim already clears the
 * new constraints regenerates version 2's Maze bit for bit; the rest
 * re-draw from their first rejected placement onward (the stream
 * divergence is documented in the module header). Version 3's output is
 * pinned by golden tests.
 */
function generateV3(seed: string, tier: Tier): MazeModel {
  const rng = createRng(seed)
  const rules = TIER_RULES[tier]

  // 1. Entry Gates: one forced under the Spout, the rest sampled beside
  //    it. The Entry Gate is a separation obstacle from the first extra
  //    on (issue #24: version 2's `placed` restarted empty, so an extra
  //    could overlap the forced Gate and the wall drew both as one
  //    merged opening), separation reads arc edges, and the extras keep
  //    out of the entry corridor — the Entry Gate's arc plus the kick's
  //    12 units. They still avoid the rim Pocket's zone (no outward
  //    escape at the drop point) and the moat-bottom resting zone (no
  //    alcove traps for the return).
  const rimGates: GateModel[] = []
  const rimCount = rng.int(rules.rimGates.min, rules.rimGates.max)
  const entryGate = gate(
    ENTRY_GATE_ANGLE,
    gapAt(rng.range(ENTRY_GATE_DRAW.min, ENTRY_GATE_DRAW.max), ENTRY_GATE_DRAW, RIM_GAP_SIZE, FRAME.rim),
  )
  rimGates.push(entryGate)
  for (const { angle, halfAngle } of placeRimWall(rng, rimCount - 1, entryGate)) {
    rimGates.push(gate(angle, gapAt(halfAngle, RIM_GATE_DRAW, RIM_GAP_SIZE, FRAME.rim)))
  }

  // 2. Moat-wall Gates (Transfer + return candidates). Avoid the rim
  //    Pocket's zone (no straight drop) and the entry corridor. These
  //    keep version 1's sizes: the moat Gate and its Transfer Gate are
  //    one coupled passage, and the aligned drop that threads both
  //    walls floors their sizes together (see the Transfer Gates
  //    below).
  const moatGates: GateModel[] = []
  const moatCount = rng.int(rules.moatGates.min, rules.moatGates.max)
  for (const { angle, halfAngle } of placeWall(
    rng,
    moatCount,
    { min: 0.22, max: 0.26 },
    (angle) => !near(angle, POCKET_ANGLE_DROP_ZONE, 0.6) && !near(angle, ENTRY_GATE_ANGLE, MOAT_ENTRY_CORRIDOR_WINDOW),
  )) {
    moatGates.push(gate(angle, halfAngle))
  }

  // 3. Transfer Gates: an exact-angle subset of the moat Gates, always
  //    narrower than the Gate they ride in.
  const transferGates: GateModel[] = []
  const transferCount = rng.int(rules.transferGates.min, rules.transferGates.max)
  const order = moatGates.map((_, index) => index)
  for (let i = order.length - 1 > 0 ? order.length - 1 : 0; i > 0; i--) {
    const j = rng.int(0, i)
    const swap = order[i]!
    order[i] = order[j]!
    order[j] = swap
  }
  for (const index of order.slice(0, transferCount)) {
    const host = moatGates[index]!
    // Version 1's sizes, unchanged: the Transfer Gate is the inner half
    // of the aligned double-wall drop — the Ball falls through the moat
    // Gate and the Transfer Gate in one fall, sliding tangentially as
    // it goes. Uniform bands there broke the drop: every uniform width
    // tried (from the fixed size up to version 1's own maximum, moat
    // one clearance wider) left at most 9 of the thirty curated Mazes
    // solvable, while version 1's drawn ranges solve all thirty — the
    // passage needs the per-Gate variance. The moat Gate must stay
    // wider than its Transfer Gate by the 0.04-rad anti-sneak
    // clearance; version 1's ranges already sit on those floors.
    transferGates.push(gate(host.angle, Math.min(rng.range(0.18, 0.22), host.halfAngle - 0.04)))
  }

  // 4. Home Gates in the innermost wall, and 5. the Inner Paddle —
  //    placed together, from the route every Maze has in common. After
  //    a turned drop the Ball comes to rest at the bottom of the Inner
  //    Ring; the Inner Paddle is set just clockwise of that bottom once
  //    the first Transfer Gate sits under the rim Pocket, so it reaches
  //    the Ball at once and carries it counter-clockwise up to the hub
  //    Pocket in about half a turn — the carry a route cannot avoid,
  //    kept near its floor. The carried Ball then rests against the
  //    chute's counter-clockwise lip, the Paddle just clockwise of the
  //    apex; the first home Gate is set a little counter-clockwise of
  //    that resting place, so the home turn is a short nudge clockwise
  //    that carries the Gate to the Ball while the Paddle moves away —
  //    it cannot pin the Ball against the lip first. Later home Gates
  //    are free.
  const firstTransfer = transferGates[0]
  const transferAlignment =
    firstTransfer === undefined ? 0 : wrapToPi(POCKET_ANGLE_DROP_ZONE - firstTransfer.angle)
  const carryOffset = rng.range(0.15, 0.6)
  const plannedCarry = -(Math.PI + carryOffset)
  const innerPaddle: PaddleModel = {
    angle: wrapToPi(BOTTOM_ANGLE + carryOffset - transferAlignment),
    innerRadius: FRAME.innerPaddle.innerRadius,
    outerRadius: FRAME.innerPaddle.outerRadius,
  }
  // A home Gate within reach of the chute at any Transfer alignment
  // would let a released Ball drop straight Home once the Rings are
  // lined up before the release (which is free).
  const transferAlignments = transferGates.map((transfer) => wrapToPi(POCKET_ANGLE_DROP_ZONE - transfer.angle))
  const underChute = (angle: number, halfAngle: number): boolean =>
    transferAlignments.some(
      (alignment) => Math.abs(wrapToPi(angle + alignment - HUB_POCKET_ANGLE)) <= halfAngle + HOME_GATE_CHUTE_CLEARANCE,
    )
  const homeGates: GateModel[] = []
  const homeCount = rng.int(rules.homeGates.min, rules.homeGates.max)
  for (let i = 0; i < homeCount; i++) {
    if (i === 0) {
      const halfAngle = rng.range(0.26, 0.32)
      const angle = wrapToPi(CARRIED_BALL_REST_ANGLE - rng.range(0.15, 0.5) - transferAlignment - plannedCarry)
      // Should another Transfer alignment put it under the chute, slide
      // it counter-clockwise past that alignment's reach: the home turn
      // lengthens, but never to nothing.
      let slid = angle
      while (underChute(slid, halfAngle)) {
        slid = wrapToPi(slid - 0.1)
      }
      homeGates.push(gate(slid, halfAngle))
      continue
    }
    const { angle, halfAngle } = placeGate(
      rng,
      { min: 0.26, max: 0.32 },
      (angle, halfAngle) => separated(angle, homeGates, HOME_GATE_SEPARATION) && !underChute(angle, halfAngle),
      'home gate',
    )
    homeGates.push(gate(angle, halfAngle))
  }

  // The Outer Paddle is free (the spike's proven span).
  const outerPaddle: PaddleModel = {
    angle: rng.range(-Math.PI, Math.PI),
    innerRadius: FRAME.outerPaddle.innerRadius,
    outerRadius: FRAME.outerPaddle.outerRadius,
  }

  // 6. Traps (Outer Ring only, per the module constraints).
  const traps: TrapModel[] = []
  const trapCount = rng.int(rules.traps.min, rules.traps.max)
  for (let i = 0; i < trapCount; i++) {
    const placedTraps = traps
    const placement = placeGate(
      rng,
      { min: 0.15, max: 0.24 },
      // Sector bans: a Trap must never sweep across the entry corridor
      // (at the initial angles) nor across the Pocketed Ball's zone
      // during the drop turn (whose sweep the solver keeps under about
      // 1.6 radians; longer sweeps are pruned by route validation).
      // The corridor window sits inside the Pocket window, so the two
      // bans together remove one 3.6-rad arc, leaving room for three
      // separated Traps in what remains.
      (angle, halfAngle) =>
        !near(angle, -Math.PI / 2, 1.0) &&
        !near(angle, POCKET_ANGLE_DROP_ZONE, 1.8) &&
        placedTraps.every(
          (trap) => !near(angle, trap.angle, 0.25 + trap.halfAngle + halfAngle),
        ),
      'trap',
    )
    traps.push({
      angle: placement.angle,
      halfAngle: placement.halfAngle,
      innerRadius: FRAME.trap.innerRadius,
      outerRadius: FRAME.trap.outerRadius,
    })
  }

  // 7. Pockets: the rim and hub Pockets always; a third Pocket (an
  //    alternate drop point mirrored on the counter-clockwise side of the
  //    Spout, where the entry drop can never land) when the Tier asks.
  const pockets: PocketModel[] = [
    { angle: POCKET_ANGLE_DROP_ZONE, ...FRAME.rimPocket },
    { angle: HUB_POCKET_ANGLE, ...FRAME.hubPocket },
  ]
  const pocketCount = rng.int(rules.pockets.min, rules.pockets.max)
  if (pocketCount > 2) {
    pockets.push({ angle: -Math.PI / 2 - 0.355, ...FRAME.rimPocket })
  }

  const inner: RingModel = {
    outerWall: { radius: FRAME.innerOuterWall, gates: transferGates },
    innerWall: { radius: FRAME.innermostWall, gates: homeGates },
    paddles: [innerPaddle],
    traps: [],
  }
  const outer: RingModel = {
    outerWall: { radius: FRAME.rim, gates: rimGates },
    innerWall: { radius: FRAME.outerInnerWall, gates: moatGates },
    paddles: [outerPaddle],
    traps,
  }
  return deepFreeze({
    centre: FRAME.centre,
    inner,
    outer,
    spout: FRAME.spout,
    pockets,
    homeRadius: FRAME.homeRadius,
    // Version 3, named: the map keys this function as version 3, and a
    // version's output — its name included — never changes (ADR 0002).
    generatorVersion: 3,
    hasTimer: rules.timer,
  })
}

/**
 * Where Dense's fourth Pocket sits: mirrored further round from the
 * third, on the side the kicked entry drop can never reach (the drop
 * drifts clockwise of the Spout; both extra Pockets sit the other way).
 * A Pocket is a catch point, so extras make a Maze easier, not harder —
 * Dense's difficulty is its counts; the fourth Pocket is variety (ADR
 * 0017).
 */
const FOURTH_POCKET_ANGLE = -Math.PI / 2 - 0.6

/** How far a Jump pair's centre sits from the Inner Ring's bottom, along
 * its carry side: far enough that the paddle-driven Ball is at speed
 * when it reaches the Ramp, and clear of the Ball's resting place at the
 * bottom. */
const JUMP_OFFSET_FROM_BOTTOM = 0.7
/** How far the pair's centre may drift per seed (a draw at the very end
 * of the stream, so shared prefixes stay aligned with version 3's). */
const JUMP_POSITION_JITTER_RAD = 0.15
/** The Ramp's arc length and the Chasm's width, radians at the floor:
 * sized so the reference-speed carry (~230 units/s at contact) flies the
 * Chasm with margin from the Ramp's 12-unit cliff, while a half-speed
 * carry falls through it — the Jump is a real speed gate. */
const JUMP_RAMP_SPAN_RAD = 0.22
const JUMP_CHASM_SPAN_RAD = 0.19
const JUMP_RISE_UNITS = 12

/**
 * Build one Jump pair on the carry side `dir` (+1 travels toward
 * increasing angle, −1 toward decreasing). The Ball arrives at
 * `rampStart`, climbs to the cliff at `rampEnd`, and must fly the Chasm
 * to `chasmEnd` (GLOSSARY: Ramp, Chasm, Jump).
 */
const buildJumpPair = (rng: Rng, dir: 1 | -1): JumpModel => {
  const centre =
    BOTTOM_ANGLE + dir * (JUMP_OFFSET_FROM_BOTTOM + rng.range(-JUMP_POSITION_JITTER_RAD, JUMP_POSITION_JITTER_RAD))
  const halfChasm = JUMP_CHASM_SPAN_RAD / 2
  if (dir === -1) {
    const rampEnd = centre + halfChasm
    return deepFreeze({
      rampStart: rampEnd + JUMP_RAMP_SPAN_RAD,
      rampEnd,
      chasmEnd: centre - halfChasm,
      rise: JUMP_RISE_UNITS,
      floorRadius: FRAME.innerOuterWall,
    })
  }
  const rampEnd = centre - halfChasm
  return deepFreeze({
    rampStart: rampEnd - JUMP_RAMP_SPAN_RAD,
    rampEnd,
    chasmEnd: centre + halfChasm,
    rise: JUMP_RISE_UNITS,
    floorRadius: FRAME.innerOuterWall,
  })
}

/**
 * How far a home Gate's edge must stay from every Transfer Gate's
 * ring-relative angle. After the transfer, the Ball's ring-relative
 * angle is the Transfer Gate's own — it fell inward along that radial
 * line — and in a Black Hole Maze it then rides the innermost wall
 * (whose openings are the home Gates) pressed against it by the pull.
 * A home Gate at a Transfer Gate's angle would swallow the Ball straight
 * to Home the moment it landed: no carry, no chute, no home turn. The
 * clearance is the Ball's width and a margin, at the innermost wall's
 * radius.
 */
const HOME_GATE_TRANSFER_CLEARANCE = 0.2

/**
 * Version 4 of the generator: the three expansion Tiers (ADR 0017, ADR
 * 0018). For the three shipped Tiers it is version 3, bit for bit —
 * their Mazes, their checked-in Routes and their players' bests never
 * move because the expansion shipped (ADR 0002).
 *
 * For the new Tiers the body is version 3's placement sequence with four
 * additions:
 *
 * - **Dense**: the Tier rules' higher counts, and a fourth Pocket at
 *   {@link FOURTH_POCKET_ANGLE} when the Tier asks for one; the rim's
 *   extras keep clear of it (an Entry Gate behind a Pocket's lips would
 *   read as a second mouth).
 * - **Ramps**: two fixed Jump pairs, one per carry side, so whichever
 *   direction the solver's carry takes it crosses a Chasm — the Jump is
 *   mandatory (ADR 0017). The pairs' centres draw a jitter at the very
 *   end of the stream.
 * - **Black Hole**: the Maze carries `gravityMode: 'radial'` (ADR 0018).
 * - **Both**: home Gates keep clear of every Transfer Gate's ring-
 *   relative angle ({@link HOME_GATE_TRANSFER_CLEARANCE}), so the chute
 *   ending stays the only way Home, and home counts hold at one.
 */
function generateV4(seed: string, tier: Tier): MazeModel {
  if (tier === 'warm-up' || tier === 'traps' || tier === 'against-the-clock') {
    // Version 3's placements, version 4's name: the Maze is bit-for-bit
    // version 3's (the played set's geometry and bests never move — ADR
    // 0002), and the played set's provenance is the version that made it.
    return deepFreeze({ ...generateV3(seed, tier), generatorVersion: 4 })
  }
  const rng = createRng(seed)
  const rules = TIER_RULES[tier]

  // 1. Entry Gates: version 3's rim wall, with Dense's extras keeping
  //    clear of the fourth Pocket's zone.
  const rimGates: GateModel[] = []
  const rimCount = rng.int(rules.rimGates.min, rules.rimGates.max)
  const entryGate = gate(
    ENTRY_GATE_ANGLE,
    gapAt(rng.range(ENTRY_GATE_DRAW.min, ENTRY_GATE_DRAW.max), ENTRY_GATE_DRAW, RIM_GAP_SIZE, FRAME.rim),
  )
  rimGates.push(entryGate)
  const fourthPocket = tier === 'dense'
  for (const { angle, halfAngle } of placeRimWall(rng, rimCount - 1, entryGate, fourthPocket
    ? (angle) => !near(angle, FOURTH_POCKET_ANGLE, 0.7)
    : undefined)) {
    rimGates.push(gate(angle, gapAt(halfAngle, RIM_GATE_DRAW, RIM_GAP_SIZE, FRAME.rim)))
  }

  // 2. Moat-wall Gates: version 3's, unchanged.
  const moatGates: GateModel[] = []
  const moatCount = rng.int(rules.moatGates.min, rules.moatGates.max)
  for (const { angle, halfAngle } of placeWall(
    rng,
    moatCount,
    { min: 0.22, max: 0.26 },
    (angle) => !near(angle, POCKET_ANGLE_DROP_ZONE, 0.6) && !near(angle, ENTRY_GATE_ANGLE, MOAT_ENTRY_CORRIDOR_WINDOW),
  )) {
    moatGates.push(gate(angle, halfAngle))
  }

  // 3. Transfer Gates: version 3's, unchanged.
  const transferGates: GateModel[] = []
  const transferCount = rng.int(rules.transferGates.min, rules.transferGates.max)
  const order = moatGates.map((_, index) => index)
  for (let i = order.length - 1 > 0 ? order.length - 1 : 0; i > 0; i--) {
    const j = rng.int(0, i)
    const swap = order[i]!
    order[i] = order[j]!
    order[j] = swap
  }
  for (const index of order.slice(0, transferCount)) {
    const host = moatGates[index]!
    transferGates.push(gate(host.angle, Math.min(rng.range(0.18, 0.22), host.halfAngle - 0.04)))
  }

  // 4. Home Gates and the Inner Paddle: version 3's shared placement,
  //    with the Transfer-angle ban added to every slide and placement —
  //    the chute ending stays the only way Home (see above).
  const firstTransfer = transferGates[0]
  const transferAlignment =
    firstTransfer === undefined ? 0 : wrapToPi(POCKET_ANGLE_DROP_ZONE - firstTransfer.angle)
  const carryOffset = rng.range(0.15, 0.6)
  const plannedCarry = -(Math.PI + carryOffset)
  const innerPaddle: PaddleModel = {
    angle: wrapToPi(BOTTOM_ANGLE + carryOffset - transferAlignment),
    innerRadius: FRAME.innerPaddle.innerRadius,
    outerRadius: FRAME.innerPaddle.outerRadius,
  }
  const transferAlignments = transferGates.map((transfer) => wrapToPi(POCKET_ANGLE_DROP_ZONE - transfer.angle))
  const underChute = (angle: number, halfAngle: number): boolean =>
    transferAlignments.some(
      (alignment) => Math.abs(wrapToPi(angle + alignment - HUB_POCKET_ANGLE)) <= halfAngle + HOME_GATE_CHUTE_CLEARANCE,
    )
  const overTransfer = (angle: number, halfAngle: number): boolean =>
    transferGates.some(
      (transfer) => Math.abs(wrapToPi(angle - transfer.angle)) <= transfer.halfAngle + halfAngle + HOME_GATE_TRANSFER_CLEARANCE,
    )
  const homeGates: GateModel[] = []
  const homeCount = rng.int(rules.homeGates.min, rules.homeGates.max)
  const singleHomeGate = rules.homeGates.max === 1
  for (let i = 0; i < homeCount; i++) {
    if (i === 0) {
      const halfAngle = rng.range(0.26, 0.32)
      let angle: number
      if (singleHomeGate) {
        // Ramps and Black Hole hold one home Gate, kept far from the
        // Ball's landing spot (ADR 0017, ADR 0018). After the transfer
        // the Ball's ring-relative angle is the Transfer Gate's own — it
        // fell inward along the radial line — so a Gate near that angle
        // would swallow it straight to Home.
        if (rules.gravity === 'radial') {
          // Black Hole, the lag rule: the Ball rides the innermost wall
          // quasi-statically (the pull holds it in the wall's valley)
          // while the Rings sweep underneath, so during a paddle carry
          // the Gate travels while the Ball barely does. The Gate starts
          // one full carry's sweep downstream of the Pocket's angle —
          // beyond where the Ball will have seated at the chute by the
          // time the Gate arrives. The chute ending is the only way
          // Home, and no sweep of the Rings can drop the Ball in
          // uninvited: the Gate crosses the Ball's stretch of wall only
          // after more sweep than the route driver will ever spend
          // (simulate.ts caps the measured carry below this lag).
          angle = wrapToPi((firstTransfer?.angle ?? 0) + 8.5 + rng.range(-0.15, 0.15))
        } else {
          // Ramps: the carry physically pushes the Ball along the floor,
          // one-to-one with the Ring, so half a turn away is far enough.
          angle = wrapToPi((firstTransfer?.angle ?? 0) + Math.PI + rng.range(-0.4, 0.4))
        }
      } else {
        angle = wrapToPi(CARRIED_BALL_REST_ANGLE - rng.range(0.15, 0.5) - transferAlignment - plannedCarry)
      }
      let slid = angle
      while (underChute(slid, halfAngle) || overTransfer(slid, halfAngle)) {
        slid = wrapToPi(slid - 0.1)
      }
      homeGates.push(gate(slid, halfAngle))
      continue
    }
    const { angle, halfAngle } = placeGate(
      rng,
      { min: 0.26, max: 0.32 },
      (angle, halfAngle) =>
        separated(angle, homeGates, HOME_GATE_SEPARATION) && !underChute(angle, halfAngle) && !overTransfer(angle, halfAngle),
      'home gate',
    )
    homeGates.push(gate(angle, halfAngle))
  }

  // The Outer Paddle is free (the spike's proven span).
  const outerPaddle: PaddleModel = {
    angle: rng.range(-Math.PI, Math.PI),
    innerRadius: FRAME.outerPaddle.innerRadius,
    outerRadius: FRAME.outerPaddle.outerRadius,
  }

  // 6. Traps: version 3's, unchanged.
  const traps: TrapModel[] = []
  const trapCount = rng.int(rules.traps.min, rules.traps.max)
  for (let i = 0; i < trapCount; i++) {
    const placedTraps = traps
    const placement = placeGate(
      rng,
      { min: 0.15, max: 0.24 },
      (angle, halfAngle) =>
        !near(angle, -Math.PI / 2, 1.0) &&
        !near(angle, POCKET_ANGLE_DROP_ZONE, 1.8) &&
        placedTraps.every(
          (trap) => !near(angle, trap.angle, 0.25 + trap.halfAngle + halfAngle),
        ),
      'trap',
    )
    traps.push({
      angle: placement.angle,
      halfAngle: placement.halfAngle,
      innerRadius: FRAME.trap.innerRadius,
      outerRadius: FRAME.trap.outerRadius,
    })
  }

  // 7. Pockets: version 3's, plus Dense's fourth.
  const pockets: PocketModel[] = [
    { angle: POCKET_ANGLE_DROP_ZONE, ...FRAME.rimPocket },
    { angle: HUB_POCKET_ANGLE, ...FRAME.hubPocket },
  ]
  const pocketCount = rng.int(rules.pockets.min, rules.pockets.max)
  if (pocketCount > 2) {
    pockets.push({ angle: -Math.PI / 2 - 0.355, ...FRAME.rimPocket })
  }
  if (pocketCount > 3) {
    pockets.push({ angle: FOURTH_POCKET_ANGLE, ...FRAME.rimPocket })
  }

  // 8. Ramps' Jump pairs: one per carry side, drawn last so everything
  //    above shares version 3's stream prefix. The pair is fixed content:
  //    only its centre jitters per seed.
  const jumps = rules.jumps.min > 0 ? [buildJumpPair(rng, -1), buildJumpPair(rng, 1)] : undefined

  const inner: RingModel = {
    outerWall: { radius: FRAME.innerOuterWall, gates: transferGates },
    innerWall: { radius: FRAME.innermostWall, gates: homeGates },
    paddles: [innerPaddle],
    traps: [],
  }
  const outer: RingModel = {
    outerWall: { radius: FRAME.rim, gates: rimGates },
    innerWall: { radius: FRAME.outerInnerWall, gates: moatGates },
    paddles: [outerPaddle],
    traps,
  }
  return deepFreeze({
    centre: FRAME.centre,
    inner,
    outer,
    spout: FRAME.spout,
    pockets,
    homeRadius: FRAME.homeRadius,
    generatorVersion: 4,
    hasTimer: rules.timer,
    ...(rules.gravity === 'radial' ? { gravityMode: 'radial' as const } : {}),
    ...(jumps === undefined ? {} : { jumps }),
  })
}

const GENERATORS: ReadonlyMap<number, (seed: string, tier: Tier) => MazeModel> = new Map([
  [1, generateV1],
  [2, generateV2],
  [3, generateV3],
  [4, generateV4],
])

/**
 * Generate the Maze for a seed, Tier and generator version. The same
 * arguments always produce a byte-identical Maze; a version's output
 * never changes once shipped (ADR 0002), so existing seeds keep
 * producing the Mazes players have already scored on.
 */
export function generateMaze(seed: string, tier: Tier, generatorVersion: number = GENERATOR_VERSION): MazeModel {
  const generator = GENERATORS.get(generatorVersion)
  if (generator === undefined) {
    throw new Error(`unknown generator version: ${generatorVersion}`)
  }
  return generator(seed, tier)
}
