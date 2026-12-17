import { describe, expect, it } from 'vitest'
import { createHandmadeMaze } from '../src/content/maze'
import { loadMazeFile, loadTierMazeFile, serializeMazeFile } from '../src/content/maze-file'
import { MAZE_TEXTS } from '../src/content/maze-texts'
import { verifyMazeBounded } from '../src/content/verify'
import { verifyInWorker, type VerifyWorkerResponse } from '../src/presentation/verify-worker-handler'

/**
 * The worker handler is the production executor's engine (ticket #46;
 * the pinned requirement behind spec #41's "Verifying… must be
 * cancelable and the UI must stay responsive"): it runs the bounded
 * verifier — off the main thread, in the real app — against a posted
 * request and posts back each validated candidate and the outcome.
 * These tests drive it directly, no Worker needed; the wiring that
 * turns it into a worker entry is three lines of glue.
 */

/** A played Maze's file, re-headed as a custom draft — the real payload shape. */
const customWarmUp = (): string => {
  const text = MAZE_TEXTS['./mazes/warm-up/01.maze']!
  const file = loadTierMazeFile(text)
  return serializeMazeFile({ ...file, meta: { ...file.meta, customId: 'abcd1234', name: 'Worker Bait' } })
}

describe('the verify worker handler', () => {
  // Pure real-solver CPU work, twice over (the worker run and the
  // direct answer it is compared against), with no waits at all — a
  // loaded CI box can push it past vitest's 5 s default. Headroom, not
  // a wait the test performs.
  it('runs the verifier on the posted request and posts the outcome', { timeout: 30_000 }, () => {
    const posts: VerifyWorkerResponse[] = []
    const maze = loadMazeFile(customWarmUp()).maze

    verifyInWorker({ maze, key: 'abcd1234', tier: 'warm-up', budgetMs: 30_000 }, (response) => posts.push(response))

    const outcomePost = posts.at(-1)!
    expect(outcomePost.kind).toBe('outcome')
    if (outcomePost.kind !== 'outcome') throw new Error('unreachable')
    expect(outcomePost.outcome.end).toBe('verified')
    // The verification is the content layer's own: same answer as an
    // inline call, ready for the save gate or import flow to persist.
    const direct = verifyMazeBounded(maze, 'abcd1234', 'warm-up')
    expect(JSON.stringify(outcomePost.outcome)).toBe(JSON.stringify(direct))
  })

  it('posts each validated candidate before the outcome (progress ticks ride the same pipe)', () => {
    const posts: VerifyWorkerResponse[] = []
    const maze = createHandmadeMaze()

    verifyInWorker({ maze, key: 'custom-1', tier: 'warm-up', budgetMs: 30_000 }, (response) => posts.push(response))

    const progressPosts = posts.filter((post) => post.kind === 'progress')
    expect(progressPosts.length).toBeGreaterThan(0)
    for (const post of progressPosts) {
      if (post.kind !== 'progress') throw new Error('unreachable')
      // The solver's diagnostics, whatever this candidate's verdict: a
      // plan, a post-rotation, and either a failure stage or null (the
      // stuck hint reads the failed ones; the UI reads them all).
      expect(post.attempt.plan).toBeDefined()
      expect(typeof post.attempt.postRotation).toBe('number')
      expect(post.attempt.failure === null || typeof post.attempt.failure === 'string').toBe(true)
    }
    expect(posts.at(-1)!.kind).toBe('outcome')
  })

  it('the budget bounds the search inside the worker: a spent budget is the outcome', () => {
    // A zero budget validates nothing — the same deterministic refusal a
    // spent 30-second budget produces, without a fake clock. (A clock is
    // the one thing that can never cross the pipe: the worker reads its
    // own performance.now.)
    const posts: VerifyWorkerResponse[] = []
    verifyInWorker(
      { maze: createHandmadeMaze(), key: 'custom-2', tier: 'warm-up', budgetMs: 0 },
      (response) => posts.push(response),
    )
    const outcomePost = posts.at(-1)!
    expect(outcomePost.kind).toBe('outcome')
    if (outcomePost.kind !== 'outcome') throw new Error('unreachable')
    expect(outcomePost.outcome.end).toBe('budget-exceeded')
  })

  it('every response is structured-cloneable: plain data only, functions never cross the pipe', () => {
    const posts: VerifyWorkerResponse[] = []
    verifyInWorker({ maze: createHandmadeMaze(), key: 'custom-3', tier: 'warm-up', budgetMs: 30_000 }, (response) => posts.push(response))
    for (const post of posts) {
      // structuredClone is the exact check a postMessage applies.
      expect(() => structuredClone(post)).not.toThrow()
    }
  })
})
