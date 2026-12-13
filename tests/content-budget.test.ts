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
})
