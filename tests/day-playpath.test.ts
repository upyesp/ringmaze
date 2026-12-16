import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildDayRegistry, type DayRegistry } from '../src/content/day-registry'
import { DAY_MAZE_LABEL } from '../src/content/day-identity'
import { playedMazes } from '../src/content/played-mazes'
import { replayRoute } from '../src/content/simulate'
import { RingMazeApp } from '../src/session/app'
import { GameSession } from '../src/session/game-session'
import { mazeLabel } from '../src/session/gallery'
import { InMemoryProgressAdapter, mazeStorageKey, PROGRESS_STORAGE_KEY, ProgressStore } from '../src/session/progress'
import { planFromRoute } from './helpers/routes'
import type { UtcClock } from '../src/content/day-calendar'

/**
 * The day play path (ADR 0025, ticket #80): the Puzzle of the Day opens
 * at Ready on any device — always unlocked, from its own shipped file,
 * pars and Route — and its Results have no Next (the day Maze is in no
 * Tier and has no next Maze), while Restart, the back-to-Gallery
 * abandon and the first-run Coach behave exactly as on any first Maze.
 * Day solves record day progress through the store's day path — never
 * the Tier path. The Gallery card and the Share button are tickets #79
 * and #81; this file pins the session and app rules they ride on.
 */

/** Every Day file's text, keyed the way the bundle keys it. */
const DAY_DIR = new URL('../src/content/mazes/day/', import.meta.url)
const dayTexts: Record<string, string> = Object.fromEntries(
  readdirSync(DAY_DIR).map((name) => [`./mazes/day/${name}`, readFileSync(new URL(name, DAY_DIR), 'utf8')]),
)

/** The real Day registry, from the shipped files (the app's own content). */
const days: DayRegistry = buildDayRegistry(dayTexts)

const mazes = playedMazes()

/**
 * A clock pinned to noon UTC of one date (noon keeps every test off the
 * midnight boundary), the same injectable seam the shipped app wires to
 * the device clock. 15 June 2026 is the ADR's own example: day 166.
 */
const clockAt = (year: number, month: number, day: number): { clock: UtcClock; date: Date } => {
  const date = new Date(Date.UTC(year, month - 1, day, 12))
  return { clock: () => date, date }
}

/** The app under test: the real registry and a pinned clock. */
const appWith = (options: { readonly date?: Date; readonly coachSeen?: boolean } = {}) => {
  const adapter = new InMemoryProgressAdapter()
  const progress = new ProgressStore(adapter)
  if (options.coachSeen) {
    progress.recordCoachSeen()
  }
  const { clock, date } = clockAt(2026, 6, 15)
  const app = new RingMazeApp(mazes, progress, { days, clock: options.date ? () => options.date! : clock })
  return { app, progress, adapter, date: options.date ?? date }
}

/** Solving simulates physics for real; one Day replay costs about a second. */
const REPLAY_MS = 120_000

/** The day under test: 15 June's Puzzle of the Day (ADR 0025's example). */
const TODAY = 166

/** Open the day Maze and replay its checked-in Route through the app's Attempt. */
const solvedDaySession = (app: RingMazeApp): GameSession => {
  app.openDayMaze()
  const session = app.session!
  const today = days.dayMazeFor(TODAY)
  const result = replayRoute(session.snapshot.maze, planFromRoute(today.route), { createSession: () => session })
  expect(result.solved, 'the checked-in Route must reach Home').toBe(true)
  return session
}

