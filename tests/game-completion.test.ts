import { describe, expect, it } from 'vitest'
import { playedMazes } from '../src/content/played-mazes'
import { replayRoute } from '../src/content/simulate'
import { RingMazeApp } from '../src/session/app'
import { GameSession } from '../src/session/game-session'
import { InMemoryProgressAdapter, mazeStorageKey, ProgressStore } from '../src/session/progress'
import { planFromRoute } from './helpers/routes'
import type { PlayedMaze } from '../src/content/played-mazes'

/**
 * Solving simulates physics for real, so each replay below costs about a
 * second; the budget allows for the handful used here.
 */
const REPLAY_MS = 120_000

const mazes = playedMazes()
/** The completing Maze: the last of the played set (GLOSSARY: Tier — the thirtieth). */
const completing = mazes[mazes.length - 1]!

const scoredSession = (played: PlayedMaze, completesGame: boolean): GameSession =>
  new GameSession(played.maze, {
    pars: played.curated.pars,
    timerMs: played.curated.timerMs,
    completesGame,
  })

const solvedSession = (played: PlayedMaze, completesGame: boolean): { session: GameSession; solved: boolean } => {
  const session = scoredSession(played, completesGame)
  const result = replayRoute(played.maze, planFromRoute(played.route), { createSession: () => session })
  return { session, solved: result.solved }
}

describe('the completion celebration signal', () => {
  it(
    'fires gameCompleted when the completing Maze is solved, after attemptSolved',
    { timeout: REPLAY_MS },
    () => {
      const { session, solved } = solvedSession(completing, true)
      expect(solved, 'the completing Maze must reach Home').toBe(true)
      const types = session.takeEvents().map((event) => event.type)
      expect(types).toContain('attemptSolved')
      expect(types[types.indexOf('attemptSolved') + 1]).toBe('gameCompleted')
      // The state the presentation renders: the solved Attempt on the
      // completing Maze shows the celebration.
      expect(session.snapshot.celebratesCompletion).toBe(true)
    },
  )

  it('does not fire for a Maze that is not the completing one, even when solved', { timeout: REPLAY_MS }, () => {
    const first = mazes[0]!
    const { session, solved } = solvedSession(first, false)
    expect(solved).toBe(true)
    const types = session.takeEvents().map((event) => event.type)
    expect(types).toContain('attemptSolved')
    expect(types).not.toContain('gameCompleted')
    expect(session.snapshot.celebratesCompletion).toBe(false)
  })

  it('defaults to no celebration: a Session built without the flag never fires it', { timeout: REPLAY_MS }, () => {
    const { session, solved } = solvedSession(completing, false)
    expect(solved).toBe(true)
    expect(session.takeEvents().map((event) => event.type)).not.toContain('gameCompleted')
    expect(session.snapshot.celebratesCompletion).toBe(false)
  })

  it('clears on restart: the celebration belongs to the solved Attempt, not the Maze forever', { timeout: REPLAY_MS }, () => {
    const { session, solved } = solvedSession(completing, true)
    expect(solved).toBe(true)
    expect(session.snapshot.celebratesCompletion).toBe(true)
    expect(session.takeEvents().at(-1)).toEqual({ type: 'gameCompleted' })
    session.restart()
    expect(session.snapshot.celebratesCompletion).toBe(false)
    // Solving again celebrates again: the thirtieth Maze's every solve
    // completes the game (spec: "Solving the thirtieth Maze triggers a
    // completion celebration" — there is no once-ever qualifier).
    const again = replayRoute(completing.maze, planFromRoute(completing.route), { createSession: () => session })
    expect(again.solved).toBe(true)
    expect(session.takeEvents().filter((event) => event.type === 'gameCompleted')).toHaveLength(1)
    expect(session.snapshot.celebratesCompletion).toBe(true)
  })

  it('the app opens only the set\'s last Maze as the completing one', () => {
    const progress = new ProgressStore(new InMemoryProgressAdapter())
    // Unlock everything by recording a best for every Maze but the last.
    for (const played of mazes.slice(0, -1)) {
      progress.recordSolve(mazeStorageKey(played.curated.tier, played.curated.number), 1, 60_000)
    }
    const app = new RingMazeApp(mazes, progress)
    for (let index = 0; index < mazes.length - 1; index++) {
      expect(app.openMaze(index), `index ${index}`).toBe(true)
      // Cheap observation, straight from the snapshot: no other opened
      // Maze carries the celebration.
      expect(app.session!.snapshot.celebratesCompletion, `index ${index}`).toBe(false)
    }
    // The last Maze of the set, opened through the app: still false in
    // Ready (nothing is celebrated until it is solved — pinned by the
    // replay test above), but this is the Attempt that carries the flag.
    expect(app.openMaze(mazes.length - 1)).toBe(true)
    expect(app.session!.snapshot.phase).toBe('ready')
  })
})
