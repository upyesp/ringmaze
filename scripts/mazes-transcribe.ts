/**
 * The transcription command (ADR 0020): the generator's authoring mode —
 * emit Maze files in the Maze-file language.
 *
 *   pnpm mazes:transcribe                   transcribe every seed to src/content/mazes/
 *   pnpm mazes:transcribe --tier ramps      one Tier (repeatable)
 *   pnpm mazes:transcribe --nudge ramps:3   repair one Maze by ±1° nudges
 *   pnpm mazes:transcribe --json            also print pars/routes as content data
 *
 * For each seed the pipeline is: generate (v4) → place every element at
 * its nearest whole degree (jumps re-derived: take-off and landing
 * round, the Ramp keeps its recipe shape) → solve the file's Maze with
 * the same Solver curation uses → on rejection, nudge the offending
 * Maze by ±1° (positions first, spans as a second wave; the Entry Gate
 * at 0 never moves) → write the file only when its text changes.
 *
 * The exit code is 0 when every Maze ships and 1 when one could not be
 * saved — its line in the report says why.
 */
import { writeFileSync, existsSync, readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { GENERATOR_VERSION, generateMaze } from '../src/content/generator'
import { MIN_GAP_UNITS, minOpeningUnits, wallArcs } from '../src/content/maze'
import { loadMazeFile, MIN_ROUNDED_RIM_PIECE_UNITS, serializeMazeFile, toMazeFileContent, type MazeFileContent } from '../src/content/maze-file'
import type { MazeModel, PocketModel } from '../src/content/maze'
import { TIERS, TIER_RULES, type Tier } from '../src/content/tiers'
import { judgeMaze, verifyMaze, type CurationVerdict, type CuratedMaze } from '../src/content/verify'
import type { Route } from '../src/content/solver'

/** The played seeds per Tier, in order (the transcription manifest; the
 * files carry them as provenance once written). */
const PLAYED_SEEDS: readonly { readonly tier: Tier; readonly seeds: readonly string[] }[] = [
  { tier: 'warm-up', seeds: ['quiet-harbour', 'bramble', 'aldford', 't-1000', '9-volt', 'paprika', 'zephyr-42', 'sassafras', 'mistral', 'lantern'] },
  { tier: 'traps', seeds: ['bramble', 't-1000', 'paprika', 'zephyr-42', 'sassafras', 'mistral', 'lantern', 'fourteen', 'loden', 'spindle'] },
  { tier: 'against-the-clock', seeds: ['bramble', 'paprika', 'zephyr-42', 'sassafras', 'lantern', 'fourteen', 'loden', 'spindle', 'oubliette', 'kestrel'] },
  { tier: 'dense', seeds: ['rush-hour', 'sardine-tin', 'logjam', 'mosh-pit', 'scrum', 'clutter', 'hoarder', 'packed-lunch', 'gridlock', 'stacked-deck'] },
  { tier: 'ramps', seeds: ['pogo', 'ski-jump', 'trapeze', 'catapult', 'birdman', 'stunt-double', 'air-mail', 'moon-boot', 'high-wire', 'paper-plane'] },
  { tier: 'black-hole', seeds: ['pulsar', 'quasar', 'magnetar', 'dark-star', 'red-shift', 'wormhole', 'nebula', 'warp-nine', 'andromeda', 'callisto'] },
]

const OUT_DIR = 'src/content/mazes'

interface Options {
  readonly tiers: readonly Tier[]
  readonly nudge: string | null
  readonly json: boolean
  readonly dryRun: boolean
}

function parse(argv: readonly string[]): Options {
  const tiers: Tier[] = []
  let nudge: string | null = null
  let json = false
  let dryRun = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = argv[i + 1]
    if (arg === '--tier' && value !== undefined) {
      if (!TIERS.includes(value as Tier)) {
        throw new Error(`unknown Tier "${value}"; choose from ${TIERS.join(', ')}`)
      }
      tiers.push(value as Tier)
      i += 1
    } else if (arg === '--nudge' && value !== undefined) {
      nudge = value
      i += 1
    } else if (arg === '--json') {
      json = true
    } else if (arg === '--dry-run') {
      dryRun = true
    } else {
      throw new Error(`unknown argument "${arg}"`)
    }
  }
  return { tiers: tiers.length > 0 ? tiers : TIERS, nudge, json, dryRun }
}

