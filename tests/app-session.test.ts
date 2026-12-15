import { describe, expect, it } from 'vitest'
import { dayMazes, dayRegistry, mazeFileFor, playedMazes } from '../src/content/played-mazes'
import { loadMazeFile, serializeMazeFile } from '../src/content/maze-file'
import { verifyMazeBounded } from '../src/content/verify'
import type { SolveAttempt } from '../src/content/solver'
import { cloneCustomText } from '../src/session/custom-mazes'
import { TIERS } from '../src/content/tiers'
import type { VerificationOutcome } from '../src/content/verify'
import { RingMazeApp } from '../src/session/app'
import { mazeLabel, tierSections } from '../src/session/gallery'
import { InMemoryProgressAdapter, mazeStorageKey, PROGRESS_STORAGE_KEY, ProgressStore } from '../src/session/progress'
import { progressionFixture } from './helpers/progression'
import { MAZE_TEXTS } from '../src/content/maze-texts'
import { type VerifyExecutor, type VerifyHandle, type VerifyRequest } from '../src/session/verify-runner'

const mazes = playedMazes()

const app = (record: { key: string; stars: number }[] = [], list: typeof mazes = mazes): { app: RingMazeApp; progress: ProgressStore; adapter: InMemoryProgressAdapter } => {
  const adapter = new InMemoryProgressAdapter()
  const progress = new ProgressStore(adapter)
  for (const { key, stars } of record) {
    progress.recordSolve(key, stars, 1000)
  }
  return { app: new RingMazeApp(list, progress), progress, adapter }
}

describe('the app at boot', () => {
  it('is in the Gallery phase with no Attempt open', () => {
    const { app: fresh } = app()
    expect(fresh.phase).toBe('gallery')
    expect(fresh.session).toBeNull()
    expect(fresh.openIndex).toBeNull()
  })

  it('exposes the gallery cards and lifetime total from its store', () => {
    const { app: fresh, progress } = app()
    fresh.openMaze(0)
    progress.recordSolve(mazeStorageKey('warm-up', 1), 2, 900)
    expect(fresh.cards()).toHaveLength(mazes.length)
    expect(fresh.cards()[0]).toMatchObject({ unlocked: true, bestStars: 2 })
    expect(fresh.lifetime()).toEqual({ earned: 2, total: mazes.length * 3 })
  })
})

describe('opening a Maze from the Gallery', () => {
  it('opens the first Maze scored: pars, storage key and progress wired', () => {
    const { app: fresh } = app()
    expect(fresh.openMaze(0)).toBe(true)
    expect(fresh.phase).toBe('ready')
    expect(fresh.openIndex).toBe(0)
    const session = fresh.session
    expect(session).not.toBeNull()
    const snapshot = session!.snapshot
    expect(snapshot.maze).toBe(mazes[0]!.maze)
    expect(snapshot.pars).toBe(mazes[0]!.curated.pars)
    expect(snapshot.bestStars).toBeNull()
  })

  it('opens with the stored bests already in its snapshot', () => {
    const { app: fresh, progress } = app()
    progress.recordSolve(mazeStorageKey('warm-up', 1), 3, 800)
    fresh.openMaze(0)
    // The same adapter the Attempt records into, read back live.
    expect(fresh.session!.snapshot.bestStars).toBe(3)
  })

  it('opens with the Maze own Timer: none in Warm-Up, full in Against the Clock', () => {
    const { app: fresh } = app()
    fresh.openMaze(0)
    expect(fresh.session!.snapshot.timerRemainingMs).toBeNull()
    // Against the Clock is loaded (its Tier block is last): opening it
    // takes Stars along the way, as the unlock rule demands.
    const atcStart = mazes.findIndex((played) => played.curated.tier === 'against-the-clock')
    expect(atcStart).toBeGreaterThan(0)
    const unlocked = starsThrough(mazes, atcStart)
    const { app: late } = app(unlocked)
    expect(late.openMaze(atcStart)).toBe(true)
    const timerMs = mazes[atcStart]!.curated.timerMs
    expect(timerMs).not.toBeNull()
    // Full until release (ticket #12), and it is the curated entry's Timer.
    expect(late.session!.snapshot.timerRemainingMs).toBe(timerMs)
  })

  it('refuses a locked Maze and stays in the Gallery', () => {
    const { app: fresh } = app()
    expect(fresh.openMaze(1)).toBe(false)
    expect(fresh.phase).toBe('gallery')
    expect(fresh.session).toBeNull()
  })

  it('refuses indexes outside the played set', () => {
    const { app: fresh } = app()
    expect(fresh.openMaze(-1)).toBe(false)
    expect(fresh.openMaze(mazes.length)).toBe(false)
  })

  it('opens a Maze whose previous Maze has a Star, after a reload too', () => {
    const { app: fresh } = app([{ key: mazeStorageKey('warm-up', 1), stars: 1 }])
    expect(fresh.openMaze(1)).toBe(true)
    expect(fresh.session!.snapshot.maze).toBe(mazes[1]!.maze)
  })
})

