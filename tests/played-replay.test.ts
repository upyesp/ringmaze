import { describe, expect, it } from 'vitest'
import type { MazeModel } from '../src/content/maze'
import { playedMazes } from '../src/content/played-mazes'
import { replayRoute } from '../src/content/simulate'
import { verifySeed } from '../src/content/verify'
import type { Tier } from '../src/content/tiers'
import { GameSession } from '../src/session/game-session'
import { InMemoryProgressAdapter, mazeStorageKey, PROGRESS_STORAGE_KEY, ProgressStore } from '../src/session/progress'
import { planFromRoute } from './helpers/routes'

/**
 * Thirty seeded solves and thirty physical replays, so the budget
 * below allows for all of them.
 */
const REPLAY_MS = 900_000

describe('the played Mazes play end to end, scored', () => {
  it(
    'each of the thirty replays its solver route to Home through the Session and earns its three Stars',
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
        const payload = JSON.parse(adapter.read(PROGRESS_STORAGE_KEY) ?? '{}') as {
          bestStars?: Record<string, number>
          bestSolveTimeMs?: Record<string, number>
        }
        expect(payload.bestStars?.[key]).toBe(3)
        expect(payload.bestSolveTimeMs?.[key]).toBe(snapshot.solveTimeMs)
      }
    },
  )
})
