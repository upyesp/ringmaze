/**
 * The curation command (spec: "a curation command printing Maze, route
 * and Pars"; ADR 0002: "a curated list of thirty seeds (three Tiers of
 * ten) is verified by a solver").
 *
 *   pnpm curation                         verify the candidate seeds for Warm-Up
 *   pnpm curation --tier traps            … for one Tier (repeatable)
 *   pnpm curation --seeds aldford,rye     verify named seeds
 *   pnpm curation --count 10              stop after N verified seeds per Tier
 *   pnpm curation --json                  machine-readable output instead
 *
 * Every candidate is put through the pipeline — generated at the current
 * generator version, solved, every candidate route validated headlessly
 * — and either printed as verified content (Maze, route, Pars) or
 * reported as discarded, with why. Nothing here ships a Maze: it shows a
 * curator what would ship.
 */
import { generateMaze, GENERATOR_VERSION } from '../src/content/generator'
import type { MazeModel } from '../src/content/maze'
import { solveMaze, type RouteStep, type SolveAttempt } from '../src/content/solver'
import { TIERS, type Tier } from '../src/content/tiers'
import { verifySeed, type VerifiedMaze } from '../src/content/verify'
import { wrapToPi } from '../src/session/geometry'

/** Candidate seed words, tried in this order for each Tier. */
const CANDIDATE_SEEDS = [
  'quiet-harbour', 'bramble', 'aldford', 't-1000', '9-volt',
  'paprika', 'zephyr-42', 'sassafras', 'mistral', 'lantern',
] as const

interface Options {
  readonly tiers: readonly Tier[]
  readonly seeds: readonly string[]
  readonly count: number
  readonly json: boolean
}

function parse(argv: readonly string[]): Options | null {
  const tiers: Tier[] = []
  const seeds: string[] = []
  let count = Infinity
  let json = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = argv[i + 1]
    if (arg === '--help' || arg === '-h') {
      return null
    }
    if (arg === '--tier' && value !== undefined) {
      if (!TIERS.includes(value as Tier)) {
        throw new Error(`unknown Tier "${value}"; choose from ${TIERS.join(', ')}`)
      }
      tiers.push(value as Tier)
      i += 1
    } else if (arg === '--seeds' && value !== undefined) {
      seeds.push(...value.split(',').map((seed) => seed.trim()).filter((seed) => seed !== ''))
      i += 1
    } else if (arg === '--count' && value !== undefined) {
      count = Number(value)
      if (!Number.isInteger(count) || count < 1) {
        throw new Error('--count needs a positive integer')
      }
      i += 1
    } else if (arg === '--json') {
      json = true
    } else {
      throw new Error(`unknown argument "${arg}"`)
    }
  }
  return { tiers: tiers.length > 0 ? tiers : ['warm-up'], seeds: seeds.length > 0 ? seeds : CANDIDATE_SEEDS, count, json }
}

const USAGE = `curation — verify candidate seeds for the Ring Maze

  pnpm curation [--tier <warm-up|traps|against-the-clock>]... [--seeds a,b,c] [--count n] [--json]

Without --tier, Warm-Up is verified. Without --seeds, the built-in candidate
list is used. A candidate is generated at generator v${GENERATOR_VERSION}, solved and
validated; it is printed as verified content or reported as discarded.`

const rad = (value: number): string => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(2)} rad`
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`

function describeMaze(maze: MazeModel): string {
  const outer = maze.outer
  const inner = maze.inner
  const parts = [
    `${outer.outerWall.gates.length} Entry Gate${outer.outerWall.gates.length === 1 ? '' : 's'}`,
    `${outer.innerWall.gates.length} moat Gate${outer.innerWall.gates.length === 1 ? '' : 's'}`,
    `${inner.outerWall.gates.length} Transfer Gate${inner.outerWall.gates.length === 1 ? '' : 's'}`,
    `${inner.innerWall.gates.length} home Gate${inner.innerWall.gates.length === 1 ? '' : 's'}`,
    `Paddles at ${rad(outer.paddles[0]?.angle ?? 0)} / ${rad(inner.paddles[0]?.angle ?? 0)}`,
    `${maze.pockets.length} Pocket${maze.pockets.length === 1 ? '' : 's'}`,
    outer.traps.length === 0 ? 'no Traps' : `${outer.traps.length} Trap${outer.traps.length === 1 ? '' : 's'}`,
    maze.hasTimer ? 'Timer' : 'no Timer',
  ]
  return parts.join(' · ')
}

function describeStep(step: RouteStep, index: number): string {
  const when = index < 2 ? 'before release' : index === 2 ? 'first turn    ' : '              '
  const ring = step.ring === 'outer' ? 'Outer Ring' : 'Inner Ring'
  const gate = `${step.wall} Gate #${step.gateIndex + 1}`
  const what =
    step.role === 'carry'
      ? `Paddle carries the Ball in for ${gate}`
      : `${gate}`
  return `    ${when}  ${ring}  ${what.padEnd(46)} ${rad(step.rotation)}`
}

/**
 * Plan view at the initial angles: 12 o'clock up, the Spout feeding the
 * Entry Gate at the top. '#' is wall, 'E'/'M'/'T'/'h' an Entry, moat,
 * Transfer or home Gate, '|' a Paddle, 'x' a Trap, 'o' a Pocket lip and
 * '*' Home. Cells are 8 stage units wide and 16 high, so the plan keeps
 * its proportions in a terminal.
 */