describe('returning to the Gallery', () => {
  it('closes the Attempt: the app is back at the home screen', () => {
    const { app: fresh } = app()
    fresh.openMaze(0)
    fresh.toGallery()
    expect(fresh.phase).toBe('gallery')
    expect(fresh.session).toBeNull()
    expect(fresh.openIndex).toBeNull()
  })

  it('saves nothing about an abandoned Attempt', () => {
    const { app: fresh, adapter } = app()
    fresh.openMaze(0)
    fresh.toGallery()
    expect(adapter.read(PROGRESS_STORAGE_KEY)).toBeNull()
  })

  it('notifies the presentation of the navigation', () => {
    const { app: fresh } = app()
    let changes = 0
    fresh.onChange = (): void => {
      changes += 1
    }
    fresh.openMaze(0)
    fresh.toGallery()
    expect(changes).toBe(2)
  })
})

/** Stars for the first `count` Mazes of a list, as solves leave them. */
const starsThrough = (list: typeof mazes, count: number): { key: string; stars: number }[] =>
  list.slice(0, count).map((played) => ({ key: mazeStorageKey(played.curated.tier, played.curated.number), stars: 1 }))

describe('the Next button of the results screen', () => {
  it('points at the following Maze', () => {
    const { app: fresh } = app()
    fresh.openMaze(0)
    expect(fresh.nextIndex()).toBe(1)
  })

  it('is offered past the end of the loaded set', () => {
    const { app: fresh } = app()
    fresh.openMaze(mazes.length - 1)
    expect(fresh.nextIndex()).toBeNull()
  })

  it('refuses while the following Maze is locked', () => {
    const { app: fresh } = app()
    fresh.openMaze(0)
    expect(fresh.next()).toBe(false)
    // The Attempt stays open on the same Maze.
    expect(fresh.openIndex).toBe(0)
    expect(fresh.session!.snapshot.maze).toBe(mazes[0]!.maze)
  })

  it('opens the following Maze once the current one has a Star', () => {
    const { app: fresh, progress } = app()
    fresh.openMaze(0)
    // The same store write a solved Attempt makes at Home.
    progress.recordSolve(mazeStorageKey('warm-up', 1), 1, 5000)
    expect(fresh.next()).toBe(true)
    expect(fresh.openIndex).toBe(1)
    expect(fresh.session!.snapshot.maze).toBe(mazes[1]!.maze)
    expect(fresh.phase).toBe('ready')
  })

  it('crosses a Tier boundary: the Next of Warm-Up 10 opens Traps 1', () => {
    const fixture = progressionFixture()
    // Mazes 1-9 unlocked by their predecessors' Stars, then 9 solved.
    const { app: fresh, progress } = app(starsThrough(fixture, 9), fixture)
    fresh.openMaze(9)
    progress.recordSolve(mazeStorageKey('warm-up', 10), 1, 5000)
    expect(fresh.next()).toBe(true)
    expect(fresh.openIndex).toBe(10)
    expect(fresh.session!.snapshot.maze.hasTimer).toBe(false)
    expect(fresh.session!.snapshot.pars).toBe(fixture[10]!.curated.pars)
  })

  it('refuses past the last loaded Maze', () => {
    const fixture = progressionFixture()
    const { app: fresh } = app(starsThrough(fixture, 11), fixture)
    fresh.openMaze(11)
    expect(fresh.nextIndex()).toBeNull()
    expect(fresh.next()).toBe(false)
    // The last Maze stays open.
    expect(fresh.openIndex).toBe(11)
  })
})

