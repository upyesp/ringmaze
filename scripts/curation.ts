/**
 * The curation command — the **authoring aid** for choosing seeds
 * (spec: "Content pipeline — Curation": "a command iterates candidate
 * seeds per Tier in order and keeps the first ten that satisfy:
 * solvable, no straight drop, Traps never on the only viable route, Pars
 * within the Tier's band. Its output is the curated list").
 *
 * Since ADR 0020 the shipped content is Maze files, not seeds: the
 * played set comes from `pnpm mazes:transcribe`, which also solves every
 * file it writes and emits that run's Pars and Routes. This command is
 * how a Tier gets new candidates to transcribe — run it, then transcribe
 * the accepted seeds.
 *
 *   pnpm curation                          all three Tiers, first ten seeds each
 *   pnpm curation --tier traps             one Tier (repeatable)
 *   pnpm curation --count 3                keep fewer per Tier
 *   pnpm curation --seeds aldford,rye      try these candidate words, in order
 *   pnpm curation --details                also print each accepted Maze, route and Pars
 *   pnpm curation --json                   the curated list as content data, routes included
 *
 * A candidate is accepted only when the solver finds a route for its Maze,
 * the route is not a straight drop, every opening clears the minimum gap
 * (ADR 0015's floor), and both Pars lie in the Tier's band.
 * The exit code is 0 when every Tier has its full complement and 1 when
 * the candidates ran out first.
 */
import { GENERATOR_VERSION } from '../src/content/generator'
import { MIN_GAP_UNITS, minOpeningUnits, type MazeModel } from '../src/content/maze'
import type { Route, RouteStep } from '../src/content/solver'
import { TIERS, type Tier } from '../src/content/tiers'
import { type CurationVerdict, type CuratedMaze, curateSeed, toCuratedList, type VerifiedMaze } from '../src/content/verify'
import { wrapToPi } from '../src/session/geometry'

/** Candidate seed words for the launch Tiers, tried in this order. */
const CANDIDATE_SEEDS = [
  'quiet-harbour', 'bramble', 'aldford', 't-1000', '9-volt', 'paprika', 'zephyr-42', 'sassafras',
  'mistral', 'lantern', 'fourteen', 'loden', 'spindle', 'mirror', 'seven of wands', 'oubliette',
  'quixotic', 'rummage', 'turntable', 'kestrel', 'halcyon', 'inkwell', 'juniper', 'kiln',
  'marble-arch', 'narrowboat', 'octave', 'persephone', 'rye', 'solstice',
] as const

/**
 * Candidate seeds for the expansion Tiers, themed per Tier and approved
 * by the owner on 2026-12-11 (ADR 0017): crowding for Dense, flight for
 * Ramps, cosmos for Black Hole. Twelve each — ten to ship, two spare.
 */
const CANDIDATE_SEEDS_BY_TIER: Partial<Record<Tier, readonly string[]>> = {
  dense: [
    'rush-hour', 'sardine-tin', 'logjam', 'mosh-pit', 'scrum', 'clutter',
    'hoarder', 'packed-lunch', 'gridlock', 'full-house', 'wool-pack', 'stacked-deck',
  ],
  ramps: [
    'pogo', 'ski-jump', 'trapeze', 'catapult', 'ejector-seat', 'birdman',
    'stunt-double', 'air-mail', 'moon-boot', 'high-wire', 'leapfrog', 'paper-plane',
    'trampoline', 'slingshot', 'hang-glider',
  ],
  'black-hole': [
    'pulsar', 'quasar', 'magnetar', 'dark-star', 'red-shift', 'wormhole',
    'nebula', 'warp-nine', 'andromeda', 'callisto', 'gravity-well', 'void',
    'singularity', 'event-horizon', 'cosmos', 'eclipse', 'comet', 'meteor',
  ],
}

interface Options {
  readonly tiers: readonly Tier[]
  readonly seeds: readonly string[]
  readonly count: number
  readonly details: boolean
  readonly json: boolean
}