function plan(maze: MazeModel): string[] {
  const rows: string[] = []
  const cols = 63
  const half = (cols - 1) / 2
  for (let row = -15; row <= 15; row += 1) {
    let line = ''
    for (let col = -half; col <= half; col += 1) {
      const x = col * 8
      const y = row * 16
      const r = Math.hypot(x, y)
      const theta = Math.atan2(y, x)
      line += cell(maze, r, theta)
    }
    rows.push(`    ${line}`)
  }
  const spout = `${' '.repeat(half - 2)}Spout`
  return [`    ${spout}`, ...rows]
}

function cell(maze: MazeModel, r: number, theta: number): string {
  if (r <= 10) {
    return '*'
  }
  const outer = maze.outer
  const inner = maze.inner
  const angular = (thickness: number): number => thickness / Math.max(r, 1)

  // Pockets' lips and Paddles first: they are the landmarks a curator reads.
  for (const pocket of maze.pockets) {
    if (r < pocket.innerRadius || r > pocket.outerRadius) {
      continue
    }
    for (const side of [-1, 1]) {
      if (Math.abs(wrapToPi(theta - (pocket.angle + side * pocket.halfAngle))) <= angular(4)) {
        return 'o'
      }
    }
  }
  for (const paddle of [outer.paddles[0], inner.paddles[0]]) {
    if (paddle === undefined || r < paddle.innerRadius || r > paddle.outerRadius) {
      continue
    }
    if (Math.abs(wrapToPi(theta - paddle.angle)) <= angular(6)) {
      return '|'
    }
  }
  for (const trap of outer.traps) {
    if (r >= trap.innerRadius && r <= trap.outerRadius && Math.abs(wrapToPi(theta - trap.angle)) <= trap.halfAngle) {
      return 'x'
    }
  }
  const walls: ReadonlyArray<readonly [radius: number, letter: string, angles: readonly { angle: number; halfAngle: number }[]]> = [
    [outer.outerWall.radius, 'E', outer.outerWall.gates],
    [outer.innerWall.radius, 'M', outer.innerWall.gates],
    [inner.outerWall.radius, 'T', inner.outerWall.gates],
    [inner.innerWall.radius, 'h', inner.innerWall.gates],
  ]
  for (const [radius, letter, gates] of walls) {
    if (Math.abs(r - radius) > 5) {
      continue
    }
    const gate = gates.find((candidate) => Math.abs(wrapToPi(theta - candidate.angle)) <= candidate.halfAngle)
    return gate === undefined ? '#' : letter
  }
  return ' '
}

function printVerified(verified: VerifiedMaze, started: number): void {
  const { seed, tier, maze, route, pars, validations } = verified
  const elapsed = ((performance.now() - started) / 1000).toFixed(1)
  console.log(`✓ ${seed} — ${tier} (generator v${verified.generatorVersion}, solved in ${elapsed}s)`)
  console.log(`  Maze   ${describeMaze(maze)}`)
  console.log(`  Route  ${route.rotation.toFixed(2)} rad after release, ${validations} candidate${validations === 1 ? '' : 's'} validated`)
  route.steps.forEach((step, index) => {
    console.log(describeStep(step, index))
    if (index === 1) {
      console.log('                release')
    }
  })
  console.log(`  Pars   rotation ${pars.rotationPar.toFixed(2)} rad · solve time ${seconds(pars.solveTimeParMs)}`)
  for (const line of plan(maze)) {
    console.log(line)
  }
  console.log('')
}

function printDiscarded(seed: string, tier: Tier, started: number): void {
  const maze = generateMaze(seed, tier)
  const attempts: SolveAttempt[] = []
  solveMaze(maze, { trace: (attempt) => attempts.push(attempt) })
  const elapsed = ((performance.now() - started) / 1000).toFixed(1)
  const byFailure = new Map<string, number>()
  for (const attempt of attempts) {
    const key = attempt.failure ?? 'solved'
    byFailure.set(key, (byFailure.get(key) ?? 0) + 1)
  }
  const why = [...byFailure.entries()].sort((a, b) => b[1] - a[1]).map(([failure, count]) => `${count} ${failure}`).join(', ')
  console.log(`✗ ${seed} — ${tier}: discarded (${elapsed}s; ${attempts.length} candidates validated, none reached Home: ${why})`)
  console.log('')
}

function main(argv: readonly string[]): number {
  let options: Options | null
  try {
    options = parse(argv)
  } catch (error) {
    console.error((error as Error).message)
    console.error('')
    console.error(USAGE)
    return 2
  }
  if (options === null) {
    console.log(USAGE)
    return 0
  }
  const verified: VerifiedMaze[] = []
  const discarded: string[] = []
  for (const tier of options.tiers) {
    let kept = 0
    for (const seed of options.seeds) {
      if (kept >= options.count) {
        break
      }
      const started = performance.now()
      const result = verifySeed(seed, tier)
      if (result === null) {
        discarded.push(`${seed} (${tier})`)
        if (!options.json) {
          printDiscarded(seed, tier, started)
        }
      } else {
        kept += 1
        verified.push(result)
        if (!options.json) {
          printVerified(result, started)
        }
      }
    }
  }
  if (options.json) {
    console.log(JSON.stringify({ generatorVersion: GENERATOR_VERSION, verified, discarded }, null, 2))
  } else {
    const byTier = options.tiers.map((tier) => `${tier}: ${verified.filter((maze) => maze.tier === tier).length}`)
    console.log(`Verified ${verified.length} Maze${verified.length === 1 ? '' : 'es'} (${byTier.join(', ')}); discarded ${discarded.length}.`)
  }
  return 0
}

process.exitCode = main(process.argv.slice(2))