/** The exact file text for a Maze: provenance header, canonical body. */
function render(metaSeed: string, tier: Tier, number: number, content: MazeFileContent, nudges: readonly string[]): string {
  const label = TIER_RULES[tier].label
  const provenance = [
    `# Maze ${number} · ${label} · transcribed from seed "${metaSeed}" (generator v${GENERATOR_VERSION})`,
    ...nudges.map((nudge) => `# nudged: ${nudge}`),
  ]
  return serializeMazeFile({
    meta: { tier, number, provenance },
    content,
    maze: { centre: { x: 0, y: 0 } } as unknown as MazeModel,
  })
}

/** Copy the content with one position nudged; positions only. The kind
 * is one of paddle:<i>, trap:<i>, gate:<i> (global gate index),
 * jump-from:<i>, jump-to:<i>. */
function nudgeDegree(content: MazeFileContent, at: { kind: string; index: number }, delta: number): MazeFileContent {
  if (at.kind.startsWith('paddle:')) {
    const paddles = content.paddles.map((paddle, index) =>
      index === at.index ? { ...paddle, degree: (paddle.degree + delta + 360) % 360 } : paddle,
    )
    return { ...content, paddles }
  }
  if (at.kind.startsWith('trap:')) {
    const traps = content.traps.map((trap, index) =>
      index === at.index ? { ...trap, degree: (trap.degree + delta + 360) % 360 } : trap,
    )
    return { ...content, traps }
  }
  if (at.kind.startsWith('jump-from:')) {
    const jumps = content.jumps.map((jump, index) =>
      index === at.index ? { ...jump, from: (jump.from + delta + 360) % 360 } : jump,
    )
    return { ...content, jumps }
  }
  if (at.kind.startsWith('jump-to:')) {
    const jumps = content.jumps.map((jump, index) =>
      index === at.index ? { ...jump, to: (jump.to + delta + 360) % 360 } : jump,
    )
    return { ...content, jumps }
  }
  const gates = content.gates.map((gate, index) => {
    if (index !== at.index) {
      return gate
    }
    // The Entry Gate under the Spout never moves.
    if (gate.wall === 'rim' && gate.degree === 0) {
      return gate
    }
    return { ...gate, degree: (gate.degree + delta + 360) % 360 }
  })
  return { ...content, gates }
}

/** Copy the content with one gate's span nudged (the second wave). */
function nudgeSpan(content: MazeFileContent, at: { kind: string; index: number }, delta: number): MazeFileContent {
  const gates = content.gates.map((gate, index) =>
    index === at.index && !(gate.wall === 'rim' && gate.degree === 0) ? { ...gate, span: gate.span + delta } : gate,
  )
  return { ...content, gates }
}

/** Every nudgable position, in repair priority order. */
function movablePositions(content: MazeFileContent): readonly { kind: string; index: number }[] {
  const moves: { kind: string; index: number }[] = []
  content.paddles.forEach((_, index) => moves.push({ kind: `paddle:${index}`, index }))
  content.traps.forEach((_, index) => moves.push({ kind: `trap:${index}`, index }))
  content.gates.forEach((gate, index) => {
    if (gate.wall === 'moat-outer' || gate.wall === 'moat-inner' || gate.wall === 'home' || (gate.wall === 'rim' && gate.degree !== 0)) {
      moves.push({ kind: `gate:${index}`, index })
    }
  })
  content.jumps.forEach((_, index) => {
    moves.push({ kind: `jump-from:${index}`, index })
    moves.push({ kind: `jump-to:${index}`, index })
  })
  return moves
}

interface Attempt {
  readonly content: MazeFileContent
  readonly maze: MazeModel
  readonly verdict: CurationVerdict
}

