import { describe, expect, it } from 'vitest'
import { loadMazeFile, loadTierMazeFile, serializeMazeFile } from '../src/content/maze-file'
import { MAZE_TEXTS } from '../src/content/maze-texts'
import type { Pars } from '../src/content/pars'
import { playedMazes } from '../src/content/played-mazes'
import type { Route } from '../src/content/solver'
import type { PlayedMaze } from '../src/content/played-mazes'
import type { Tier } from '../src/content/tiers'
import { RingMazeApp } from '../src/session/app'
import { InMemoryProgressAdapter, PROGRESS_STORAGE_KEY, ProgressStore } from '../src/session/progress'
import { planFromRoute } from './helpers/routes'
import { replayRoute } from '../src/content/simulate'

/**
 * Playing Custom Mazes (ADR 0022; spec #41 stories 27–32; ticket T10):
 * a verified Custom opens from its card into an Attempt under its
 * inherited Tier rules, through the same session paths played Mazes use —
 * Pars, Timer and Hints derived from the STORED Route and Pars (story
 * 26: no solve at open, and none at launch), Stars and Bests recorded
 * and read keyed by the custom id, the lifetime total and Celebration
 * untouched. An unverified Custom (an import awaiting its first-open
 * verification) refuses to play: verification gates play.
 *
 * The session seam (spec #41, Testing Decisions): the real app and store
 * over an in-memory adapter, no DOM. Replays use the checked-in route
 * driver; verification itself is T5's suite — here a Custom is *stored*
 * verified or unverified, which is the state the play gate reads.
 */

const mazes = playedMazes()
const warmUp1 = mazes[0]!
const atc1 = mazes.find((played) => played.curated.tier === 'against-the-clock')!
const blackHole1 = mazes.find((played) => played.curated.tier === 'black-hole')!

/** A played Maze's file text, straight from the checked-in set. */
const playedText = (tier: Tier, number: number): string => {
  const text = MAZE_TEXTS[`./mazes/${tier}/${String(number).padStart(2, '0')}.maze`]
  expect(text, `${tier} ${number} ships as a file`).toBeDefined()
  return text!
}

/** A Custom's file text: the Template's file re-headed under a custom id and Maze name. */
const customFile = (sourceText: string, id: string, name: string): string => {
  const file = loadTierMazeFile(sourceText)
  return serializeMazeFile({ ...file, meta: { ...file.meta, customId: id, name } })
}

/** A route that is plausible but solves nothing — for tests that open a
 * Custom and never spend a Hint or replay it. */
