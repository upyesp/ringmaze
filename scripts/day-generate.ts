/**
 * The Day collection's generation command (ADR 0025): the one-off,
 * deterministic production of the 366 Day Maze files from their named
 * seeds `daily-001`…`daily-366`, through the existing generator at the
 * Warm-Up Tier's ranges.
 *
 *   pnpm exec vite build -c vite.cli.config.ts --ssr scripts/day-generate.ts && node dist-cli/day-generate.js
 *   node dist-cli/day-generate.js --from 1 --to 60      one chunk (inclusive)
 *   node dist-cli/day-generate.js --dry-run             solve + report, write nothing
 *
 * A Day Maze is not curated the way the story sixty were — its seed is
 * fixed by its calendar position, no seed is skipped — so the pipeline
 * is: generate (v4, Warm-Up) → transcribe to whole degrees → judge the
 * file's text against the Warm-Up curation criteria → on rejection,
 * repair by the shared ±1° nudge ladder (file-curation.ts), the repair
 * recorded in the file's provenance. Every file is written only when
 * its text changes, so a chunk re-runs idempotently.
 *
 * After the requested range ships, every Day file on disk (this chunk
 * and earlier ones) is checked for placement uniqueness across the
 * collection — the ADR's uniqueness assertion, run as the collection
 * grows. The exit code is 0 when the whole range shipped unique; 1
 * otherwise, with the offending day named.
 *
 * The checked-in pars and Routes are NOT this command's product: they
 * come from the file-mode transcription of the finished files
 * (`mazes-transcribe-files.ts --day-from N --day-to M`), which re-solves
 * the files as they stand — the files are definitive (ADR 0020).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { GENERATOR_VERSION, generateMaze } from '../src/content/generator'
import { loadMazeFile, serializeMazeFile, toMazeFileContent, type MazeFileContent } from '../src/content/maze-file'
import type { MazeModel } from '../src/content/maze'
import {
  DAY_COLLECTION,
  DAY_COUNT,
  DAY_NUMBERS,
  dayFileName,
  dayKey,
  dayProvenanceLine,
  daySeed,
} from '../src/content/day-identity'
import { nudgeRepair, structuralRejections } from './file-curation'
import { verifyMaze, type CurationVerdict } from '../src/content/verify'
import { STRAIGHT_DROP_ROTATION_PAR, TIER_PAR_BANDS } from '../src/content/pars'

/** A Day Maze's judged state: playable or why not, with its solved pars. */
interface DayJudgement {
  /** null when the Maze is playable. */
  readonly rejection: CurationVerdict['rejection']
  /** The solve's pars when a route exists, else null. */
  readonly pars: { readonly rotationPar: number; readonly solveTimeParMs: number } | null
  /** The parsed Maze model, whatever the verdict. */
  readonly maze: MazeModel
}

/**
 * The Day judge: the curation criteria that guard playability —
 * solvable, no hairline opening, no straight drop — without the story
 * curation's Tier-band rung. A Day Maze's seed is fixed by its calendar
 * position (ADR 0025: no seed is skipped), so a band rejection could
 * neither be skipped away nor repaired by nudging (the band misses by
 * radians of route shape, not rounding degrees) — and the band orders
 * the story Tiers against each other while the Day collection is in no
 * Tier. Out-of-band pars are logged as a warning, not a rejection.
 */
