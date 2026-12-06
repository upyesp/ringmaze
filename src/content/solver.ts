import type { MazeModel, RingId } from './maze'
import { wrapToPi } from '../session/geometry'
import { HUB_POCKET_ANGLE, POCKET_ANGLE_DROP_ZONE } from './generator'
import { derivePars, type Pars } from './pars'
import { replayRoute, type RoutePlan } from './simulate'

/**
 * The solver (spec: "Content pipeline — Solver"): searches over Gate
 * alignments for the Rotation-minimal route and validates every
 * candidate by headless simulation through the Session's physics. The
 * first validated candidate in rotation order is returned with its
 * Pars; a Maze for which no candidate validates has no route, and its
 * seed is discarded by the pipeline.
 *
 * ## The route's shape
 *
 * The search space follows the physics the spike proved:
 *
 * 1. **Entry** (pre-release): turn the Outer Ring so an Entry Gate sits
 *    under the Spout. Free — turning before release is uncounted.
 * 2. **Transfer alignment** (pre-release): turn the Inner Ring so a
 *    Transfer Gate sits at the rim Pocket's angle. Free.
 * 3. **Drop** (post-release): turn the Outer Ring so the first moat-wall
 *    Gate reaches the rim Pocket, releasing the held Ball inward through
 *    both middle walls. When a Gate already covers the Pocket at
 *    release, the drop happens on release with no rotation at all.
 * 4. **Carry** (post-release, optional): sweep the Inner Paddle around
 *    to the hub Pocket to collect the Ball and park it over Home. Both
 *    sweep directions are candidates. When the Ball happens to reach
 *    the hub Pocket without a carry, the carry is skipped.
 * 5. **Home alignment** (post-release): turn the Inner Ring so a home
 *    Gate arrives under the held Ball.
 *
 * Candidates are enumerated over every combination of Entry Gate,
 * Transfer Gate, drop direction, carry direction (or skip) and home
 * Gate, ranked by their post-release rotation, and validated in order.
 * The returned route is therefore rotation-minimal among the candidates
 * searched: every cheaper candidate failed its headless validation.
 */

/** Which wall a route step's Gate sits in (ring-relative angles). */
export type RouteGateWall = 'entry' | 'moat' | 'transfer' | 'home'

/**
 * One step of a route: names a Ring, a target Gate and a rotation (spec:
 * "the solver's route"). Steps before the release are free; the route's
 * rotation counts the post-release steps only.
 */
export interface RouteStep {
  readonly ring: RingId
  readonly wall: RouteGateWall
  readonly gateIndex: number
  /** Signed rotation of the step's Ring, radians. */
  readonly rotation: number
  /**
   * 'align' brings the named Gate to its working position. 'carry'
   * positions the Ball in the hub Pocket for the named home Gate (what
   * a Hint for this step shows).
   */
  readonly role: 'align' | 'carry'
}

/** A validated route: its steps and its total post-release rotation. */
export interface Route {
  readonly steps: readonly RouteStep[]
  /** Sum of executed post-release |rotations|, radians. */
  readonly rotation: number
}

export interface Solution {
  readonly route: Route
  readonly pars: Pars
}

interface Candidate {
  readonly plan: RoutePlan
  /** Post-release rotation if executed as planned, radians. */
  readonly postRotation: number
  readonly entry: { gateIndex: number; rotation: number }
  readonly transfer: { gateIndex: number; rotation: number }
  readonly carry: { rotation: number } | null
  readonly home: { gateIndex: number; rotation: number }
}

const TAU = Math.PI * 2

/** The shortest signed rotation from `from` to `to`. */
const shortest = (from: number, to: number): number => wrapToPi(to - from)

/**
 * The first moat-wall Gate that reaches the rim Pocket when the Outer
 * Ring sweeps from `from` in direction `dir` (+1 / -1), and the signed
 * sweep to get there (0 when a Gate already covers the Pocket).
 */
function firstArrival(
  gates: MazeModel['outer']['innerWall']['gates'],
  from: number,
  dir: 1 | -1,
): { gateIndex: number; rotation: number } {
  let best: { gateIndex: number; rotation: number } | null = null
  for (let index = 0; index < gates.length; index++) {
    const gate = gates[index]
    if (gate === undefined) {
      continue
    }
    const raw = wrapToPi(POCKET_ANGLE_DROP_ZONE - gate.angle - from)
    if (Math.abs(raw) <= gate.halfAngle) {
      return { gateIndex: index, rotation: 0 }
    }
    const ahead = dir === 1 ? (raw <= 0 ? raw + TAU : raw) : raw >= 0 ? raw - TAU : raw
    if (best === null || Math.abs(ahead) < Math.abs(best.rotation)) {
      best = { gateIndex: index, rotation: ahead }
    }
  }
  if (best === null) {
    throw new Error('the solver needs at least one moat-wall Gate')
  }
  return best
}

/** Signed sweep bringing the paddle to the hub Pocket in one direction.
 * The Ball always rests against the Paddle's counter-clockwise face (it
 * rolls downhill into it), so a clockwise push works directly, while a
 * counter-clockwise push must first lap the whole Ring to catch the Ball
 * from behind. */