describe('resetting progress from the app', () => {
  it('clears every Maze\'s results and re-locks the gallery', () => {
    const { app: fresh, progress } = app([{ key: mazeStorageKey('warm-up', 1), stars: 3 }])
    fresh.openMaze(0)
    fresh.toGallery()
    expect(fresh.lifetime()).toEqual({ earned: 3, total: mazes.length * 3 })
    fresh.resetProgress()
    expect(fresh.lifetime()).toEqual({ earned: 0, total: mazes.length * 3 })
    // The re-lock is coherent in the same stroke: unlocks are the Bests.
    expect(fresh.cards()[1]!.unlocked).toBe(false)
    expect(progress.bestStars(mazeStorageKey('warm-up', 1))).toBeNull()
  })

  it('announces the reset through onChange, so screens refresh', () => {
    const { app: fresh, progress } = app([{ key: mazeStorageKey('warm-up', 1), stars: 2 }])
    let changes = 0
    fresh.onChange = () => {
      changes++
    }
    fresh.resetProgress()
    expect(changes).toBe(1)
    expect(progress.bestStars(mazeStorageKey('warm-up', 1))).toBeNull()
  })
})

describe('the open Maze\u2019s Tier', () => {
  it('answers the open Maze\u2019s Tier for the accent a scene draws with', () => {
    const { app: fresh } = app()
    expect(fresh.openTier).toBeNull()
    fresh.openMaze(0)
    expect(fresh.openTier).toBe('warm-up')
  })

  it('answers the Tier across a Tier boundary', () => {
    const fixture = progressionFixture()
    const { app: fresh } = app(starsThrough(fixture, 10), fixture)
    fresh.openMaze(10)
    expect(fresh.openTier).toBe('traps')
  })
})

