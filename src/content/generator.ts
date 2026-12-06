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
 *   still must never reach Home without further input.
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
 *
 * ## RNG discipline
 *
 * Draws are consumed in one fixed order (rim Gates, moat Gates, Transfer
 * Gates, Home Gates, Paddles, Traps, extra Pocket). Rejection sampling
 * is bounded and falls back to a deterministic grid scan, so every seed
 * terminates with the same Maze. Any change here is a generator version
 * bump; version 1's output is pinned by golden tests.
 */

/** The version of the generator implemented in this module. */
export const GENERATOR_VERSION = 1

/** Absolute angle of the rim Pocket (and so of every inward drop). */
const POCKET_ANGLE = -Math.PI / 2 + 0.355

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

/** Minimum centre-to-centre separation of Gates in the same wall. */
const GATE_SEPARATION = 0.75
/** Minimum separation of Home Gates (there are at most two). */
const HOME_GATE_SEPARATION = 0.9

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
 * Rejection-sample a Gate placement; if rejections run long, fall back to
 * a deterministic grid scan so every seed terminates identically.
 */
const placeGate = (
  rng: Rng,
  halfAngleRange: { min: number; max: number },
  allowed: (angle: number) => boolean,
): Placement => {
  const halfAngle = rng.range(halfAngleRange.min, halfAngleRange.max)
  for (let attempt = 0; attempt < 64; attempt++) {
    const angle = rng.range(-Math.PI, Math.PI)
    if (allowed(angle)) {
      return { angle, halfAngle }
    }
  }
  for (let k = 0; k < 128; k++) {
    const angle = wrapToPi(-Math.PI + (k * Math.PI) / 64)
    if (allowed(angle)) {
      return { angle, halfAngle }
    }
  }
  throw new Error('the generator could not place a Gate; constraints are unsatisfiable')
}

/** version 1 of the generator. Frozen: its output never changes. */
function generateV1(seed: string, tier: Tier): MazeModel {
  const rng = createRng(seed)
  const rules = TIER_RULES[tier]
  const TAU = Math.PI * 2

  // 1. Entry Gates: one forced under the Spout, the rest sampled. Extras
  //    avoid the rim Pocket's zone (no outward escape at the drop point)
  //    and the moat-bottom resting zone (no alcove traps for the return).
  const rimGates: GateModel[] = []
  const rimCount = rng.int(rules.rimGates.min, rules.rimGates.max)
  rimGates.push(gate(-Math.PI / 2, rng.range(0.24, 0.28)))
  for (let i = 1; i < rimCount; i++) {
    const { angle, halfAngle } = placeGate(rng, { min: 0.22, max: 0.28 }, (angle) =>
      separated(angle, rimGates, GATE_SEPARATION) &&
      !near(angle, POCKET_ANGLE, 0.7) &&
      !near(angle, Math.PI / 2, 0.7),
    )
    rimGates.push(gate(angle, halfAngle))
  }

  // 2. Moat-wall Gates (Transfer + return candidates). Avoid the rim
  //    Pocket's zone (no straight drop) and the entry corridor.
  const moatGates: GateModel[] = []
  const moatCount = rng.int(rules.moatGates.min, rules.moatGates.max)
  for (let i = 0; i < moatCount; i++) {
    const { angle, halfAngle } = placeGate(rng, { min: 0.22, max: 0.28 }, (angle) =>
      separated(angle, moatGates, GATE_SEPARATION) &&
      !near(angle, POCKET_ANGLE, 0.6) &&
      !near(angle, -Math.PI / 2, 0.55),
    )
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

  // 4. Home Gates in the innermost wall.
  const homeGates: GateModel[] = []
  const homeCount = rng.int(rules.homeGates.min, rules.homeGates.max)
  for (let i = 0; i < homeCount; i++) {
    const { angle, halfAngle } = placeGate(rng, { min: 0.26, max: 0.32 }, (angle) =>
      separated(angle, homeGates, HOME_GATE_SEPARATION),
    )
    homeGates.push(gate(angle, halfAngle))
  }

  // 5. Paddle angles: free rotation of the spike's proven spans.
  const outerPaddle: PaddleModel = {
    angle: rng.range(-Math.PI, Math.PI),
    innerRadius: FRAME.outerPaddle.innerRadius,
    outerRadius: FRAME.outerPaddle.outerRadius,
  }
  const innerPaddle: PaddleModel = {
    angle: rng.range(-Math.PI, Math.PI),
    innerRadius: FRAME.innerPaddle.innerRadius,
    outerRadius: FRAME.innerPaddle.outerRadius,
  }

  // 6. Traps (Outer Ring only, per the module constraints).
  const traps: TrapModel[] = []
  const trapCount = rng.int(rules.traps.min, rules.traps.max)
  for (let i = 0; i < trapCount; i++) {
    const placedTraps = traps
    const placement = placeGate(
      rng,
      { min: 0.15, max: 0.24 },
      (angle) =>
        !near(angle, -Math.PI / 2, 0.9) &&
        !near(angle, POCKET_ANGLE, 2.0) &&
        placedTraps.every(
          (trap) => !near(angle, trap.angle, 0.35 + trap.halfAngle + 0.24),
        ),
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
    { angle: POCKET_ANGLE, ...FRAME.rimPocket },
    { angle: -Math.PI / 2, ...FRAME.hubPocket },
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
