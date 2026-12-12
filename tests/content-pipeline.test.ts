import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, type MazeModel, type TrapModel } from '../src/content/maze'
import { generateMaze, GENERATOR_VERSION, HUB_POCKET_ANGLE, POCKET_ANGLE_DROP_ZONE } from '../src/content/generator'
import { PAR_MARGIN } from '../src/content/pars'
import { solveMaze } from '../src/content/solver'
import { verifyMaze, verifySeed } from '../src/content/verify'
import { TIERS, TIER_RULES, type Tier } from '../src/content/tiers'
import { GameSession } from '../src/session/game-session'
import { wrapToPi } from '../src/session/geometry'

const TICK_MS = 1000 / 60

/** Tap the Spout and let the Maze run for a while; true when the Ball reached Home. */
function releasedReachHome(maze: MazeModel, ms: number): boolean {
  const session = new GameSession(maze)
  session.pointerDown({ x: maze.spout.x + 6, y: maze.spout.y - 4, timestampMs: 0 })
  session.pointerUp({ x: maze.spout.x + 4, y: maze.spout.y - 6, timestampMs: 80 })
  for (let i = 0; i < Math.round(ms / TICK_MS); i++) {
    session.tick(TICK_MS)
  }
  return session.snapshot.ball.state === 'home'
}

/** Thirty seed words: enough layouts that a placement rule cannot pass by luck. */
const SEEDS = [
  'quiet-harbour', 'bramble', 'fourteen', 'loden', 'mistral', 'spindle', 'mirror', 'seven of wands',
  'aldford', 'zephyr-42', 'oubliette', 'quixotic', 'rummage', 'sassafras', 'turntable', 't-1000',
  '9-volt', 'paprika', 'kestrel', 'halcyon', 'inkwell', 'juniper', 'kiln', 'lantern',
  'marble-arch', 'narrowboat', 'octave', 'persephone', 'rye', 'solstice',
] as const

/**
 * Solving simulates physics for real — seconds of it per seed — so the
 * solve-bound tests below allow for it. The sampled-seed sweep solves
 * twelve Mazes: 26 s on an M-series laptop, 74.9 s on the two-core CI
 * runner (run 49041902897), so the budget is for the runner, not for
 * slower code.
 */
const SOLVING_MS = 180_000

/** Seeds whose solves are quick enough for the unit suite, one or two per Tier. */
const SAMPLES: Record<Tier, readonly string[]> = {
  'warm-up': ['bramble', 'quiet-harbour'],
  traps: ['aldford', 'zephyr-42'],
  'against-the-clock': ['9-volt', 'zephyr-42'],
  dense: ['rush-hour', 'gridlock'],
  ramps: ['pogo', 'high-wire'],
  'black-hole': ['pulsar', 'void'],
}