function parse(argv: readonly string[]): Options | null {
  const tiers: Tier[] = []
  const seeds: string[] = []
  let count = 10
  let details = false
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
    } else if (arg === '--details') {
      details = true
    } else if (arg === '--json') {
      json = true
    } else {
      throw new Error(`unknown argument "${arg}"`)
    }
  }
  return { tiers: tiers.length > 0 ? tiers : TIERS, seeds, count, details, json }
}

const USAGE = `curation — pick the seeds that ship, Tier by Tier

  pnpm curation [--tier <warm-up|traps|against-the-clock|dense|ramps|black-hole>]... [--seeds a,b,c]
                [--count n] [--details] [--json]

Candidate seeds are tried in order for each Tier; a seed is kept when the
solver finds a route for its Maze (Traps included), the route is not a
straight drop, every opening clears the minimum gap (ADR 0015), and both
Pars lie in the Tier's band. The first n (default 10) kept per Tier form
the curated list. --details prints each accepted Maze with its route,
Pars and a plan view; --json prints the list as content data with each
Maze's checked-in Route (ADR 0002: the Routes are content, pinned by a
test against fresh solves). Exit code 1 when a Tier runs out of
candidates first.`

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

/** Why a rejected seed is not content, in the curator's words. 'unsolvable'
 * is the only verdict without a built Maze — judgeMaze rejects a generated
 * Maze only after the solver verified it — so the other rejections' lines
 * read that Maze's Pars and openings. */
function explainRejection(verdict: CurationVerdict): string {
  const { rejection, verified } = verdict
  if (rejection === null || rejection === 'unsolvable' || verified === null) {
    return 'no route reached Home'
  }
  switch (rejection) {
    case 'below-min-gap':
      return `an opening spans ${minOpeningUnits(verified.maze).toFixed(2)} units, below the ${MIN_GAP_UNITS}-unit floor (ADR 0015)`
    case 'straight-drop':
      return `a straight drop: rotation par ${verified.pars.rotationPar.toFixed(2)} rad is below the straight-drop threshold`
    case 'par-outside-band':
      return `Pars outside the band: rotation ${verified.pars.rotationPar.toFixed(2)} rad, solve time ${(verified.pars.solveTimeParMs / 1000).toFixed(1)} s`
  }
}

