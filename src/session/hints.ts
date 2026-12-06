import { HUB_POCKET_ANGLE, POCKET_ANGLE_DROP_ZONE } from '../content/generator'
import type { GateModel, MazeModel, WallModel } from '../content/maze'
import type { Route, RouteGateWall, RouteStep } from '../content/solver'
import { wrapToPi } from './geometry'
import type { BallRegion, HintReveal } from './snapshot'

/**
 * Hint logic (spec: "Scoring and Hints — Hints"; GLOSSARY: a Hint is "a
 * paid reveal of the next Gate the Ball must pass through, taken from
 * the Solver's Route"). Pure and headless: it consumes the checked-in
 * Route plan and the Ball's *observed* progress — never a replay of the
 * route — because routes are validated adaptively (the solver's driver
 * stops each turn the moment the Ball responds), so the planned rotation
 * literals are estimates, not instructions. Every working position this
 * module aims a Gate at is the solver's own definition (the Spout, the
 * rim Pocket's drop zone, the hub Pocket's chute), so a Hint always
 * points at the same place the solver's validated route plays through.
 *
 * Which step is "next" follows the Ball's progress through the walls the
 * route names, scanning the route in order:
 *
 * - before the release, nothing is passed, so the reveal is the route's
 *   first step — the Entry Gate to align (spec: "Before release the step
 *   is the Entry Gate to align");
 * - after the release, it is the first step whose Gate the Ball has not
 *   yet passed. The Entry Gate is passed by the release itself; a Moat
 *   wall Gate by the drop (Outer Ring → Moat); the Transfer Gate by the
 *   transfer (Moat → Inner Ring); a home Gate by arriving at Home. The
 *   carry step is passed when the Ball is seated in the hub Pocket's
 *   chute — the carry's whole purpose — rather than by a Gate crossing.
 *
 * The Session owns spending, the counter and the reveal's lifetime; this
 * module only answers which step is next and where its Gate must go.
 */

/** What the Ball has been observed to do, in the Session's own terms. */
export interface HintProgress {
  /** True once the Ball has been released from the Spout. */
  readonly released: boolean
  /** The region the Ball is in now (spout, outer, moat, inner, home). */
  readonly region: BallRegion
  /** True when the Ball rests seated in the hub Pocket's chute. */
  readonly seated: boolean
}

/** Seat tolerance, stage units of hub wall — matching the route driver's seat test. */
const SEAT_TOLERANCE = 6
/** A Ball perched on a lip's tip is not seated; the driver's margin. */
const SEAT_MARGIN = 0.02
/** The chute's size when the Maze carries no hub Pocket (the driver's fallback). */
const DEFAULT_CHUTE_HALF_ANGLE = 0.35

/**
 * Whether the route step's Gate has been passed, given the Ball's
 * observed progress (see the module comment for each wall's rule).
 */
export function stepPassed(step: RouteStep, progress: HintProgress): boolean {
  switch (step.wall) {
    case 'entry':
      // The release itself is the pass through the Entry Gate.
      return progress.released
    case 'transfer':
      return progress.region === 'inner' || progress.region === 'home'
    case 'moat':
      return progress.region === 'moat' || progress.region === 'inner' || progress.region === 'home'
    case 'home':
      // The carry prepares the home Gate; it is done when the Ball is
      // seated in the chute, ready for the home step's alignment.
      return step.role === 'carry' ? progress.seated : progress.region === 'home'
  }
}

/**
 * The route's next unpassed step for the Ball's observed progress, by
 * index; null when every step is passed (the Ball is Home).
 */
export function nextHintStepIndex(route: Route, progress: HintProgress): number | null {
  const index = route.steps.findIndex((step) => !stepPassed(step, progress))
  return index === -1 ? null : index
}

/**
 * Seated: in the Inner Ring, resting on the hub wall between the hub
 * Pocket's lips (the chute). The same judgement the route driver makes,
 * made here from the Ball's observed position.
 */