describe('the content pipeline across many seeds', () => {
  it('never opens a straight drop from the Entry Gate under the Spout, in 30 seeds per Tier', () => {
    let checked = 0
    for (const tier of TIERS) {
      for (const seed of SEEDS) {
        const maze = generateMaze(seed, tier)
        // The Entry Gate the Spout feeds is the one at 12 o'clock: the
        // Rings start at angle 0, so the moat-wall Gates sit where they
        // are drawn. None of them may reach the rim Pocket.
        for (const moat of maze.outer.innerWall.gates) {
          expect(Math.abs(wrapToPi(POCKET_ANGLE_DROP_ZONE - moat.angle))).toBeGreaterThan(moat.halfAngle)
          checked += 1
        }
        const entry = maze.outer.outerWall.gates[0]
        expect(entry).toBeDefined()
        expect(Math.abs(wrapToPi(entry!.angle - HUB_POCKET_ANGLE))).toBe(0)
      }
    }
    expect(checked).toBeGreaterThan(200)
  })

  it('never leaves a home Gate within reach of the chute at a Transfer alignment, in 30 seeds per Tier', () => {
    // Alignments before the release are free. If a home Gate sat under
    // the hub chute while a Transfer Gate sat under the rim Pocket, a
    // player could line the Rings up, release, and watch the Ball fall
    // Home: no counted turn at all.
    let checked = 0
    for (const tier of TIERS) {
      for (const seed of SEEDS) {
        const maze = generateMaze(seed, tier)
        for (const transfer of maze.inner.outerWall.gates) {
          const alignment = wrapToPi(POCKET_ANGLE_DROP_ZONE - transfer.angle)
          for (const home of maze.inner.innerWall.gates) {
            const offset = Math.abs(wrapToPi(home.angle + alignment - HUB_POCKET_ANGLE))
            expect(offset, `${tier} ${seed}`).toBeGreaterThan(home.halfAngle + 0.23)
            checked += 1
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(150)
  })

  it('gives sampled seeds of every Tier a validated route, priced with the one margin', () => {
    for (const tier of TIERS) {
      for (const seed of SAMPLES[tier]) {
        const verified = verifySeed(seed, tier)
        expect(verified, `${tier} ${seed}`).not.toBeNull()
        const { maze, route, pars, timer, generatorVersion } = verified!
        expect(generatorVersion).toBe(GENERATOR_VERSION)
        expect(maze.generatorVersion).toBe(GENERATOR_VERSION)
        expect(timer).toBe(TIER_RULES[tier].timer)
        // Release, drop, (carry,) home: two free alignments, then the
        // counted steps, the last of which is a home Gate's arrival.
        // Some turning after the release is always needed.
        expect(route.rotation).toBeGreaterThan(0)
        expect(route.steps[0]?.wall).toBe('entry')
        expect(route.steps[1]?.wall).toBe('transfer')
        expect(route.steps[route.steps.length - 1]).toMatchObject({ wall: 'home', role: 'align' })
        const counted = route.steps.slice(2).reduce((sum, step) => sum + Math.abs(step.rotation), 0)
        expect(route.rotation).toBeCloseTo(counted, 9)
        expect(pars.rotationPar).toBeCloseTo(route.rotation * (1 + PAR_MARGIN), 9)
        expect(pars.solveTimeParMs).toBeGreaterThan(0)
      }
    }
  }, SOLVING_MS)

  it('never lets a release at the initial angles reach Home, in sampled seeds per Tier', () => {
    for (const tier of TIERS) {
      for (const seed of SAMPLES[tier]) {
        // Twelve simulated seconds: the solver's own patience for the
        // rim Pocket plus the Transfer.
        expect(releasedReachHome(generateMaze(seed, tier), 12_000), `${tier} ${seed}`).toBe(false)
      }
    }
  }, SOLVING_MS)

  it('is deterministic: a seed verifies to the same Maze, route and Pars every time', () => {
    const first = verifySeed('bramble', 'warm-up')
    const second = verifySeed('bramble', 'warm-up')
    expect(first).not.toBeNull()
    expect(JSON.stringify(second)).toBe(JSON.stringify(first))
  }, SOLVING_MS)

  it('discards a Maze whose route cannot be simulated to Home', () => {
    // No Transfer Gate: the Ball can never leave the Moat for the Inner Ring.
    const handmade: MazeModel = createHandmadeMaze()
    const stranded: MazeModel = {
      ...handmade,
      inner: { ...handmade.inner, outerWall: { ...handmade.inner.outerWall, gates: [] } },
    }
    expect(solveMaze(handmade)).not.toBeNull()
    expect(verifyMaze(stranded, 'stranded', 'warm-up')).toBeNull()
  }, SOLVING_MS)

  it('never routes the Ball through a Trap: a Trap on the chosen entry path reroutes or discards', () => {
    for (const seed of SAMPLES.traps) {
      const maze = generateMaze(seed, 'traps')
      expect(maze.outer.traps.length).toBeGreaterThan(0)
      const solution = solveMaze(maze)
      expect(solution, seed).not.toBeNull()
      const entry = solution!.route.steps[0]!
      expect(entry.wall).toBe('entry')
      // The Spout's corridor is fixed at 12 o'clock; with the Outer Ring
      // turned by the entry step it sits at this Ring-relative angle.
      const corridor = wrapToPi(HUB_POCKET_ANGLE - entry.rotation)
      const trap: TrapModel = { angle: corridor, halfAngle: 0.2, innerRadius: 160, outerRadius: 210 }
      const trapped: MazeModel = {
        ...maze,
        outer: { ...maze.outer, traps: [...maze.outer.traps, trap] },
      }
      const rerouted = solveMaze(trapped)
      // Either no route is left, or it enters through another Gate —
      // never through the corridor the Trap now covers.
      expect(
        rerouted === null || rerouted.route.steps[0]!.gateIndex !== entry.gateIndex,
        `${seed}: ${JSON.stringify(rerouted?.route.steps[0])}`,
      ).toBe(true)
    }
  }, SOLVING_MS)
})
