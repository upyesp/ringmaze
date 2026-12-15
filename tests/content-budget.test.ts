import { readdirSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, type MazeModel } from '../src/content/maze'
import { type SolveAttempt, solveMaze } from '../src/content/solver'
import { verifyMaze, verifyMazeBounded, type VerificationOutcome, type VerifiedMaze } from '../src/content/verify'

/**
 * A fake clock for the budget knob (spec #41, Testing Decisions — the
 * budget knob's seam): each reading advances `stepMs` from 0, so a
 * test decides exactly when the budget runs out. No test ever waits.
 */
const fakeClock = (stepMs: number): (() => number) => {
  let now = 0
  return () => {
    const reading = now
    now += stepMs
    return reading
  }
}

/** The Maze whose Transfer can never align — the solver's established no-route fixture. */
const stranded = (): MazeModel => {
  const handmade = createHandmadeMaze()
  return { ...handmade, inner: { ...handmade.inner, outerWall: { ...handmade.inner.outerWall, gates: [] } } }
}

/** Assert the knob's verified end and hand back the VerifiedMaze. */
const expectVerified = (outcome: VerificationOutcome): VerifiedMaze => {
  expect(outcome.end).toBe('verified')
  if (outcome.end !== 'verified') throw new Error(`expected verified, got ${outcome.end}`)
  return outcome.verified
}

describe('the verification budget knob', () => {
  it('verifies a solvable Maze under a budget it never touches', () => {
    const maze = createHandmadeMaze()
    const expected = verifyMaze(maze, 'handmade', 'warm-up')
    expect(expected).not.toBeNull()
    const verified = expectVerified(verifyMazeBounded(maze, 'handmade', 'warm-up', { budgetMs: 60_000 }))
    // The budget adds no behaviour when unspent: same Maze, Route, Pars.
    expect(JSON.stringify(verified)).toBe(JSON.stringify(expected))
  })

  it('keeps the existing contracts when no budget is passed', () => {
    const maze = createHandmadeMaze()
    // verifyMaze and solveMaze keep their shapes for every existing
    // caller (curation, played set, played-content parity).
    expect(verifyMaze(maze, 'handmade', 'warm-up')).not.toBeNull()
    expect(verifyMaze(stranded(), 'stranded', 'warm-up')).toBeNull()
    expect(solveMaze(maze)).not.toBeNull()
    expect(solveMaze(stranded())).toBeNull()
  })

  it('reports no-route — not budget-exceeded — when the solver runs out of candidates', () => {
    // Budget-exceeded must mean "gave up on time", never "no route":
    // the UI builds refused-with-hint vs too-complex on the difference.
    const outcome = verifyMazeBounded(stranded(), 'stranded', 'warm-up', { budgetMs: 60_000 })
    expect(outcome.end).toBe('no-route')
  })

  it('gives up with budget-exceeded on a solvable Maze when the fake clock runs out', () => {
    // The same Maze that verifies above, a budget spent mid-search:
    // each clock reading advances 50 ms, so a 100 ms budget is spent
    // between the first and second candidate validation. The budget
    // must stop the search — not report a route, not report no-route.
    const validated: SolveAttempt[] = []
    const outcome = verifyMazeBounded(createHandmadeMaze(), 'handmade', 'warm-up', {
      budgetMs: 100,
      clock: fakeClock(50),
      trace: (attempt) => validated.push(attempt),
    })
    expect(outcome.end).toBe('budget-exceeded')
    expect(validated).toHaveLength(1)
  })

  it('returns the found Route when the budget runs out during refinement', () => {
    // The candidate cap already has this semantics — the returned route
    // is Rotation-minimal among the candidates searched. A budget that
    // is spent at the same iteration the refinement would end is the
    // same: verification succeeded. 150 ms on the fake clock is spent
    // between the second and third candidate iteration, after the
    // handmade Maze's Route validated on the second.
    const maze = createHandmadeMaze()
    const expected = verifyMaze(maze, 'handmade', 'warm-up')!
    const outcome = verifyMazeBounded(maze, 'handmade', 'warm-up', { budgetMs: 150, clock: fakeClock(50) })
    const verified = expectVerified(outcome)
    expect(JSON.stringify(verified.route)).toBe(JSON.stringify(expected.route))
    expect(JSON.stringify(verified.pars)).toBe(JSON.stringify(expected.pars))
  })

  it('ends at the budget before any validation when nothing is spent yet', () => {
    // The containment guarantee for a pathological input: the clock is
    // checked before every candidate validation, so no validation is
    // ever started once the budget is spent — a budget of 0 validates
    // nothing and refuses at once. No test ever waits.
    const validated: SolveAttempt[] = []
    const outcome = verifyMazeBounded(createHandmadeMaze(), 'handmade', 'warm-up', {
      budgetMs: 0,
      clock: fakeClock(1_000),
      trace: (attempt) => validated.push(attempt),
    })
    expect(outcome.end).toBe('budget-exceeded')
    expect(validated).toHaveLength(0)
  })
})