const stubRoute: Route = {
  steps: [{ ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' }],
  rotation: 1,
}
const stubPars: Pars = { rotationPar: 5, solveTimeParMs: 5000 }

const appWith = (): { app: RingMazeApp; progress: ProgressStore; adapter: InMemoryProgressAdapter } => {
  const adapter = new InMemoryProgressAdapter()
  const progress = new ProgressStore(adapter)
  return { app: new RingMazeApp(mazes, progress), progress, adapter }
}

/** Store one verified Custom: `template`'s file re-headed under `id`, its
 * checked-in Route and curated Pars carried over unless stubbed. */
const storeVerifiedCustom = (
  progress: ProgressStore,
  template: PlayedMaze,
  id: string,
  parts: { route?: Route; pars?: Pars } = {},
): void => {
  progress.saveCustomMaze(id, {
    fileText: customFile(playedText(template.curated.tier, template.curated.number), id, 'Custom 1'),
    route: parts.route ?? template.route,
    pars: parts.pars ?? template.curated.pars,
  })
}

describe('opening a verified Custom Maze (stories 27, 30)', () => {
  it('opens as a ready Attempt wired to its stored file, Pars and id', () => {
    const { app, progress } = appWith()
    storeVerifiedCustom(progress, warmUp1, 'abcd1234')
    expect(app.phase).toBe('gallery')

    // Customs are always unlocked (story 27): no played-set progress exists.
    expect(app.openCustomMaze('abcd1234')).toBe(true)
    expect(app.phase).toBe('ready')
    const session = app.session
    expect(session).not.toBeNull()
    const snapshot = session!.snapshot
    // The Maze is the Custom's own file, parsed — its parts, its rules.
    expect(snapshot.maze).toEqual(loadMazeFile(progress.customMaze('abcd1234')!.fileText).maze)
    // The Pars are the stored ones, passed through untouched — the same
    // derivation a played Maze's curated entry provides at open.
    expect(snapshot.pars).toBe(warmUp1.curated.pars)
    expect(snapshot.bestStars).toBeNull()
    // The Attempt is the Custom's, not a played Maze's: the open state
    // names the custom id, never a played-set index.
    expect(app.openIndex).toBeNull()
    expect(app.openCustomId).toBe('abcd1234')
  })

  it('carries the inherited Tier for the accent and the stored name for the title', () => {
    const { app, progress } = appWith()
    storeVerifiedCustom(progress, blackHole1, 'abcd1234', { route: stubRoute, pars: stubPars })
    expect(app.openCustomMaze('abcd1234')).toBe(true)
    // The rules (and the accent) are the Template Tier's (story 28).
    expect(app.openTier).toBe('black-hole')
    // The title is the stored Maze name — the same name its card shows.
    expect(app.openLabel).toBe('Custom 1')
  })

  it('never starts the first-run coach on a Custom', () => {
    const { app, progress } = appWith()
    storeVerifiedCustom(progress, warmUp1, 'abcd1234')
    app.openCustomMaze('abcd1234')
    // The coach is the first played Maze's prompt (ticket #15); a Custom
    // is not the campaign's first step, whoever cloned what.
    expect(app.coach).toBeNull()
  })
})

describe('the play gate: verification gates play (story 39; ADR 0022 rejects open-unverified)', () => {
  it('refuses a stored-but-unverified Custom: an import awaiting its first-open verification', () => {
    const { app, progress } = appWith()
    // The import flow stores a parsed Custom the moment it arrives,
    // before any verification (ticket T5): route and pars are null.
    const customId = progress.importCustomMaze(customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1'))
    expect(progress.customMaze(customId)!.route).toBeNull()

    expect(app.openCustomMaze(customId)).toBe(false)
    // The refusal leaves the app where it was: the Gallery, no Attempt.
    expect(app.phase).toBe('gallery')
    expect(app.session).toBeNull()
    expect(app.openCustomId).toBeNull()
  })

  it('opens the same id once its verification has succeeded: the gate is the null Route, not the import', () => {
    const { app, progress } = appWith()
    const customId = progress.importCustomMaze(customFile(playedText('warm-up', 1), 'abcd1234', 'Custom 1'))
    expect(app.openCustomMaze(customId)).toBe(false)

    // The verified verdict saves Route and Pars over the stored entry —
    // exactly the import flow's verified step (ticket T5), driven here
    // through the store it calls.
    progress.saveCustomMaze(customId, {
      fileText: progress.customMaze(customId)!.fileText,
      route: warmUp1.route,
      pars: warmUp1.curated.pars,
    })
    expect(app.openCustomMaze(customId)).toBe(true)
    expect(app.phase).toBe('ready')
  })

  it('refuses an unknown id: callers address Customs by ids a card handed them', () => {
    const { app } = appWith()
    expect(app.openCustomMaze('zzzzzz9')).toBe(false)
    expect(app.phase).toBe('gallery')
    expect(app.session).toBeNull()
  })
})

describe('inherited Tier rules at play (story 28)', () => {
  it('an Against-the-Clock Custom plays with the Timer: three times the STORED Solve Time par', () => {
    const { app, progress } = appWith()
    // The Template Tier's `timer` flag rides the file's `tier` line; the
    // duration derives from the STORED pars, never re-solved.
    const pars = atc1.curated.pars
    progress.saveCustomMaze('abcd1234', {
      fileText: customFile(playedText('against-the-clock', atc1.curated.number), 'abcd1234', 'Custom 1'),
      route: stubRoute,
      pars,
    })
    expect(app.openCustomMaze('abcd1234')).toBe(true)
    expect(app.session!.snapshot.timerRemainingMs).toBe(pars.solveTimeParMs * 3)
  })

  it('a Warm-Up Custom has no Timer, and turning before release spends none of it', () => {
    const { app, progress } = appWith()
    storeVerifiedCustom(progress, warmUp1, 'abcd1234')
    expect(app.openCustomMaze('abcd1234')).toBe(true)
    expect(app.session!.snapshot.timerRemainingMs).toBeNull()
  })

  it('a Black Hole Custom plays under the pull toward the centre', () => {
    const { app, progress } = appWith()
    storeVerifiedCustom(progress, blackHole1, 'abcd1234', { route: stubRoute, pars: stubPars })
    expect(app.openCustomMaze('abcd1234')).toBe(true)
    // The pull is the Maze model's gravity mode, parsed from the file's
    // `gravity centre` — the Template Tier's rule riding the clone.
    expect(app.session!.snapshot.maze.gravityMode).toBe('radial')
  })
})

describe('Hints from the stored Route (stories 26, 29; ADR 0002 applied to customs)', () => {
  it('a spent Hint reveals the stored Route\'s next step, never re-solved', () => {
    const { app, progress } = appWith()
    // The checked-in Warm-Up 1 Route rides the stored entry — the same
    // Route (and so the same Hints) the played Maze carries.
    storeVerifiedCustom(progress, warmUp1, 'abcd1234')
    expect(app.openCustomMaze('abcd1234')).toBe(true)
    const session = app.session!
    session.useHint()
    const reveal = session.snapshot.hint
    expect(reveal).not.toBeNull()
    const step = warmUp1.route.steps[0]!
    expect(reveal).toMatchObject({ ring: step.ring, wall: step.wall, gateIndex: step.gateIndex, role: step.role })
  })
})

/** Solving simulates physics for real; one Warm-Up replay costs about a second. */
const REPLAY_MS = 120_000

describe('solving a Custom: results keyed by the custom id (stories 29–31; ADR 0022)', () => {
  it(
    'records Stars and Best Solve Time under the id, and reads them back on the next open',
    { timeout: REPLAY_MS },
    () => {
      const { app, progress, adapter } = appWith()
      storeVerifiedCustom(progress, warmUp1, 'abcd1234')
      expect(app.openCustomMaze('abcd1234')).toBe(true)
      const session = app.session!

      // Replay the checked-in Route through the app's own Attempt —
      // exactly the game a player plays, driven headlessly.
      const result = replayRoute(session.snapshot.maze, planFromRoute(warmUp1.route), {
        createSession: () => session,
      })
      expect(result.solved, 'the stored Route must reach Home').toBe(true)

      // The exact replay meets both curated pars: three Stars (the same
      // award the played Maze's replay earns, on the same board).
      expect(session.snapshot.stars).toBe(3)
      // Recorded — and read — under the custom id, in the shared bests.
      expect(progress.bestStars('abcd1234')).toBe(3)
      expect(progress.bestSolveTimeMs('abcd1234')).toBe(session.snapshot.solveTimeMs)
      const payload = JSON.parse(adapter.read(PROGRESS_STORAGE_KEY) ?? '{}') as {
        bestStars?: Record<string, number>
        bestSolveTimeMs?: Record<string, number>
      }
      expect(payload.bestStars?.['abcd1234']).toBe(3)
      expect(payload.bestSolveTimeMs?.['abcd1234']).toBe(session.snapshot.solveTimeMs)

      // The same id reads its record back on the next open.
      app.toGallery()
      expect(app.openCustomMaze('abcd1234')).toBe(true)
      expect(app.session!.snapshot.bestStars).toBe(3)
      expect(app.session!.snapshot.bestSolveTimeMs).toBe(session.snapshot.solveTimeMs)
    },
  )

  it(
    'never moves the lifetime total or fires a Celebration: those stay the played set\'s (story 31)',
    { timeout: REPLAY_MS },
    () => {
      const { app, progress } = appWith()
      storeVerifiedCustom(progress, warmUp1, 'abcd1234')
      app.openCustomMaze('abcd1234')
      const session = app.session!
      const result = replayRoute(session.snapshot.maze, planFromRoute(warmUp1.route), {
        createSession: () => session,
      })
      expect(result.solved).toBe(true)

      // The lifetime total counts played keys only: still zero earned.
      expect(app.lifetime()).toEqual({ earned: 0, total: mazes.length * 3 })
      // No completion celebration, no Tier Unlock banner — not even on a
      // boundary-shaped solve: customs are outside the progression.
      const types = session.takeEvents().map((event) => event.type)
      expect(types).toContain('attemptSolved')
      expect(types).not.toContain('gameCompleted')
      expect(types).not.toContain('tierUnlocked')
      expect(session.snapshot.celebratesCompletion).toBe(false)
      expect(session.snapshot.tierUnlock).toBeNull()
      // And none of it was recorded as seen, either.
      expect(progress.tierUnlocksSeen()).toBe(0)
    },
  )
})

describe('the app\'s open state across Custom and played Attempts', () => {
  it('a Custom Attempt has no played-set Next: customs are outside the progression', () => {
    const { app, progress } = appWith()
    storeVerifiedCustom(progress, warmUp1, 'abcd1234')
    app.openCustomMaze('abcd1234')
    expect(app.nextIndex()).toBeNull()
    expect(app.next()).toBe(false)
  })

  it('toGallery abandons a Custom Attempt and clears the open Custom state', () => {
    const { app, progress } = appWith()
    storeVerifiedCustom(progress, warmUp1, 'abcd1234')
    app.openCustomMaze('abcd1234')
    app.toGallery()
    expect(app.phase).toBe('gallery')
    expect(app.session).toBeNull()
    expect(app.openCustomId).toBeNull()
    expect(app.openTier).toBeNull()
    expect(app.openLabel).toBeNull()
  })

  it('opening a played Maze after a Custom swaps the open state, and the other way round', () => {
    const { app, progress } = appWith()
    storeVerifiedCustom(progress, warmUp1, 'abcd1234')
    app.openCustomMaze('abcd1234')
    app.openMaze(0)
    expect(app.openIndex).toBe(0)
    expect(app.openCustomId).toBeNull()
    expect(app.openLabel).toBe('Warm-Up 1')
    expect(app.openTier).toBe('warm-up')

    app.openCustomMaze('abcd1234')
    expect(app.openCustomId).toBe('abcd1234')
    expect(app.openIndex).toBeNull()
    expect(app.openLabel).toBe('Custom 1')
  })
})
