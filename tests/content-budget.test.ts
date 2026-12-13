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