/** Load + solve + judge one candidate; throws when the candidate breaks a file rule. */
function attempt(metaSeed: string, tier: Tier, number: number, content: MazeFileContent, nudges: readonly string[]): Attempt {
  const text = render(metaSeed, tier, number, content, nudges)
  const file = loadMazeFile(text)
  // The rim's wall-piece floor (ADR 0015, pinned by the content tests):
  // whole-degree rounding can shave a wall piece below the rung the
  // generator kept, so the gate catches it here and the nudge ladder
  // repairs it like any other rejection. The floor is the file
  // format's own (the rung's whole-degree image).
  const rim = file.maze.outer.outerWall
  const narrowestPiece = Math.min(...wallArcs(rim.gates).map((arc) => arc.span * rim.radius))
  if (narrowestPiece < MIN_ROUNDED_RIM_PIECE_UNITS) {
    return {
      content,
      maze: file.maze,
      verdict: { key: `${tier}:${number}`, tier, verified: null, rejection: 'below-min-gap' },
    }
  }
  // A Maze with a hairline opening is rejected without paying for a
  // solve (the same verdict curation's judge would reach).
  const gap = minOpeningUnits(file.maze)
  if (gap < MIN_GAP_UNITS) {
    return {
      content,
      maze: file.maze,
      verdict: { key: `${tier}:${number}`, tier, verified: null, rejection: "below-min-gap" },
    }
  }
  const verified = verifyMaze(file.maze, `${tier}:${number}`, tier)
  const verdict = judgeMaze(verified, `${tier}:${number}`, tier)
  return { content, maze: file.maze, verdict }
}

/**
 * The repair ladder's nudge rung (ADR 0020): try every movable position
 × ±1°, then every gate span ±1°, keeping any candidate that passes.
 * A bounded search — the Solver costs seconds per candidate — capped
 * at 48 candidates before the Maze is reported unrepairable.
 */
function nudgeRepair(metaSeed: string, tier: Tier, number: number, start: MazeFileContent): { text: string; nudges: string[]; verdict: CurationVerdict; maze: MazeModel } | null {
  const describe = (move: { kind: string; index: number }, delta: number): string => {
    const [kind, rawIndex] = [move.kind.split(':')[0]!, Number(move.kind.split(':')[1])]
    const before =
      kind === 'paddle'
        ? start.paddles[rawIndex]!
        : kind === 'trap'
          ? start.traps[rawIndex]!
          : kind.startsWith('jump')
            ? start.jumps[rawIndex]!
            : start.gates[rawIndex]!
    const degree = 'degree' in before ? before.degree : kind === 'jump-from' ? (before as { from: number }).from : (before as { to: number }).to
    const name =
      kind === 'paddle'
        ? `paddle ${start.paddles[rawIndex]!.ring}`
        : kind === 'trap'
          ? `trap`
          : kind.startsWith('jump')
            ? `jump ${kind === 'jump-from' ? 'take-off' : 'landing'}`
            : `gate ${start.gates[rawIndex]!.wall}`
    return `${name} ${degree} → ${(degree + delta + 360) % 360}`
  }

  const positionMoves = movablePositions(start)
  let solves = 0
  const cap = 48
  const consider = (content: MazeFileContent, nudges: string[]): { text: string; nudges: string[]; verdict: CurationVerdict; maze: MazeModel } | null => {
    if (solves >= cap) {
      return null
    }
    solves += 1
    try {
      const result = attempt(metaSeed, tier, number, content, nudges)
      return result.verdict.rejection === null ? { text: render(metaSeed, tier, number, content, nudges), nudges, verdict: result.verdict, maze: result.maze } : null
    } catch {
      return null
    }
  }

  for (const move of positionMoves) {
    for (const delta of [1, -1]) {
      const moved = nudgeDegree(start, move, delta)
      if (moved === start) {
        continue
      }
      const fixed = consider(moved, [describe(move, delta)])
      if (fixed !== null) {
        console.log(`      nudged: ${fixed.nudges.join('; ')} (${solves} candidate${solves === 1 ? '' : 's'} tried)`)
        return fixed
      }
    }
  }
  const gateMoves = content_gateSpans(start)
  for (const move of gateMoves) {
    for (const delta of [1, -1]) {
      const moved = nudgeSpan(start, move, delta)
      const fixed = consider(moved, [`span of gate ${start.gates[move.index]!.wall} ${start.gates[move.index]!.degree} → ${moved.gates[move.index]!.span}`])
      if (fixed !== null) {
        console.log(`      nudged: ${fixed.nudges.join('; ')} (${solves} candidate${solves === 1 ? '' : 's'} tried)`)
        return fixed
      }
    }
  }
  console.log(`      no single nudge repaired it (${solves} candidates tried)`)
  return null
}

