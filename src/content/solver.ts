import type { MazeModel, RingId } from './maze'
import { TAU, wrapToPi } from '../session/geometry'
import { BOTTOM_ANGLE, HUB_POCKET_ANGLE, POCKET_ANGLE_DROP_ZONE } from './generator'
import { derivePars, type Pars } from './pars'
import {
  distIn,
  replayRoute,
  type ReplayFailure,
  type ReplayResult,
  type RoutePlan,
} from './simulate'

/**
 * The solver (spec: "Content pipeline — Solver"): searches over Gate
 * alignments for the Rotation-minimal route and validates every
 * candidate by headless simulation through the Session's physics. The
 * validated candidate with the least executed rotation is returned with
 * its Pars; a Maze for which no candidate validates has no route, and
 * its seed is discarded by the pipeline.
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
 * 4. **Carry** (post-release, optional): the Inner Paddle sweeps the
 *    Ball — which after a turned drop comes to rest at the bottom of the
 *    Inner Ring — up into the hub Pocket's chute. Both sweep directions
 *    are candidates; a Ball that seats itself needs no carry.
 * 5. **Home alignment** (post-release): once the Ball rests against a
 *    lip of the chute, a home Gate is turned under it, clockwise or
 *    counter-clockwise.
 *
 * Candidates are enumerated over every combination of Entry Gate,
 * Transfer Gate, drop direction, carry direction (or skip) and home
 * direction, each priced by its planned post-release rotation (an
 * estimate from a Ball at the chute's apex), and validated in that
 * order. Nothing is rejected on estimate alone. After the first success, every remaining candidate still
 * planned cheaper than the best route's executed rotation is validated
 * too, and the least executed rotation wins. The returned route is
 * therefore rotation-minimal among the candidates searched, up to the
 * planned-rotation estimates and the validation cap: every candidate
 * planned cheaper either failed its headless validation or executed a
 * longer route.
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
   * 'align' brings the named Gate to its working position. 'carry' is
   * the Paddle's push of the Ball into the hub Pocket's chute, preparing
   * the home Gate the step names.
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
  /** Candidate routes validated headlessly before this one was chosen. */
  readonly validations: number
}

interface Candidate {
  readonly plan: RoutePlan
  /**
   * Post-release rotation if the plan executes as planned, radians. An
   * estimate: the driver stops each turn the moment the Ball responds.
   */
  readonly postRotation: number
}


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

/**
 * Signed sweep carrying a Ball that rests at the bottom of the Inner
 * Ring up to the hub Pocket: the Paddle first reaches the Ball, then
 * pushes it on to the chute. The driver stops when the Ball is seated,
 * so this only prices and directs the carry.
 */
function carrySweep(paddleAbs: number, dir: 1 | -1): number {
  return dir * (distIn(paddleAbs, BOTTOM_ANGLE, dir) + Math.PI)
}

/**
 * Price the ending in one direction: the least rotation bringing a
 * home Gate under a Ball resting at the chute's apex. An estimate only
 * — the driver aims at the Ball's measured position.
 */
function homeEstimate(
  gates: MazeModel['inner']['innerWall']['gates'],
  innerAngle: number,
  dir: 1 | -1,
): { gateIndex: number; rotation: number } {
  let best: { gateIndex: number; rotation: number } | null = null
  gates.forEach((gate, gateIndex) => {
    const rotation = distIn(gate.angle + innerAngle, HUB_POCKET_ANGLE, dir)
    if (best === null || rotation < Math.abs(best.rotation)) {
      best = { gateIndex, rotation: dir * rotation }
    }
  })
  if (best === null) {
    throw new Error('the solver needs at least one home Gate')
  }
  return best
}

/** How many candidates may be validated before giving up on a Maze. */
export const MAX_VALIDATIONS = 48

/** One validated candidate, for diagnostics. */
export interface SolveAttempt {
  readonly plan: RoutePlan
  /** Planned post-release rotation, radians. */
  readonly postRotation: number
  /** Executed post-release rotation when the candidate validated; null when it failed. */
  readonly rotation: number | null
  readonly failure: ReplayFailure | null
}

/** A wall-clock reading in milliseconds (spec: the budget knob's injectable clock). */
export type SolveClock = () => number

/** Optional diagnostics and bounds for a solve (used by the curation command). */
export interface SolveOptions {
  /** Maximum validated candidates before giving up. */
  readonly maxValidations?: number
  /** Called once per validated candidate, in validation order. */
  readonly trace?: (attempt: SolveAttempt) => void
  /**
   * Wall-clock budget in milliseconds. When passed, the solver stops
   * before each candidate validation once the budget is spent — the
   * bounded outcome then tells budget-exceeded from no-route.
   */
  readonly budgetMs?: number
  /** The clock the budget is read against; defaults to performance.now(). */
  readonly clock?: SolveClock
}

/** How a bounded solve ended: the three ends a caller distinguishes. */
export type SolveOutcome =
  | { readonly end: 'solved'; readonly solution: Solution }
  | { readonly end: 'no-route' }
  | { readonly end: 'budget-exceeded' }

/**
 * Search Gate alignments for the Rotation-minimal route and validate it
 * headlessly, reporting which of the three ends the search reached: a
 * validated Route, no route (every candidate failed or none remains),
 * or a spent budget. Without a budget the solve only ever ends solved
 * or no-route — the unbounded solveMaze's exact behaviour.
 */