function printDetails(verified: VerifiedMaze, started: number): void {
  const { maze, route, pars, validations } = verified
  console.log(`  Maze   ${describeMaze(maze)}`)
  console.log(`  Route  ${route.rotation.toFixed(2)} rad after release, ${validations} candidate${validations === 1 ? '' : 's'} validated`)
  route.steps.forEach((step: RouteStep, index) => {
    console.log(describeStep(step, index))
    if (index === 1) {
      console.log('                release')
    }
  })
  console.log(`  Pars   rotation ${pars.rotationPar.toFixed(2)} rad · solve time ${seconds(pars.solveTimeParMs)} (solved in ${((performance.now() - started) / 1000).toFixed(1)}s)`)
  for (const line of plan(maze)) {
    console.log(line)
  }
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
  const verdicts: ReturnType<typeof curateSeed>[] = []
  const tried: Record<Tier, number> = {
    'warm-up': 0,
    traps: 0,
    'against-the-clock': 0,
    dense: 0,
    ramps: 0,
    'black-hole': 0,
  }
  for (const tier of options.tiers) {
    let kept = 0
    if (!options.json) {
      console.log(`${tier.charAt(0).toUpperCase()}${tier.slice(1)} — generator v${GENERATOR_VERSION}`)
    }
    for (const seed of options.seeds.length > 0 ? options.seeds : CANDIDATE_SEEDS_BY_TIER[tier] ?? CANDIDATE_SEEDS) {
      if (kept >= options.count) {
        break
      }
      const started = performance.now()
      let verdict: CurationVerdict
      try {
        verdict = curateSeed(seed, tier)
      } catch (error) {
        // A Maze the generator cannot place (every rung of every
        // placement ladder failed) is not content: report and move on.
        verdict = { key: seed, tier, verified: null, rejection: 'unsolvable' }
        verdicts.push(verdict)
        tried[tier] += 1
        if (!options.json) {
          console.log(`  \u2717 ${seed}: the generator could not place the Maze (${(error as Error).message})`)
        }
        continue
      }
      verdicts.push(verdict)
      tried[tier] += 1
      if (verdict.rejection !== null || verdict.verified === null) {
        if (!options.json) {
          console.log(`  ✗ ${seed}: ${explainRejection(verdict)}`)
        }
        continue
      }
      kept += 1
      const { pars } = verdict.verified
      if (!options.json) {
        console.log(`  ✓ ${String(kept).padStart(2)} ${seed}: rotation ${pars.rotationPar.toFixed(2)} rad · solve time ${seconds(pars.solveTimeParMs)}`)
        if (options.details) {
          printDetails(verdict.verified, started)
        }
      }
    }
    if (kept < options.count && !options.json) {
      console.log(`  ⚠ only ${kept} of ${options.count} kept: the ${tried[tier]} candidates ran out`)
    }
    if (!options.json) {
      console.log('')
    }
  }
  const curated = toCuratedList(verdicts)
  const shortfall = options.tiers
    .map((tier) => ({ tier, missing: options.count - curated.filter((maze: CuratedMaze) => maze.tier === tier).length }))
    .filter((entry) => entry.missing > 0)
  if (options.json) {
    // The Routes travel with the curated list (ADR 0002's amendment: the
    // solver's Routes are checked in as content, so runtime never
    // re-solves). Keyed tier:seed — the authoring flow's key; the shipped
    // content's key is tier:number (ADR 0020).
    const routes: Record<string, Route> = {}
    for (const verdict of verdicts) {
      if (verdict.rejection === null && verdict.verified !== null) {
        routes[`${verdict.tier}:${verdict.key}`] = verdict.verified.route
      }
    }
    console.log(
      JSON.stringify(
        {
          generatorVersion: GENERATOR_VERSION,
          curated,
          routes,
          rejected: verdicts
            .filter((verdict) => verdict.rejection !== null)
            .map((verdict) => ({ seed: verdict.key, tier: verdict.tier, rejection: verdict.rejection })),
          shortfall,
        },
        null,
        2,
      ),
    )
  } else {
    console.log('Curated list')
    console.log('  Tier               #  seed             version  rotation par  solve time par  timer')
    // `toCuratedList` carries Tier, number, Pars and Timer; the seed and
    // the generator version live on the accepted verdict that produced
    // each entry. Match each Tier's accepted verdicts in order.
    const accepted = new Map<Tier, CurationVerdict[]>()
    for (const verdict of verdicts) {
      if (verdict.rejection === null && verdict.verified !== null) {
        accepted.set(verdict.tier, [...(accepted.get(verdict.tier) ?? []), verdict])
      }
    }
    for (const maze of curated) {
      const verdict = accepted.get(maze.tier)?.shift()
      const timer = maze.timerMs === null ? '—' : seconds(maze.timerMs)
      console.log(
        `  ${maze.tier.padEnd(18)} ${String(maze.number).padStart(2)} ${(verdict?.key ?? '?').padEnd(16)} ${String(verdict?.verified?.contentVersion ?? 0).padStart(7)}  ${`${maze.pars.rotationPar.toFixed(2)} rad`.padStart(13)}  ${seconds(maze.pars.solveTimeParMs).padStart(14)}  ${timer}`,
      )
    }
    console.log(`${curated.length} ${curated.length === 1 ? 'Maze' : 'Mazes'} curated.`)
  }
  return shortfall.length === 0 ? 0 : 1
}

process.exitCode = main(process.argv.slice(2))