/** Every gate's span position, in wall order. */
function content_gateSpans(content: MazeFileContent): readonly { kind: string; index: number }[] {
  const moves: { kind: string; index: number }[] = []
  content.gates.forEach((gate, index) => {
    if (gate.wall === 'rim' && gate.degree === 0) {
      return
    }
    moves.push({ kind: `gate:${index}`, index })
  })
  return moves
}

interface Transcribed {
  readonly tier: Tier
  readonly number: number
  readonly seed: string
  readonly pars: { rotationPar: number; solveTimeParMs: number }
  readonly route: Route
  readonly validations: number
  readonly nudged: boolean
  readonly drift: number
}

/** The worst whole-degree move any element made, gates/paddles/traps/pocket/coves/jump anchors. */
function driftOf(maze: MazeModel, file: MazeModel): number {
  const pairs: [number, number][] = []
  const walls: readonly [typeof maze.outer.outerWall, typeof maze.outer.outerWall][] = [
    [maze.outer.outerWall, file.outer.outerWall],
    [maze.outer.innerWall, file.outer.innerWall],
    [maze.inner.outerWall, file.inner.outerWall],
    [maze.inner.innerWall, file.inner.innerWall],
  ]
  for (const [before, after] of walls) {
    if (before.gates.length !== after.gates.length) {
      return Number.POSITIVE_INFINITY
    }
    before.gates.forEach((gate, index) => {
      pairs.push([gate.angle, after.gates[index]!.angle], [gate.halfAngle, after.gates[index]!.halfAngle])
    })
  }
  for (const ring of ['outer', 'inner'] as const) {
    const before = maze[ring].paddles[0]
    const after = file[ring].paddles[0]
    if (before !== undefined && after !== undefined) {
      pairs.push([before.angle, after.angle])
    }
  }
  maze.outer.traps.forEach((trap, index) => {
    const after = file.outer.traps[index]
    if (after !== undefined) {
      pairs.push([trap.angle, after.angle], [trap.halfAngle, after.halfAngle])
    }
  })
  // File models order pockets [coves…, hub]; generator models slot the
  // hub second — match by angle, not index.
  const unused = new Set(file.pockets)
  maze.pockets.forEach((pocket) => {
    let best: PocketModel | null = null
    for (const candidate of unused) {
      if (best === null || Math.abs(candidate.angle - pocket.angle) < Math.abs(best.angle - pocket.angle)) {
        best = candidate
      }
    }
    if (best !== null && Math.abs(best.angle - pocket.angle) < 0.1) {
      pairs.push([pocket.angle, best.angle])
      unused.delete(best)
    }
  })
  const jumpsOf = (model: MazeModel): readonly { rampEnd: number; chasmEnd: number }[] => model.jumps ?? []
  jumpsOf(maze).forEach((jump, index) => {
    const after = jumpsOf(file)[index]
    if (after !== undefined) {
      pairs.push([jump.rampEnd, after.rampEnd], [jump.chasmEnd, after.chasmEnd])
    }
  })
  let worst = 0
  for (const [before, after] of pairs) {
    const move = Math.abs(before - after) * (180 / Math.PI)
    worst = Math.max(worst, Math.min(move, 360 - move))
  }
  return worst
}

