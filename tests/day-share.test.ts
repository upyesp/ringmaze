import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildDayRegistry, type DayRegistry } from '../src/content/day-registry'
import { DAY_MAZE_LABEL } from '../src/content/day-identity'
import { playedMazes } from '../src/content/played-mazes'
import { replayRoute } from '../src/content/simulate'
import { formatDayShareText, RingMazeApp } from '../src/session/app'
import { GameSession } from '../src/session/game-session'
import { InMemoryProgressAdapter, ProgressStore } from '../src/session/progress'
import { planFromRoute } from './helpers/routes'
import type { UtcClock } from '../src/content/day-calendar'

/**
 * The day solve's Share text (ADR 0025 "The Share", ticket #81): the
 * app hands the Results' Share button exactly what it must hand the
 * share sheet — day number, the fixed "15 June" date label of the day
 * the Attempt is playing, this Attempt's Stars and Solve Time in the
 * Results' own format, and the invitation. The composition is the
 * app's; the template is pinned literally; a Share off a non-day or
 * unsolved Attempt is a composition bug and throws loudly. The sheet
 * itself, the URL and the platform glyph are presentation (ticket #81's
 * share-port and share-icons tests); this file pins the session rule.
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
 * Solving simulates physics for real, so each replay below costs about
 * a second; the budget allows for the handful used here.
 */
const REPLAY_MS = 120_000

/** The day under test: 15 June's Puzzle of the Day (ADR 0025's example). */
const TODAY = 166

/**
 * A clock whose first read answers `first` (the instant the day Maze
 * opens at) and every later read `after` — how a test walks the clock
 * across UTC midnight between open and Share, the straddle the
 * open-instant rule (ADR 0025) must survive.
 */
const straddlingClock = (first: Date, after: Date): UtcClock => {
  let reads = 0
  return () => (reads++ === 0 ? first : after)
}

/** The app under test: the real registry and a pinned clock. */
const appAt = (clock: UtcClock) => {
  const adapter = new InMemoryProgressAdapter()
  const progress = new ProgressStore(adapter)
  const app = new RingMazeApp(mazes, progress, { days, clock })
  return { app, progress }
}

/** Replay the checked-in Route through the app's open day Attempt. */
const replayDay = (app: RingMazeApp): GameSession => {
  const session = app.session!
  const today = days.dayMazeFor(TODAY)
  const result = replayRoute(session.snapshot.maze, planFromRoute(today.route), { createSession: () => session })
  expect(result.solved, 'the checked-in Route must reach Home').toBe(true)
  return session
}

describe('the Share text template', () => {
  it('is the ADR 0025 sentence: day number, date label, Stars glyphs, Solve Time, invitation', () => {
    expect(formatDayShareText(166, '15 June', 3, 6200)).toBe(
      'Ring Maze — Puzzle of the Day #166 (15 June): ⭐⭐⭐ in 6.2s. Can you beat it?',
    )
  })

  it('repeats the ⭐ glyph once per earned Star, down to a single one', () => {
    const one = formatDayShareText(4, '4 January', 1, 91_500)
    expect(one).toBe('Ring Maze — Puzzle of the Day #4 (4 January): ⭐ in 91.5s. Can you beat it?')
  })

  it('carries the Gallery label, so the two surfaces name the Maze alike', () => {
    expect(formatDayShareText(1, '1 January', 2, 10_000)).toContain(`— ${DAY_MAZE_LABEL} #1`)
  })
})

describe('the open day Attempt’s Share text', () => {
  it(
    'names the open day, its date label, and this Attempt’s score in the ADR’s sentence',
    { timeout: REPLAY_MS },
    () => {
      const { app } = appAt(() => new Date(Date.UTC(2026, 5, 15, 12)))
      app.openDayMaze()
      const session = replayDay(app)
      const text = app.dayShareText()
      expect(text.startsWith('Ring Maze — Puzzle of the Day #166 (15 June): ')).toBe(true)
      expect(text.endsWith('. Can you beat it?')).toBe(true)
      // The score is this Attempt's, exactly as the ADR's sentence fixes
      // it: one ⭐ per Star, the Solve Time in the sentence's `6.2s` form
      // (no space before the unit; the HUD's own `6.2 s` is not this text).
      expect(text).toContain('⭐'.repeat(session.snapshot.stars ?? 0))
      expect(text).toContain(` in ${(session.snapshot.solveTimeMs / 1000).toFixed(1)}s. `)
    },
  )

  it(
    'names the day the Attempt is playing, not the clock’s later answer: a midnight straddle keeps the open date',
    { timeout: REPLAY_MS },
    () => {
      const open = new Date(Date.UTC(2026, 5, 15, 23, 59))
      const afterMidnight = new Date(Date.UTC(2026, 5, 16, 0, 1))
      const { app } = appAt(straddlingClock(open, afterMidnight))
      app.openDayMaze()
      expect(app.openDay).toBe(TODAY)
      expect(app.openDayDate).toBe(open)
      replayDay(app)
      expect(app.dayShareText()).toContain('Puzzle of the Day #166 (15 June):')
    },
  )

  it('refuses while no day Maze is open — the button exists only on day Results', () => {
    const { app } = appAt(() => new Date(Date.UTC(2026, 5, 15, 12)))
    expect(() => app.dayShareText()).toThrow(/day/)
  })

  it(
    'refuses before the Attempt is solved — solves share, attempts do not',
    { timeout: REPLAY_MS },
    () => {
      const { app } = appAt(() => new Date(Date.UTC(2026, 5, 15, 12)))
      app.openDayMaze()
      expect(app.phase).toBe('ready')
      expect(() => app.dayShareText()).toThrow(/solved/)
    },
  )

  it(
    'refuses on a solved story Maze — the Share is the day Maze’s alone',
    { timeout: REPLAY_MS },
    () => {
      const { app } = appAt(() => new Date(Date.UTC(2026, 5, 15, 12)))
      expect(app.openMaze(0)).toBe(true)
      const played = mazes[0]!
      const result = replayRoute(app.session!.snapshot.maze, planFromRoute(played.route), {
        createSession: () => app.session!,
      })
      expect(result.solved, 'Warm-Up 1 must reach Home').toBe(true)
      expect(app.openDay).toBeNull()
      expect(() => app.dayShareText()).toThrow(/day/)
    },
  )
})