function carrySweep(paddleAbs: number, dir: 1 | -1): number {
  const raw = wrapToPi(HUB_POCKET_ANGLE - paddleAbs)
  return dir === 1 ? raw + TAU : raw <= 0 ? raw : raw - TAU
}

/** Cheapest home alignment from an Inner Ring angle. */
function homeAlignment(
  gates: MazeModel['inner']['innerWall']['gates'],
  innerAngle: number,
): { gateIndex: number; rotation: number } {
  let best: { gateIndex: number; rotation: number } | null = null
  for (let index = 0; index < gates.length; index++) {
    const gate = gates[index]
    if (gate === undefined) {
      continue
    }
    const rotation = shortest(innerAngle, HUB_POCKET_ANGLE - gate.angle)
    if (best === null || Math.abs(rotation) < Math.abs(best.rotation)) {
      best = { gateIndex: index, rotation }
    }
  }
  if (best === null) {
    throw new Error('the solver needs at least one home Gate')
  }
  return best
}

/** How many candidates may be validated before giving up on a Maze. */
const MAX_VALIDATIONS = 48

/** Optional diagnostics for a solve (used by the curation command). */
export interface SolveOptions {
  /** Maximum validated candidates before giving up. */
  readonly maxValidations?: number
  /** Called once per validated candidate with its rank and outcome. */
  readonly trace?: (attempt: { readonly postRotation: number; readonly failure: string | null }) => void
}

/**
 * Search Gate alignments for the Rotation-minimal route and validate it
 * headlessly. Returns null when no candidate route reaches Home — the
 * seed's Maze is then discarded by the pipeline (spec: "a seed whose
 * route cannot be simulated to Home is discarded").
 */
export function solveMaze(maze: MazeModel, options: SolveOptions = {}): Solution | null {
  const rim = maze.outer.outerWall.gates
  const moat = maze.outer.innerWall.gates
  const transfer = maze.inner.outerWall.gates
  const home = maze.inner.innerWall.gates
  const paddle = maze.inner.paddles[0]
  if (paddle === undefined || moat.length === 0 || transfer.length === 0 || home.length === 0) {
    return null
  }

  const candidates: Candidate[] = []
  const seen = new Set<string>()
  for (let g = 0; g < rim.length; g++) {
    const rimGate = rim[g]
    if (rimGate === undefined) {
      continue
    }
    const entryRotation = shortest(rimGate.angle, HUB_POCKET_ANGLE)
    for (let t = 0; t < transfer.length; t++) {
      const transferGate = transfer[t]
      if (transferGate === undefined) {
        continue
      }
      const transferRotation = shortest(transferGate.angle, POCKET_ANGLE_DROP_ZONE)
      const paddleAbs = paddle.angle + transferRotation
      for (const dir of [1, -1] as const) {
        const drop = firstArrival(moat, entryRotation, dir)
        for (const carryDir of [1, -1, 0] as const) {
          const carry =
            carryDir === 0 ? null : { rotation: carrySweep(paddleAbs, carryDir) }
          const innerAfter = transferRotation + (carry?.rotation ?? 0)
          const homeAlign = homeAlignment(home, innerAfter)
          const postRotation =
            Math.abs(drop.rotation) + Math.abs(carry?.rotation ?? 0) + Math.abs(homeAlign.rotation)
          const plan: RoutePlan = {
            entry: { gateIndex: g, rotation: entryRotation },
            transfer: { gateIndex: t, rotation: transferRotation },
            drop,
            carry,
            home: homeAlign,
          }
          const key = JSON.stringify(plan)
          if (!seen.has(key)) {
            seen.add(key)
            candidates.push({
              plan,
              postRotation,
              entry: plan.entry,
              transfer: plan.transfer,
              carry,
              home: homeAlign,
            })
          }
        }
      }
    }
  }

  // Rotation-minimal among the candidates searched: validate in order of
  // post-release rotation; every cheaper candidate has failed validation
  // when a route is returned.
  candidates.sort((a, b) => a.postRotation - b.postRotation)
  let validations = 0
  const maxValidations = options.maxValidations ?? MAX_VALIDATIONS
  for (const candidate of candidates) {
    if (validations >= maxValidations) {
      break
    }
    validations += 1
    const replay = replayRoute(maze, candidate.plan)
    options.trace?.({ postRotation: candidate.postRotation, failure: replay.failure })
    if (!replay.solved) {
      continue
    }
    const steps: RouteStep[] = [
      { ring: 'outer', wall: 'entry', gateIndex: candidate.entry.gateIndex, rotation: candidate.entry.rotation, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: candidate.transfer.gateIndex, rotation: candidate.transfer.rotation, role: 'align' },
      {
        ring: 'outer',
        wall: 'moat',
        gateIndex: candidate.plan.drop.gateIndex,
        rotation: replay.phases.drop,
        role: 'align',
      },
    ]
    if (candidate.carry !== null) {
      steps.push({
        ring: 'inner',
        wall: 'home',
        gateIndex: candidate.home.gateIndex,
        rotation: replay.phases.carry,
        role: 'carry',
      })
    }
    steps.push({
      ring: 'inner',
      wall: 'home',
      gateIndex: candidate.home.gateIndex,
      rotation: replay.phases.home,
      role: 'align',
    })
    return {
      route: { steps, rotation: replay.rotation },
      pars: derivePars(replay.rotation, replay.durationMs),
    }
  }
  return null
}