describe('the open Maze’s name', () => {
  it('is what its Gallery card is labelled: the Tier’s label and the Maze’s number in it', () => {
    const { app: fresh } = app()
    expect(fresh.openLabel).toBeNull()
    fresh.openMaze(0)
    expect(fresh.openLabel).toBe('Warm-Up 1')
    const firstCard = tierSections(fresh.cards()).flatMap((section) => section.cards)[0]!
    expect(mazeLabel(firstCard.curated.tier, firstCard.curated.number)).toBe('Warm-Up 1')
  })

  it('follows the open Maze across a Tier boundary, and clears at the Gallery', () => {
    const fixture = progressionFixture()
    const { app: fresh } = app(starsThrough(fixture, 10), fixture)
    fresh.openMaze(10)
    expect(fresh.openLabel).toBe('Traps 1')
    fresh.toGallery()
    expect(fresh.openLabel).toBeNull()
  })
})
describe('the app’s Custom Maze surface', () => {
  /** An app whose device has one stored Custom Maze ("Spiral", cloned
   * from Warm-Up 1) with two recorded Stars. */
  const customApp = (): { fresh: RingMazeApp; progress: ProgressStore } => {
    const { app: fresh, progress } = app()
    const template = serializeMazeFile(mazeFileFor(mazes[0]!.curated))
    progress.saveCustomMaze('abc12345', {
      fileText: cloneCustomText(template, 'abc12345', 'Spiral'),
      route: mazes[0]!.route,
      pars: mazes[0]!.curated.pars,
    })
    progress.recordSolve('abc12345', 2, 4321)
    return { fresh, progress }
  }

  it('exposes the gallery sections with the Custom section last', () => {
    const { fresh } = customApp()
    const sections = fresh.sections()
    expect(sections).toHaveLength(TIERS.length + 1)
    expect(sections.at(-1)).toMatchObject({ kind: 'custom' })
    const custom = sections.at(-1)
    if (custom === undefined || custom.kind !== 'custom') {
      throw new Error('no Custom section')
    }
    expect(custom.cards.map((card) => card.name)).toEqual(['Spiral'])
    expect(custom.cards[0]).toMatchObject({ unlocked: true, bestStars: 2 })
  })

  it('deletes a Custom Maze through the store — file and results together — and announces the change', () => {
    const { fresh, progress } = customApp()
    let changes = 0
    fresh.onChange = () => {
      changes += 1
    }
    fresh.deleteCustomMaze('abc12345')
    expect(progress.customIds()).toEqual([])
    expect(progress.bestStars('abc12345')).toBeNull()
    expect(progress.bestSolveTimeMs('abc12345')).toBeNull()
    expect(changes).toBe(1)
  })

  it('refuses to delete a Custom Maze it does not have', () => {
    const { fresh } = customApp()
    expect(() => fresh.deleteCustomMaze('nope0000')).toThrow(/no Custom Maze/)
  })

  it('keeps the lifetime total the played set’s: custom Stars add nothing', () => {
    const { fresh } = customApp()
    expect(fresh.lifetime()).toEqual({ earned: 0, total: mazes.length * 3 })
  })

  it('routes the Custom authoring entries through the editor flow (ticket #50)', () => {
    const { fresh } = customApp()
    // The Edit action: the stored Custom reopens under its own identity.
    fresh.editCustom('abc12345')
    expect(fresh.editor.state.phase).toBe('editing')
    if (fresh.editor.state.phase !== 'editing') throw new Error('unreachable')
    expect(fresh.editor.state.draft.file.meta.name).toBe('Spiral')
    fresh.editor.close()
    // The New card: the Template picker opens.
    fresh.newCustomMaze()
    expect(fresh.editor.state.phase).toBe('picking')
    fresh.editor.close()
  })

  it('shareCustomText hands over the stored file text — what Copy writes (spec story 37)', () => {
    const { fresh, progress } = customApp()
    const stored = progress.customMaze('abc12345')
    expect(stored).not.toBeNull()
    // Exactly the raw Maze file text as stored: the same human-readable
    // format the played set ships, `custom` line and name included.
    expect(fresh.shareCustomText('abc12345')).toBe(stored!.fileText)
    expect(fresh.shareCustomText('abc12345')).toContain('custom abc12345')
  })

  it('refuses to share a Custom Maze it does not have', () => {
    const { fresh } = customApp()
    expect(() => fresh.shareCustomText('nope0000')).toThrow(/no Custom Maze/)
  })

  // The wait is one macrotask tick — exact — but the verdict step runs
  // the real CPU-bound unbounded solver, and a loaded CI box can push
  // that past vitest's 5 s default. Headroom, not a wait the test performs.
  it('announces an import\u2019s store changes — at the storing and the verdict, not every solver tick (ticket #48)', { timeout: 30_000 }, async () => {
    // A scripted executor that emits solver ticks, so the pin can tell
    // the transitions apart from the noise between them.
    const settlers: ((outcome: VerificationOutcome) => void)[] = []
    const capture: { progress: ((attempt: SolveAttempt) => void) | null } = { progress: null }
    const executor: VerifyExecutor = {
      run: (request: VerifyRequest): VerifyHandle => {
        capture.progress = request.onProgress ?? null
        return {
          outcome: new Promise<VerificationOutcome>((resolve) => settlers.push(resolve)),
          abandon: (): void => undefined,
        }
      },
    }
    const adapter = new InMemoryProgressAdapter()
    const fresh = new RingMazeApp(mazes, new ProgressStore(adapter), { verifyExecutor: executor })
    let changes = 0
    fresh.onChange = () => {
      changes += 1
    }

    const text = cloneCustomText(serializeMazeFile(mazeFileFor(mazes[0]!.curated)), 'abcd1234', 'From A Friend')
    fresh.importFlow.present(text)
    // The storing announced: the unverified Maze is on its card now.
    expect(changes).toBe(1)

    // Solver ticks between the transitions are not announcements.
    capture.progress?.({ plan: {}, postRotation: 0, rotation: null, failure: 'drop' } as unknown as SolveAttempt)
    capture.progress?.({ plan: {}, postRotation: 0, rotation: null, failure: 'transfer' } as unknown as SolveAttempt)
    expect(changes).toBe(1)

    const outcome = verifyMazeBounded(loadMazeFile(text).maze, 'abcd1234', 'warm-up')
    if (outcome.end !== 'verified') throw new Error('fixture file did not verify')
    settlers.shift()!(outcome)
    await new Promise((resolve) => setTimeout(resolve, 0))
    // The verdict announced: Route and Pars saved, the card is playable.
    expect(changes).toBe(2)
  })
})

/**
 * The app's Custom Maze flows (ticket #46): the save gate and the
 * import flow are the app's session-layer members, so every screen
 * drives them through the app (no rule decided in the DOM). The
 * executor is injected at composition — the tests below use the inline
 * default and a scripted double; `game.ts` passes the Worker executor.
 */