function main(argv: readonly string[]): number {
  let options: Options
  try {
    options = parse(argv)
  } catch (error) {
    console.error((error as Error).message)
    return 2
  }

  const transcribed: Transcribed[] = []
  let failures = 0

  const single = options.nudge !== null ? options.nudge.split(':') : null
  if (single !== null) {
    const [tier, rawNumber] = single as [Tier, string]
    const number = Number(rawNumber)
    const entry = PLAYED_SEEDS.find((played) => played.tier === tier)
    const seed = entry?.seeds[number - 1]
    if (seed === undefined) {
      console.error(`no seed at ${options.nudge}`)
      return 2
    }
    const maze = generateMaze(seed, tier, GENERATOR_VERSION)
    const content = toMazeFileContent(maze)
    const repaired = nudgeRepair(seed, tier, number, content)
    if (repaired === null) {
      return 1
    }
    if (!options.dryRun) {
      writeMazeFile(tier, number, repaired.text)
    }
    const verified = verifyMaze(repaired.maze, `${tier}:${number}`, tier)
    if (verified !== null) {
      transcribed.push({
        tier,
        number,
        seed,
        pars: verified.pars,
        route: verified.route,
        validations: verified.validations,
        nudged: true,
        drift: driftOf(maze, repaired.maze),
      })
    }
    reportJson(transcribed, options.json)
    return 0
  }

  for (const { tier, seeds } of PLAYED_SEEDS) {
    if (!options.tiers.includes(tier)) {
      continue
    }
    console.log(`${TIER_RULES[tier].label} — transcribing from generator v${GENERATOR_VERSION}`)
    for (const [index, seed] of seeds.entries()) {
      const number = index + 1
      const started = performance.now()
      const maze = generateMaze(seed, tier, GENERATOR_VERSION)
      const content = toMazeFileContent(maze)
      let text = render(seed, tier, number, content, [])
      let nudges: string[] = []
      let finalMaze: MazeModel | null = null
      let rejection: string | null = null
      let pars: { rotationPar: number; solveTimeParMs: number } | null = null
      let route: Route | null = null
      let validations = 0
      try {
        const result = attempt(seed, tier, number, content, [])
        finalMaze = result.maze
        rejection = result.verdict.rejection
        if (result.verdict.verified !== null) {
          pars = result.verdict.verified.pars
          route = result.verdict.verified.route
          validations = result.verdict.verified.validations
        }
      } catch (error) {
        rejection = `the file breaks a rule: ${(error as Error).message}`
      }
      if (rejection !== null) {
        const repaired = nudgeRepair(seed, tier, number, content)
        if (repaired === null) {
          console.log(`  ✗ ${tier} ${number} (${seed}): ${rejection}; nudging could not save it`)
          failures += 1
          continue
        }
        text = repaired.text
        nudges = repaired.nudges
        finalMaze = repaired.maze
        rejection = null
        const verified = verifyMaze(repaired.maze, `${tier}:${number}`, tier)
        if (verified !== null) {
          pars = verified.pars
          route = verified.route
          validations = verified.validations
        }
      }
      const file = loadMazeFile(text)
      const drift = finalMaze === null ? Number.POSITIVE_INFINITY : driftOf(maze, file.maze)
      if (!options.dryRun) {
        writeMazeFile(tier, number, text)
      }
      const timer = pars !== null && TIER_RULES[tier].timer ? ` · timer ${(pars.solveTimeParMs * 3 / 1000).toFixed(1)}s` : ''
      console.log(
        `  ✓ ${String(number).padStart(2)} ${seed.padEnd(14)} drift ${drift.toFixed(2)}° · rotation ${(pars?.rotationPar ?? 0).toFixed(2)} rad · solve ${( (pars?.solveTimeParMs ?? 0) / 1000).toFixed(1)}s${timer} · ${((performance.now() - started) / 1000).toFixed(1)}s`,
      )
      if (pars !== null && route !== null) {
        transcribed.push({ tier, number, seed, pars, route, validations, nudged: nudges.length > 0, drift })
      } else {
        failures += 1
      }
    }
    console.log('')
  }

  reportJson(transcribed, options.json)
  console.log(`${transcribed.length} Maze${transcribed.length === 1 ? '' : 's'} transcribed${failures > 0 ? `, ${failures} FAILED` : ''}.`)
  return failures === 0 ? 0 : 1
}

function writeMazeFile(tier: Tier, number: number, text: string): void {
  const dir = join(OUT_DIR, tier)
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
  const path = join(dir, `${String(number).padStart(2, '0')}.maze`)
  const current = existsSync(path) ? readFileSync(path, 'utf8') : null
  if (current !== text) {
    writeFileSync(path, text)
    console.log(`      wrote ${path}`)
  }
}

/** The curated list and Routes as content data, keyed tier:number (the
 * form the played content pins). */
function reportJson(transcribed: readonly Transcribed[], json: boolean): void {
  if (!json) {
    return
  }
  const curated: CuratedMaze[] = transcribed.map((entry) => ({
    tier: entry.tier,
    number: entry.number,
    seed: entry.seed,
    contentVersion: 1,
    pars: entry.pars,
    timerMs: TIER_RULES[entry.tier].timer ? entry.pars.solveTimeParMs * 3 : null,
  }))
  const routes: Record<string, Route> = {}
  for (const entry of transcribed) {
    routes[`${entry.tier}:${entry.number}`] = entry.route
  }
  console.log(JSON.stringify({ contentVersion: 1, curated, routes }, null, 2))
}

try {
  process.exitCode = main(process.argv.slice(2))
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 2
}
