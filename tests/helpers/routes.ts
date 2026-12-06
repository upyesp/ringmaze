import { playedMazes } from '../../src/content/played-mazes'
import type { Route } from '../../src/content/solver'
import type { RoutePlan } from '../../src/content/simulate'

/** One played-like entry: a curated key and a (reusable) Maze model. */
export type PlayedLike = ReturnType<typeof playedMazes>[number]

/**
 * The executable form of a verified route: the driver's plan, rebuilt
 * from the route's steps (the pre-release alignments, the executed drop,
 * the optional carry and the home turn's direction). Shared by the tests
 * that replay checked-in routes through the Session.
 */
export function planFromRoute(route: Route): RoutePlan {
  const entry = route.steps.find((step) => step.wall === 'entry')
  const transfer = route.steps.find((step) => step.wall === 'transfer')
  const drop = route.steps.find((step) => step.wall === 'moat')
  const carry = route.steps.find((step) => step.role === 'carry')
  const home = [...route.steps].reverse().find((step) => step.wall === 'home' && step.role === 'align')
  if (entry === undefined || transfer === undefined || drop === undefined || home === undefined) {
    throw new Error('the route is missing a step the plan needs')
  }
  return {
    entry: { gateIndex: entry.gateIndex, rotation: entry.rotation },
    transfer: { gateIndex: transfer.gateIndex, rotation: transfer.rotation },
    drop: { gateIndex: drop.gateIndex, rotation: drop.rotation },
    carry: carry === undefined ? null : { rotation: carry.rotation },
    home: { dir: home.rotation >= 0 ? 1 : -1 },
  }
}