function judgeDayText(text: string, day: number): DayJudgement {
  const file = loadMazeFile(text)
  const structural = structuralRejections(file.maze)
  if (structural !== null) {
    return { rejection: structural, pars: null, maze: file.maze }
  }
  const verified = verifyMaze(file.maze, dayKey(day), 'warm-up')
  if (verified === null) {
    return { rejection: 'unsolvable', pars: null, maze: file.maze }
  }
  if (verified.pars.rotationPar < STRAIGHT_DROP_ROTATION_PAR) {
    return { rejection: 'straight-drop', pars: null, maze: file.maze }
  }
  const band = TIER_PAR_BANDS['warm-up']
  if (
    verified.pars.rotationPar > band.rotationPar[1] ||
    verified.pars.solveTimeParMs > band.solveTimeParMs[1] ||
    verified.pars.solveTimeParMs < band.solveTimeParMs[0]
  ) {
    const top = band.rotationPar[1]
    console.log(`      note: day ${day} sits outside the Warm-Up band (rotation ${verified.pars.rotationPar.toFixed(2)} rad; band tops at ${top.toFixed(1)}) — playable, in no Tier`)
  }
  return { rejection: null, pars: verified.pars, maze: file.maze }
}

const OUT_DIR = join('src', 'content', 'mazes', 'day')

interface Options {
  readonly from: number
  readonly to: number
  readonly dryRun: boolean
}

function parse(argv: readonly string[]): Options {
  let from = 1
  let to = DAY_COUNT
  let dryRun = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = argv[i + 1]
    if (arg === '--from' && value !== undefined) {
      from = Number(value)
      i += 1
    } else if (arg === '--to' && value !== undefined) {
      to = Number(value)
      i += 1
    } else if (arg === '--dry-run') {
      dryRun = true
    } else {
      throw new Error(`unknown argument "${arg}"`)
    }
  }
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > DAY_COUNT || from > to) {
    throw new Error(`--from/--to need 1 ≤ from ≤ to ≤ ${DAY_COUNT}, got ${from}..${to}`)
  }
  return { from, to, dryRun }
}

/** The exact file text for a Day Maze: provenance header, canonical body. */
function render(number: number, content: MazeFileContent, nudges: readonly string[]): string {
  const provenance = [dayProvenanceLine(number, GENERATOR_VERSION), ...nudges.map((nudge) => `# nudged: ${nudge}`)]
  return serializeMazeFile({
    meta: { collection: DAY_COLLECTION, number, provenance },
    content,
  })
}

/** Judge one candidate for a day; throws when the candidate breaks a file rule. */
function attempt(number: number, content: MazeFileContent, nudges: readonly string[]): DayJudgement {
  return judgeDayText(render(number, content, nudges), number)
}

/** A repaired day candidate: its file text, the repair's provenance, its model and pars. */
interface DayRepair {
  readonly text: string
  readonly nudges: readonly string[]
  readonly maze: MazeModel
  readonly pars: { readonly rotationPar: number; readonly solveTimeParMs: number }
}

/**
 * The repair ladder's nudge rung, day edition: the same bounded search
 * the story transcription uses (48 candidates), each accepted repair
 * logged as it is found.
 */
function repairWithNudges(number: number, start: MazeFileContent): DayRepair | null {
  let solves = 0
  const cap = 48
  const consider = (content: MazeFileContent, nudges: readonly string[]): DayRepair | null => {
    if (solves >= cap) {
      return null
    }
    solves += 1
    try {
      const result = attempt(number, content, nudges)
      if (result.rejection !== null || result.pars === null) {
        return null
      }
      return { text: render(number, content, nudges), nudges, maze: result.maze, pars: result.pars }
    } catch {
      return null
    }
  }
  const fixed = nudgeRepair(start, consider)
  if (fixed !== null) {
    console.log(`      nudged: ${fixed.nudges.join('; ')} (${solves} candidate${solves === 1 ? '' : 's'} tried)`)
  } else {
    console.log(`      no single nudge repaired it (${solves} candidates tried)`)
  }
  return fixed
}

function writeDayFile(number: number, text: string, dryRun: boolean): void {
  if (!existsSync(OUT_DIR)) {
    mkdirSync(OUT_DIR, { recursive: true })
  }
  const path = join(OUT_DIR, dayFileName(number))
  const current = existsSync(path) ? readFileSync(path, 'utf8') : null
  if (current !== text && !dryRun) {
    writeFileSync(path, text)
    console.log(`      wrote ${path}`)
  }
}