/**
 * The content budget: the shipped Maze texts and the Day collection's
 * checked-in transcription data are the bundle's content bytes —
 * `maze-texts.ts` inlines them verbatim (ADR 0020), and the data module
 * ships as compiled JS of the same size (ADR 0025). The budget is read
 * from the very files the bundle inlines: raw bytes catch content
 * churn, and the gzipped total is the bundle weight the ADR budgeted
 * (0025: "~+150–200 KB gzipped on a 1.67 MB bundle" for the Day
 * collection's files plus their transcription data — the collection
 * actually adds ~40 KB gz; the envelope stays the ceiling).
 */
describe('the content budget', () => {
  const MAZES_DIR = new URL('../src/content/mazes/', import.meta.url)
  const TIER_DIRS = ['warm-up', 'traps', 'against-the-clock', 'dense', 'ramps', 'black-hole'] as const

  const textsOf = (dir: URL): string[] => readdirSync(dir).map((name) => readFileSync(new URL(name, dir), 'utf8'))
  const bytesOf = (texts: readonly string[]): number => texts.reduce((sum, text) => sum + Buffer.byteLength(text, 'utf8'), 0)
  const gzOf = (texts: readonly string[]): number => gzipSync(Buffer.concat(texts.map((text) => Buffer.from(text, 'utf8')))).length

  const storyTexts = TIER_DIRS.flatMap((tier) => textsOf(new URL(`${tier}/`, MAZES_DIR)))
  const dayTexts = textsOf(new URL('day/', MAZES_DIR))
  const daySetSource = readFileSync(new URL('../src/content/day-set.ts', import.meta.url), 'utf8')

  /** 48 KiB — the sixty's raw text budget (measured: ~40 KB). */
  const STORY_TEXTS_BUDGET = 49_152
  /** 200 KiB — the Day collection's raw text budget (measured: ~176 KB). */
  const DAY_TEXTS_BUDGET = 204_800
  /** 256 KiB — the Day transcription data module's raw budget (measured: ~235 KB). */
  const DAY_DATA_BUDGET = 262_144
  /** The ADR 0025 envelope: the Day collection gzipped, files plus data. */
  const DAY_GZ_ENVELOPE = 200_000

  it('keeps the story sixty’s texts within their budget', () => {
    expect(bytesOf(storyTexts), `${storyTexts.length} story files, raw bytes`).toBeLessThanOrEqual(STORY_TEXTS_BUDGET)
  })

  it('keeps the Day collection’s texts within their budget', () => {
    expect(dayTexts, 'one file per ordinal day').toHaveLength(366)
    expect(bytesOf(dayTexts), '366 day files, raw bytes').toBeLessThanOrEqual(DAY_TEXTS_BUDGET)
  })

  it('keeps the Day transcription data within its budget', () => {
    expect(Buffer.byteLength(daySetSource, 'utf8'), 'day-set.ts, raw bytes').toBeLessThanOrEqual(DAY_DATA_BUDGET)
  })

  it('adds at most the bundle weight ADR 0025 budgeted for the Day collection', () => {
    const dayGz = gzOf(dayTexts) + gzOf([daySetSource])
    expect(dayGz, 'day files + day-set.ts, gzipped bytes').toBeLessThanOrEqual(DAY_GZ_ENVELOPE)
  })
})