describe('opening the Puzzle of the Day', () => {
  it('opens at Ready on a fresh device — always unlocked, from its own file, pars and Route', () => {
    const { app, date } = appWith()
    app.openDayMaze()
    expect(app.phase).toBe('ready')
    const today = days.puzzleOfDay(date)
    expect(app.openDay).toBe(today.day)
    expect(app.openDayDate).toBe(date)
    // Not a progression Card: no played-set index, no Tier, its own label.
    expect(app.openIndex).toBeNull()
    expect(app.openCustomId).toBeNull()
    expect(app.openTier).toBeNull()
    expect(app.openLabel).toBe(DAY_MAZE_LABEL)
    const session = app.session!
    // The Attempt plays the registry's Day Maze: its file-built model,
    // its checked-in pars (the very objects the content tests pin), no
    // Timer (a Day Maze carries none), and the store's day bests.
    expect(session.snapshot.maze).toBe(today.maze)
    expect(session.snapshot.pars).toBe(today.pars)
    expect(session.snapshot.timerRemainingMs).toBeNull()
    expect(session.snapshot.bestStars).toBeNull()
    expect(session.snapshot.bestSolveTimeMs).toBeNull()
  })

  it('opens whatever Maze the UTC clock offers: the injected instant picks the day', () => {
    const { app } = appWith({ date: new Date(Date.UTC(2026, 0, 1, 12)) })
    app.openDayMaze()
    expect(app.openDay).toBe(1)
    expect(app.session!.snapshot.maze).toBe(days.dayMazeFor(1).maze)
  })

  it('throws loudly when no Day registry was injected — a composition bug, not a state', () => {
    const app = new RingMazeApp(mazes, new ProgressStore(new InMemoryProgressAdapter()))
    expect(() => app.openDayMaze()).toThrow(/Day registry/)
  })

  it('back returns to the Gallery, and the day Maze is replayable: a fresh Ready each open', () => {
    const { app } = appWith()
    app.openDayMaze()
    app.toGallery()
    expect(app.phase).toBe('gallery')
    expect(app.session).toBeNull()
    expect(app.openDay).toBeNull()
    expect(app.openDayDate).toBeNull()
    app.openDayMaze()
    expect(app.phase).toBe('ready')
    expect(app.openDay).toBe(TODAY)
  })

  it('opening another Maze clears the day identity, and a day open clears the story one', () => {
    const { app } = appWith()
    app.openDayMaze()
    app.openMaze(0)
    expect(app.openDay).toBeNull()
    expect(app.openDayDate).toBeNull()
    expect(app.openIndex).toBe(0)
    expect(app.openLabel).toBe(mazeLabel('warm-up', 1))
    app.toGallery()
    app.openDayMaze()
    expect(app.openIndex).toBeNull()
    expect(app.openCustomId).toBeNull()
    expect(app.openLabel).toBe(DAY_MAZE_LABEL)
  })
})

describe('Results without Next', () => {
  it(
    'solves end-to-end into three Stars scored by the day pars, with no Next to follow',
    { timeout: REPLAY_MS },
    () => {
      const { app } = appWith()
      const session = solvedDaySession(app)
      // The exact replay of the checked-in Route meets both pars.
      expect(session.snapshot.stars).toBe(3)
      expect(session.snapshot.phase).toBe('results')
      expect(session.snapshot.result).toBe('solved')
      // The day Maze is in no Tier and has no next Maze: the Results'
      // Next affordance is hidden (the scene reads nextIndex) and the
      // Next action refuses.
      expect(app.nextIndex()).toBeNull()
      expect(app.next()).toBe(false)
      // Not progression: no completion celebration, no Tier Unlock.
      const types = session.takeEvents().map((event) => event.type)
      expect(types).toContain('attemptSolved')
      expect(types).not.toContain('gameCompleted')
      expect(types).not.toContain('tierUnlocked')
      // Day Stars stay outside the story's lifetime total.
      expect(app.lifetime()).toEqual({ earned: 0, total: mazes.length * 3 })
    },
  )

  it(
    'Restart stays available: the day Maze replays from Ready with its bests kept',
    { timeout: REPLAY_MS },
    () => {
      const { app } = appWith()
      const session = solvedDaySession(app)
      const solveTimeMs = session.snapshot.solveTimeMs
      session.restart()
      expect(session.snapshot.phase).toBe('ready')
      expect(session.snapshot.stars).toBeNull()
      // The best survived the restart (it was recorded at the solve).
      expect(session.snapshot.bestStars).toBe(3)
      expect(session.snapshot.bestSolveTimeMs).toBe(solveTimeMs)
    },
  )
})