export function solveMazeBounded(maze: MazeModel, options: SolveOptions = {}): SolveOutcome {
  const rim = maze.outer.outerWall.gates
  const moat = maze.outer.innerWall.gates
  const transfer = maze.inner.outerWall.gates
  const home = maze.inner.innerWall.gates
  const paddle = maze.inner.paddles[0]
  if (paddle === undefined || moat.length === 0 || transfer.length === 0 || home.length === 0) {
    return { end: 'no-route' }
  }

  const candidates: Candidate[] = []
  const seen = new Set<string>()
  // A Black Hole Maze's Ball never settles: the pull holds it in the
  // innermost wall's valley, which has no lowest point, so after the
  // drop it orbits until it crosses an opening. The route's ending is
  // the home turn onto the orbit's path — no carry exists there.
  const radial = maze.gravityMode === 'radial'
  const carryDirs: readonly (0 | 1 | -1)[] = radial ? [0] : [0, 1, -1]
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
        for (const carryDir of carryDirs) {
          const carry = carryDir === 0 ? null : { rotation: carrySweep(paddleAbs, carryDir) }
          const innerAfter = transferRotation + (carry?.rotation ?? 0)
          for (const homeDir of [1, -1] as const) {
            const ending = radial
              // The home turn onto the orbit's path is priced to bring
              // the Gate to the Pocket's angle, where the orbit is born.
              ? { gateIndex: 0, rotation: distIn(home[0]!.angle + transferRotation, POCKET_ANGLE_DROP_ZONE, homeDir) }
              : homeEstimate(home, innerAfter, homeDir)
            const plan: RoutePlan = {
              entry: { gateIndex: g, rotation: entryRotation },
              transfer: { gateIndex: t, rotation: transferRotation },
              drop,
              carry,
              home: { dir: homeDir },
            }
            const key = JSON.stringify(plan)
            if (!seen.has(key)) {
              seen.add(key)
              candidates.push({
                plan,
                postRotation:
                  Math.abs(drop.rotation) +
                  Math.abs(carry?.rotation ?? 0) +
                  Math.abs(ending.rotation),
              })
            }
          }
        }
      }
    }
  }

  // Validate in planned-rotation order. After the first success, only
  // candidates still planned cheaper than the best executed rotation
  // can improve on it; the least executed rotation wins. A budget, when
  // passed, is checked before every validation against the injected
  // clock; once spent the search stops, and a Route already found still
  // wins — the budget explains a refusal only when nothing was found.
  candidates.sort((a, b) => a.postRotation - b.postRotation)
  let best: { plan: RoutePlan; replay: ReplayResult; homeGate: number } | null = null
  let validations = 0
  let budgetExhausted = false
  const maxValidations = options.maxValidations ?? MAX_VALIDATIONS
  const budgetMs = options.budgetMs
  const clock = options.clock ?? (() => performance.now())
  const startedAt = budgetMs === undefined ? 0 : clock()
  for (const candidate of candidates) {
    if (validations >= maxValidations) {
      break
    }
    if (budgetMs !== undefined && clock() - startedAt >= budgetMs) {
      budgetExhausted = true
      break
    }
    if (best !== null && candidate.postRotation >= best.replay.rotation) {
      break
    }
    validations += 1
    const replay = replayRoute(maze, candidate.plan)
    options.trace?.({
      plan: candidate.plan,
      postRotation: candidate.postRotation,
      rotation: replay.solved ? replay.rotation : null,
      failure: replay.failure,
    })
    if (
      replay.solved &&
      replay.homeGate !== null &&
      (best === null || replay.rotation < best.replay.rotation)
    ) {
      best = { plan: candidate.plan, replay, homeGate: replay.homeGate }
    }
  }
  if (best === null) {
    // A spent budget means "gave up on time"; only an unspent search
    // that ran out of candidates — or parts to plan with — is no-route.
    return budgetExhausted ? { end: 'budget-exceeded' } : { end: 'no-route' }
  }
  const { plan, replay, homeGate } = best
  const phases = replay.phases
  const steps: RouteStep[] = [
    { ring: 'outer', wall: 'entry', gateIndex: plan.entry.gateIndex, rotation: plan.entry.rotation, role: 'align' },
    { ring: 'inner', wall: 'transfer', gateIndex: plan.transfer.gateIndex, rotation: plan.transfer.rotation, role: 'align' },
    { ring: 'outer', wall: 'moat', gateIndex: plan.drop.gateIndex, rotation: phases.drop, role: 'align' },
  ]
  if (phases.carry !== 0) {
    steps.push({ ring: 'inner', wall: 'home', gateIndex: homeGate, rotation: phases.carry, role: 'carry' })
  }
  steps.push({ ring: 'inner', wall: 'home', gateIndex: homeGate, rotation: phases.home, role: 'align' })
  return {
    end: 'solved',
    solution: {
      route: { steps, rotation: replay.rotation },
      pars: derivePars(replay.rotation, replay.durationMs),
      validations,
    },
  }
}

/**
 * Search Gate alignments for the Rotation-minimal route and validate it
 * headlessly. Returns null when no candidate route reaches Home — the
 * seed's Maze is then discarded by the pipeline (spec: "a seed whose
 * route cannot be simulated to Home is discarded"). Every existing
 * caller keeps this shape; the budget knob (solveMazeBounded) is what
 * reports budget-exceeded apart from no-route.
 */
export function solveMaze(maze: MazeModel, options: SolveOptions = {}): Solution | null {
  const outcome = solveMazeBounded(maze, options)
  return outcome.end === 'solved' ? outcome.solution : null
}
