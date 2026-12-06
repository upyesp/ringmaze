import {
  deepFreeze,
  type GateModel,
  type MazeModel,
  type PaddleModel,
  type PocketModel,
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
 * the same Maze. Any change here is a generator version bump; version
 * 1's output is pinned by golden tests.
 */

/** The version of the generator implemented in this module. */
export const GENERATOR_VERSION = 1

/** Absolute angle of the rim Pocket — and so of every inward drop (the
 * entry drop lands here; the solver aligns Gates to this angle). */
export const POCKET_ANGLE_DROP_ZONE = -Math.PI / 2 + 0.355
/** Absolute angle of the hub Pocket at 12 o'clock around Home. */
export const HUB_POCKET_ANGLE = -Math.PI / 2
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
  rimGates.push(gate(-Math.PI / 2, rng.range(0.24, 0.28)))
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
    (angle) => !near(angle, POCKET_ANGLE_DROP_ZONE, 0.6) && !near(angle, -Math.PI / 2, 0.55),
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
    generatorVersion: GENERATOR_VERSION,
    hasTimer: rules.timer,
  })
}

const GENERATORS: ReadonlyMap<number, (seed: string, tier: Tier) => MazeModel> = new Map([
  [GENERATOR_VERSION, generateV1],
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