describe('day solves record day progress', () => {
  it(
    'lands under day:NNN in the payload and reads back on the next open',
    { timeout: REPLAY_MS },
    () => {
      const { app, progress, adapter } = appWith()
      const session = solvedDaySession(app)
      const solveTimeMs = session.snapshot.solveTimeMs
      const payload = JSON.parse(adapter.read(PROGRESS_STORAGE_KEY) ?? '{}') as {
        bestStars?: Record<string, number>
        bestSolveTimeMs?: Record<string, number>
      }
      expect(payload.bestStars?.[`day:${String(TODAY).padStart(3, '0')}`]).toBe(3)
      expect(payload.bestSolveTimeMs?.[`day:${String(TODAY).padStart(3, '0')}`]).toBe(solveTimeMs)
      expect(progress.bestDayStars(TODAY)).toBe(3)
      expect(progress.bestDaySolveTimeMs(TODAY)).toBe(solveTimeMs)
      // The next open of the same day reads its bests in the snapshot.
      app.toGallery()
      app.openDayMaze()
      expect(app.session!.snapshot.bestStars).toBe(3)
      expect(app.session!.snapshot.bestSolveTimeMs).toBe(solveTimeMs)
    },
  )

  it(
    'routes the write through recordDaySolve: a day no Maze answers fails loudly at the solve',
    { timeout: REPLAY_MS },
    () => {
      const { adapter } = appWith()
      const today = days.dayMazeFor(TODAY)
      // `day: 367` is a caller bug: the store's day path refuses it
      // (requireDay). Had the solve gone through the plain recordSolve,
      // the write would land silently and read as never-solved forever.
      const session = new GameSession(today.maze, {
        pars: today.pars,
        route: today.route,
        progress: new ProgressStore(adapter),
        day: 367,
      })
      expect(() =>
        replayRoute(today.maze, planFromRoute(today.route), { createSession: () => session }),
      ).toThrow(/1…366/)
      const payload = JSON.parse(adapter.read(PROGRESS_STORAGE_KEY) ?? '{}') as {
        bestStars?: Record<string, number>
      }
      expect(payload.bestStars?.['day:367']).toBeUndefined()
    },
  )

  it(
    'a worse replay never lowers the day best: hints spent cost Stars, the best stays',
    { timeout: REPLAY_MS },
    () => {
      const { app } = appWith()
      solvedDaySession(app)
      // A worse second Attempt: every Hint spent, so the award falls.
      app.toGallery()
      app.openDayMaze()
      const session = app.session!
      session.useHint()
      session.useHint()
      session.useHint()
      const today = days.dayMazeFor(TODAY)
      const worse = replayRoute(today.maze, planFromRoute(today.route), { createSession: () => session })
      expect(worse.solved).toBe(true)
      expect(session.snapshot.stars).toBeLessThan(3)
      const progress = app.session!.snapshot
      expect(progress.bestStars).toBe(3)
    },
  )
})

describe('the Coach on the Puzzle of the Day', () => {
  /** A drag gesture past the tap thresholds, through the coach's own surface. */
  const dragGesture = (coach: NonNullable<RingMazeApp['coach']>, x: number, y: number): void => {
    coach.pointerDown({ x, y, timestampMs: 0 })
    coach.pointerUp({ x: x + 100, y, timestampMs: 100 })
  }
  /** A tap in place, through the coach's own surface. */
  const tapGesture = (coach: NonNullable<RingMazeApp['coach']>, x: number, y: number): void => {
    coach.pointerDown({ x: x + 3, y: y - 2, timestampMs: 0 })
    coach.pointerUp({ x: x + 2, y: y - 3, timestampMs: 80 })
  }

  it('arms on a fresh device exactly as on the first Maze, and completing it records the flag', () => {
    const { app, progress } = appWith()
    app.openDayMaze()
    const coach = app.coach
    expect(coach).not.toBeNull()
    expect(coach!.step).toBe('drag')
    // The day Maze is a valid first Maze: its gestures teach the game.
    const spout = days.dayMazeFor(TODAY).maze.spout
    dragGesture(coach!, spout.x, spout.y)
    expect(coach!.step).toBe('tap')
    tapGesture(coach!, spout.x, spout.y)
    expect(coach!.step).toBe('done')
    // The flag landed through the app: the coach never returns.
    expect(progress.coachSeen()).toBe(true)
    app.toGallery()
    app.openDayMaze()
    expect(app.coach).toBeNull()
  })

  it('does not arm on a device that has completed the coach', () => {
    const { app } = appWith({ coachSeen: true })
    app.openDayMaze()
    expect(app.coach).toBeNull()
  })

  it('still arms on the story\'s first Maze only', () => {
    const { app, progress } = appWith()
    app.openMaze(0)
    expect(app.coach).not.toBeNull()
    app.toGallery()
    progress.recordSolve(mazeStorageKey('warm-up', 1), 3, 900)
    app.openMaze(1)
    expect(app.coach).toBeNull()
  })
})