/**
 * The placement signature of a Day file — everything the language
 * carries, in file order — the collection's uniqueness test (ADR 0025).
 */
function signatureOf(text: string): string {
  const file = loadMazeFile(text)
  return JSON.stringify([
    file.content.gates.map((gate) => [gate.wall, gate.degree, gate.span]),
    file.content.paddles.map((paddle) => [paddle.ring, paddle.degree]),
    file.content.traps.map((trap) => [trap.degree, trap.span]),
    file.content.coves.map((cove) => cove.degree),
    file.content.pocket?.degree,
    file.content.jumps.map((jump) => [jump.from, jump.to]),
  ])
}

function main(argv: readonly string[]): number {
  let options: Options
  try {
    options = parse(argv)
  } catch (error) {
    console.error((error as Error).message)
    return 2
  }

  console.log(`Day collection — generating days ${options.from}–${options.to} from generator v${GENERATOR_VERSION}`)
  let failures = 0
  const startedAll = performance.now()

  for (const day of DAY_NUMBERS) {
    if (day < options.from || day > options.to) {
      continue
    }
    const started = performance.now()
    const maze = generateMaze(daySeed(day), 'warm-up', GENERATOR_VERSION)
    const content = toMazeFileContent(maze)
    let text = render(day, content, [])
    let rejection: string | null = null
    let rotationPar: number | null = null
    let solveTimeParMs: number | null = null
    try {
      const result = attempt(day, content, [])
      rejection = result.rejection
      if (result.pars !== null) {
        rotationPar = result.pars.rotationPar
        solveTimeParMs = result.pars.solveTimeParMs
      }
    } catch (error) {
      rejection = `the file breaks a rule: ${(error as Error).message}`
    }
    if (rejection !== null) {
      const repaired = repairWithNudges(day, content)
      if (repaired === null) {
        console.log(`  ✗ day ${day} (${daySeed(day)}): ${rejection}; nudging could not save it`)
        failures += 1
        continue
      }
      text = repaired.text
      rejection = null
      rotationPar = repaired.pars.rotationPar
      solveTimeParMs = repaired.pars.solveTimeParMs
    }
    writeDayFile(day, text, options.dryRun)
    console.log(
      `  ✓ ${String(day).padStart(3)} ${daySeed(day)} rotation ${(rotationPar ?? 0).toFixed(2)} rad · solve ${((solveTimeParMs ?? 0) / 1000).toFixed(1)}s · ${((performance.now() - started) / 1000).toFixed(1)}s`,
    )
  }

  // Uniqueness across the collection, as it stands on disk: every chunk
  // re-checks everything shipped so far, so a collision is caught the
  // batch it appears in, not after all 366.
  if (existsSync(OUT_DIR)) {
    const seen = new Map<string, number>()
    let duplicates = 0
    for (const name of readdirSync(OUT_DIR).sort()) {
      const mark = signatureOf(readFileSync(join(OUT_DIR, name), 'utf8'))
      const first = seen.get(mark)
      if (first !== undefined) {
        console.error(`  ✗ uniqueness: ${name} repeats day ${first}'s placement`)
        duplicates += 1
        failures += 1
      }
      seen.set(mark, Number(name.slice(0, 3)))
    }
    console.log(`  uniqueness: ${seen.size - duplicates} distinct placements among ${seen.size} files`)
  }

  const elapsed = (performance.now() - startedAll) / 1000
  const shipped = options.to - options.from + 1 - failures
  console.log(`${shipped} day Maze${shipped === 1 ? '' : 's'} generated${failures > 0 ? `, ${failures} FAILED` : ''} · ${elapsed.toFixed(0)}s`)
  return failures === 0 ? 0 : 1
}

try {
  process.exitCode = main(process.argv.slice(2))
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 2
}
