import { describe, expect, it } from 'vitest'
import type { MazeModel } from '../src/content/maze'
import { playedMazes } from '../src/content/played-mazes'
import type { Route } from '../src/content/solver'
import type { RoutePlan } from '../src/content/simulate'
import { verifySeed } from '../src/content/verify'
import type { Tier } from '../src/content/tiers'
import { GameSession } from '../src/session/game-session'
import { InMemoryProgressAdapter, mazeStorageKey, ProgressStore } from '../src/session/progress'
import { replayRoute } from '../src/content/simulate'

/**
 * Sixteen seeded solves and sixteen physical replays, so the budget
 * below allows for all of them.
 */
const REPLAY_MS = 480_000

/**
 * The executable form of a verified route: the driver's plan, rebuilt
 * from the route's steps (the pre-release alignments, the executed drop,
 * the optional carry and the home turn's direction).
 */
function planFromRoute(route: Route): RoutePlan {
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

describe('the played Mazes play end to end, scored', () => {
  it(
    'each of the sixteen replays its solver route to Home through the Session and earns its three Stars',
    { timeout: REPLAY_MS },
    () => {
      for (const played of playedMazes()) {
        const { curated, maze } = played
        const verified = verifySeed(curated.seed, curated.tier as Tier)
        expect(verified, `${curated.tier} ${curated.seed} must still solve`).not.toBeNull()

        // A scored Session over the generated Maze, with device progress.
        const adapter = new InMemoryProgressAdapter()
        const store = new ProgressStore(adapter)
        const key = mazeStorageKey(curated.tier, curated.seed)
        let session: GameSession | undefined
        const result = replayRoute(maze, planFromRoute(verified!.route), {
          createSession: (model: MazeModel) => {
            session = new GameSession(model, {
              pars: curated.pars,
              // The Maze's own Timer, where its Tier has one.
              timerMs: curated.timerMs,
              progress: store,
              mazeKey: key,
            })
            return session
          },
        })
        expect(result.solved, `${curated.tier} ${curated.seed} must reach Home`).toBe(true)

        const snapshot = session!.snapshot
        expect(snapshot.phase).toBe('results')
        expect(snapshot.result).toBe('solved')
        // The replay executed the solver's own route, so both margined
        // pars are met and the Attempt earns three.
        expect(snapshot.rotation).toBeLessThanOrEqual(curated.pars.rotationPar)
        expect(snapshot.solveTimeMs).toBeLessThanOrEqual(curated.pars.solveTimeParMs)
        expect(snapshot.stars).toBe(3)
        // The pace at the instant it ended is the award.
        expect(snapshot.starPace).toBe(snapshot.stars)
        // The bests rose, and they persisted.
        expect(snapshot.bestStars).toBe(3)
        expect(snapshot.bestSolveTimeMs).toBe(snapshot.solveTimeMs)
        // Against the Clock, the replay beats the clock itself: the
        // Timer (three times the Solve Time par) is still running when
        // the Ball reaches Home (ticket #12).
        if (curated.timerMs !== null) {
          expect(snapshot.timerRemainingMs).not.toBeNull()
          expect(snapshot.timerRemainingMs).toBeGreaterThan(0)
        }
        const payload = JSON.parse(adapter.read('ringmaze.progress.v1') ?? '{}') as {
          bestStars?: Record<string, number>
          bestSolveTimeMs?: Record<string, number>
        }
        expect(payload.bestStars?.[key]).toBe(3)
        expect(payload.bestSolveTimeMs?.[key]).toBe(snapshot.solveTimeMs)
      }
    },
  )
})