describe('the app\u2019s custom maze flows', () => {
  const playedWarmUp1 = (): string => MAZE_TEXTS['./mazes/warm-up/01.maze']!

  it('exposes the save gate and the import flow, wired to the app\u2019s own store', () => {
    const adapter = new InMemoryProgressAdapter()
    const fresh = new RingMazeApp(mazes, new ProgressStore(adapter))
    expect(fresh.saveGate.state.phase).toBe('idle')
    expect(fresh.importFlow.state.phase).toBe('idle')

    // The flows write through the same store the app reads: a save the
    // gate persists is a Custom Maze the gallery's data can list.
    const progress = new ProgressStore(adapter)
    const draft = progress.createCustomDraft(playedWarmUp1())
    fresh.saveGate.save(draft)
    expect(fresh.saveGate.state.phase).toBe('verifying')
    fresh.saveGate.cancel()
    expect(fresh.saveGate.state.phase).toBe('cancelled')
    expect(progress.customIds()).toEqual([])
  })

  // The single-tick wait is exact, but the inline default executor runs
  // the real CPU-bound unbounded solver, and a loaded CI box can push
  // that past vitest's 5 s default. Headroom, not a wait the test performs.
  it('a save through the app runs the real verifier and persists the Custom Maze', { timeout: 30_000 }, async () => {
    const adapter = new InMemoryProgressAdapter()
    const fresh = new RingMazeApp(mazes, new ProgressStore(adapter))
    const draft = new ProgressStore(adapter).createCustomDraft(playedWarmUp1())
    fresh.saveGate.save(draft)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(fresh.saveGate.state.phase).toBe('saved')
    // Visible through the app's own gallery data source:
    const progress = new ProgressStore(adapter)
    expect(progress.customIds()).toEqual([draft.customId])
  })

  it('the composition\u2019s executor is what runs the verifications', () => {
    const requests: VerifyRequest[] = []
    const executor: VerifyExecutor = {
      run: (req: VerifyRequest): VerifyHandle => {
        requests.push(req)
        return {
          outcome: new Promise<VerificationOutcome>(() => {}),
          abandon: (): void => undefined,
        }
      },
    }
    const adapter = new InMemoryProgressAdapter()
    const progress = new ProgressStore(adapter)
    const fresh = new RingMazeApp(mazes, progress, { verifyExecutor: executor })
    const draft = progress.createCustomDraft(playedWarmUp1())
    fresh.saveGate.save(draft)
    expect(requests).toHaveLength(1)
    expect(requests[0]!.key).toBe(draft.customId)
    expect(requests[0]!.budgetMs).toBe(30_000)
  })
})

describe('the Puzzle of the Day (ticket #79)', () => {
  /** 15 June 2026 — ordinal day 166, the ADR's example date. */
  const JUNE_15_2026 = new Date(Date.UTC(2026, 5, 15))
  /** 31 December 2028 — a leap year's day 366. */
  const DEC_31_2028 = new Date(Date.UTC(2028, 11, 31))

  /** The app composed with the real Day registry and a test clock —
   * the shipped app composes the same registry with the device clock
   * (game.ts); the seam is the clock, and tests drive it. */
  const dayApp = (clock: () => Date): RingMazeApp => {
    const adapter = new InMemoryProgressAdapter()
    return new RingMazeApp(mazes, new ProgressStore(adapter), { day: dayRegistry, clock })
  }

  it('exposes today’s section first, from the registry through the injected clock', () => {
    const fresh = dayApp(() => JUNE_15_2026)
    const sections = fresh.sections()
    const day = sections[0]
    expect(day).toMatchObject({ kind: 'day', label: 'Puzzle of the Day', dateLabel: '15 June' })
    if (day === undefined || day.kind !== 'day') {
      throw new Error('expected the day section first')
    }
    expect(day.card.day).toBe(166)
    expect(day.card.maze).toBe(dayMazes()[165]!.maze)
    // The progression sections follow unchanged, Custom still last.
    expect(sections.slice(1).map((section) => section.kind)).toEqual([...Array(6).fill('tier'), 'custom'])
  })

  it('reads the clock where the section is built: a later instant offers the later day', () => {
    let now = JUNE_15_2026
    const fresh = dayApp(() => now)
    expect(fresh.sections()[0]).toMatchObject({ kind: 'day' })
    now = DEC_31_2028
    const day = fresh.sections()[0]
    expect(day).toMatchObject({ kind: 'day', dateLabel: '31 December' })
    if (day === undefined || day.kind !== 'day') {
      throw new Error('expected the day section')
    }
    expect(day.card.day).toBe(366)
  })

  it('has no day section when composed without the Day registry', () => {
    const { app: bare } = app()
    expect(bare.sections().map((section) => section.kind)).not.toContain('day')
  })

  it('refuses to open the day Maze until ticket #80 wires the play path', () => {
    const fresh = dayApp(() => JUNE_15_2026)
    expect(() => fresh.openDayMaze()).toThrow(/ticket #80/)
    // The refusal leaves the app where it was.
    expect(fresh.phase).toBe('gallery')
  })
})