export function seatedInChute(maze: MazeModel, ballX: number, ballY: number, ballRadius: number): boolean {
  const distance = Math.hypot(ballX - maze.centre.x, ballY - maze.centre.y)
  if (distance >= maze.inner.outerWall.radius) {
    return false
  }
  const chute = maze.pockets.find((pocket) => Math.abs(wrapToPi(pocket.angle - HUB_POCKET_ANGLE)) < 1e-6)
  const halfAngle = chute?.halfAngle ?? DEFAULT_CHUTE_HALF_ANGLE
  const polar = Math.atan2(ballY - maze.centre.y, ballX - maze.centre.x)
  return (
    distance <= maze.inner.innerWall.radius + ballRadius + SEAT_TOLERANCE &&
    Math.abs(wrapToPi(polar - HUB_POCKET_ANGLE)) <= halfAngle - SEAT_MARGIN
  )
}

/** The wall a route step's Gate sits in, as a wall of the Maze model. */
function gateWallOf(maze: MazeModel, wall: RouteGateWall): WallModel {
  switch (wall) {
    case 'entry':
      return maze.outer.outerWall
    case 'moat':
      return maze.outer.innerWall
    case 'transfer':
      return maze.inner.outerWall
    case 'home':
      return maze.inner.innerWall
  }
}

/** The Gate a route step names; a route naming an unknown Gate is a content bug. */
function gateOf(maze: MazeModel, step: RouteStep): GateModel {
  const gate = gateWallOf(maze, step.wall).gates[step.gateIndex]
  if (gate === undefined) {
    throw new Error(`the route names a Gate the Maze does not have (${step.wall} #${step.gateIndex})`)
  }
  return gate
}

/**
 * Where the step's Gate must arrive, as an absolute stage angle: the
 * solver's own working position for that wall. The Entry Gate goes under
 * the Spout; the drop-zone Gates (Moat wall and Transfer) go over the rim
 * Pocket, where the held Ball waits; a home Gate goes under the Ball in
 * the chute — the driver aims at the Ball's measured position — or at the
 * chute's apex (the hub Pocket) while the Ball is still travelling.
 */
function workingPosition(
  maze: MazeModel,
  step: RouteStep,
  progress: HintProgress,
  ballX: number,
  ballY: number,
): number {
  switch (step.wall) {
    case 'entry':
      return Math.atan2(maze.spout.y - maze.centre.y, maze.spout.x - maze.centre.x)
    case 'transfer':
    case 'moat':
      return POCKET_ANGLE_DROP_ZONE
    case 'home':
      return progress.seated
        ? Math.atan2(ballY - maze.centre.y, ballX - maze.centre.x)
        : HUB_POCKET_ANGLE
  }
}

/**
 * The reveal of one route step: which Ring and Gate to highlight, and
 * which way to turn it. The rotation is computed from where the Gate is
 * right now (its ring-relative angle plus the Ring's current angle), so
 * it stays true whatever the player has already done — the direction is
 * the sign of that shortest rotation; +1 is clockwise on screen.
 *
 * A carry step pushes with the Inner Paddle instead of aiming a Gate:
 * both sweep directions are genuinely different strategies the solver
 * chose between and validated, so the route's own direction is shown,
 * and the rotation is zero (the push runs until the Ball is seated).
 */
export function hintReveal(
  maze: MazeModel,
  step: RouteStep,
  ringAngles: { readonly inner: number; readonly outer: number },
  progress: HintProgress,
  ballX: number,
  ballY: number,
): HintReveal {
  const gate = gateOf(maze, step)
  if (step.role === 'carry') {
    return {
      ring: step.ring,
      wall: step.wall,
      gateIndex: step.gateIndex,
      role: step.role,
      gateAngle: gate.angle,
      gateHalfAngle: gate.halfAngle,
      rotationToTarget: 0,
      turnDirection: step.rotation < 0 ? -1 : 1,
    }
  }
  const ringAngle = ringAngles[step.ring]
  const rotationToTarget = wrapToPi(workingPosition(maze, step, progress, ballX, ballY) - (gate.angle + ringAngle))
  return {
    ring: step.ring,
    wall: step.wall,
    gateIndex: step.gateIndex,
    role: step.role,
    gateAngle: gate.angle,
    gateHalfAngle: gate.halfAngle,
    rotationToTarget,
    turnDirection: rotationToTarget < 0 ? -1 : 1,
  }
}
