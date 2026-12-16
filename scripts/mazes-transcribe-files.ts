/**
 * File-mode transcription (one deliberate physics change, ADR 0020):
 * re-solve every committed Maze file as it stands — nudges and all —
 * and print pars/Routes as content data. The files are definitive; the
 * checked-in pars and Routes move with the physics, the placements do
 * not. No file is written, no curation judge runs: the played set is
 * established content, not a fresh admission.
 *
 *   pnpm exec vite build -c vite.cli.config.ts --ssr scripts/mazes-transcribe-files.ts && node dist-cli/mazes-transcribe-files.js
 *
 * The Day collection (ADR 0025) uses the same file-mode rule, chunked
 * because 366 solves are hours of compute:
 *
 *   node dist-cli/mazes-transcribe-files.js --day-from 1 --day-to 60
 *   node dist-cli/mazes-transcribe-files.js --emit
 *
 * A `--day-from/--day-to` run re-solves that inclusive range of
 * `src/content/mazes/day/` files and stages the results as one chunk
 * JSON in `.day-data/` (gitignored, resumable, idempotent — re-running
 * a chunk overwrites its own chunk only). `--emit` merges every staged
 * chunk, requires exactly the full 1–366 coverage, and writes the
 * checked-in data module `src/content/day-set.ts`. A range run without
 * the Tier sections keeps each command bounded; a bare run does the
 * story sixty exactly as before.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadMazeFile } from '../src/content/maze-file'
import {
  DAY_COUNT,
  DAY_NUMBERS,
  dayFileName,
  dayKey,
  dayPad,
} from '../src/content/day-identity'
import { TIERS, TIER_RULES, type Tier } from '../src/content/tiers'
import type { Route } from '../src/content/solver'
import { verifyMaze, type CuratedMaze } from '../src/content/verify'

const MAZES_PER_TIER = 10
const DAY_DIR = join('src', 'content', 'mazes', 'day')
const CHUNK_DIR = '.day-data'

/** One day's file-mode transcription result: the checked-in data. */
interface DayEntry {
  readonly pars: { rotationPar: number; solveTimeParMs: number }
  readonly route: Route
}

interface Options {
  readonly dayFrom: number | null
  readonly dayTo: number | null
  readonly emit: boolean
}

function parse(argv: readonly string[]): Options {
  let dayFrom: number | null = null
  let dayTo: number | null = null
  let emit = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = argv[i + 1]
    if (arg === '--day-from' && value !== undefined) {
      dayFrom = Number(value)
      i += 1
    } else if (arg === '--day-to' && value !== undefined) {
      dayTo = Number(value)
      i += 1
    } else if (arg === '--emit') {
      emit = true
    } else {
      throw new Error(`unknown argument "${arg}"`)
    }
  }
  if (dayFrom !== null || dayTo !== null) {
    const from = dayFrom ?? 1
    const to = dayTo ?? DAY_COUNT
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > DAY_COUNT || from > to) {
      throw new Error(`--day-from/--day-to need 1 ≤ from ≤ to ≤ ${DAY_COUNT}, got ${from}..${to}`)
    }
    return { dayFrom: from, dayTo: to, emit }
  }
  if (emit) {
    return { dayFrom: null, dayTo: null, emit }
  }
  return { dayFrom: null, dayTo: null, emit: false }
}

/** Solve one inclusive day range; stage its chunk and report. */
function transcribeDayRange(from: number, to: number): number {
  const entries: Record<string, DayEntry> = {}
  const failures: string[] = []
  for (const day of DAY_NUMBERS) {
    if (day < from || day > to) {
      continue
    }
    const key = dayKey(day)
    const path = join(DAY_DIR, dayFileName(day))
    const file = loadMazeFile(readFileSync(path, 'utf8'))
    const verified = verifyMaze(file.maze, key, 'warm-up')
    if (verified === null) {
      failures.push(key)
      console.log(`  ✗ ${key}: unsolvable`)
      continue
    }
    entries[key] = { pars: verified.pars, route: verified.route }
    console.log(
      `  ✓ ${key} rotation ${verified.pars.rotationPar.toFixed(2)} rad · solve ${(verified.pars.solveTimeParMs / 1000).toFixed(1)}s`,
    )
  }
  if (!existsSync(CHUNK_DIR)) {
    mkdirSync(CHUNK_DIR, { recursive: true })
  }
  const chunkPath = join(CHUNK_DIR, `day-${dayPad(from)}-${dayPad(to)}.json`)
  const chunk = { from, to, entries }
  writeFileSync(chunkPath, `${JSON.stringify(chunk, null, 2)}\n`)
  console.log(`staged ${Object.keys(entries).length} day${Object.keys(entries).length === 1 ? '' : 's'} → ${chunkPath}`)
  if (failures.length > 0) {
    console.error(`${failures.length} FAILED: ${failures.join(', ')}`)
  }
  return failures.length > 0 ? 1 : 0
}

/** Render a float as a TypeScript literal: the shortest round-tripping form. */
const float = (value: number): string => String(value)

/** Merge every staged chunk into the checked-in data module. */
function emitDaySet(): number {
  if (!existsSync(CHUNK_DIR)) {
    console.error(`no staged chunks in ${CHUNK_DIR}/ — run a --day-from/--day-to range first`)
    return 1
  }
  const entries = new Map<string, DayEntry>()
  const chunks = readdirSync(CHUNK_DIR).filter((name) => /^day-\d{3}-\d{3}\.json$/.test(name)).sort()
  for (const name of chunks) {
    const chunk = JSON.parse(readFileSync(join(CHUNK_DIR, name), 'utf8')) as { entries: Record<string, DayEntry> }
    for (const [key, entry] of Object.entries(chunk.entries)) {
      if (entries.has(key)) {
        console.error(`  ✗ ${key} staged twice (${name} overlaps an earlier chunk)`)
        return 1
      }
      entries.set(key, entry)
    }
  }
  const expected = DAY_NUMBERS.map(dayKey)
  const missing = expected.filter((key) => !entries.has(key))
  const extra = [...entries.keys()].filter((key) => !expected.includes(key))
  if (missing.length > 0 || extra.length > 0) {
    console.error(
      `staged chunks are not the full collection: ${missing.length} missing${missing.length > 0 ? ` (${missing.slice(0, 5).join(', ')}…)` : ''}${extra.length > 0 ? `, ${extra.length} unexpected` : ''}`,
    )
    return 1
  }

  const parsLines = expected.map(
    (key) =>
      `  [${JSON.stringify(key)}, { rotationPar: ${float(entries.get(key)!.pars.rotationPar)}, solveTimeParMs: ${float(entries.get(key)!.pars.solveTimeParMs)} }],`,
  )
  const routeLines = expected.map((key) => {
    const route = entries.get(key)!.route
    const steps = route.steps
      .map(
        (step) =>
          `        { ring: '${step.ring}', wall: '${step.wall}', gateIndex: ${step.gateIndex}, rotation: ${float(step.rotation)}, role: '${step.role}' },`,
      )
      .join('\n')
    return `  [${JSON.stringify(key)}, {\n    steps: [\n${steps}\n    ],\n    rotation: ${float(route.rotation)},\n  }],`
  })

  const module = `/**
 * The Day collection's checked-in pars and Routes (ADR 0025): the
 * file-mode transcription of the shipped Day files, exactly like the
 * story sixty's (played-set.ts). The files are definitive; this data
 * moves with the physics, the placements do not. The Route is content
 * (ADR 0002: it supplies a Maze's Pars and its Hints).
 *
 * Generated by scripts/mazes-transcribe-files.ts --emit from the staged
 * chunks in .day-data/ — do not edit by hand. A Day Maze is scored by
 * Warm-Up's rules but belongs to no Tier and carries no Timer, so only
 * the two pars are stored; there is no timerMs to derive. Keyed by the
 * collection's registry key (day-identity.ts's dayKey, \`day:NNN\`).
 */
import type { Route } from './solver'
import { DAY_NUMBERS, dayKey } from './day-identity'

/** The Solver-derived pars of a Day Maze: beat them for three Stars. */
export interface DayPars {
  readonly rotationPar: number
  readonly solveTimeParMs: number
}

/**
 * The checked-in pars, as produced by the transcription run that
 * re-solved the files (file-mode: the same solve the content tests pin).
 */
const DAY_PARS_ENTRIES: readonly (readonly [string, DayPars])[] = [
${parsLines.join('\n')}
]

/**
 * The checked-in Routes, from the same run as the pars (the solver is
 * deterministic on arm64, so a fresh solve of a file's Maze reproduces
 * every step — pinned by the content tests' canary).
 */
const DAY_ROUTES_ENTRIES: readonly (readonly [string, Route])[] = [
${routeLines.join('\n')}
]

export const DAY_PARS: ReadonlyMap<string, DayPars> = new Map(DAY_PARS_ENTRIES)

export const DAY_ROUTES: ReadonlyMap<string, Route> = new Map(DAY_ROUTES_ENTRIES)

/** The collection's every registry key, in day order — the completeness pin. */
export const DAY_KEYS: readonly string[] = DAY_NUMBERS.map(dayKey)
`
  writeFileSync(join('src', 'content', 'day-set.ts'), module)
  console.log(`wrote src/content/day-set.ts (${entries.size} days)`)
  return 0
}

const curated: CuratedMaze[] = []
const routes: Record<string, Route> = {}
const failures: string[] = []

function transcribeTiers(): number {
  for (const tier of TIERS as readonly Tier[]) {
    for (let number = 1; number <= MAZES_PER_TIER; number++) {
      const key = `${tier}:${number}`
      const path = join('src', 'content', 'mazes', tier, `${String(number).padStart(2, '0')}.maze`)
      const file = loadMazeFile(readFileSync(path, 'utf8'))
      const verified = verifyMaze(file.maze, key, tier)
      if (verified === null) {
        failures.push(key)
        console.log(`  ✗ ${key}: unsolvable`)
        continue
      }
      curated.push({
        tier,
        number,
        contentVersion: 1,
        pars: verified.pars,
        timerMs: TIER_RULES[tier].timer ? verified.pars.solveTimeParMs * 3 : null,
      })
      routes[key] = verified.route
      console.log(
        `  ✓ ${key} rotation ${verified.pars.rotationPar.toFixed(2)} rad · solve ${(verified.pars.solveTimeParMs / 1000).toFixed(1)}s`,
      )
    }
  }

  console.log(JSON.stringify({ contentVersion: 1, curated, routes }, null, 2))
  if (failures.length > 0) {
    console.error(`${failures.length} FAILED: ${failures.join(', ')}`)
    return 1
  }
  return 0
}

function main(argv: readonly string[]): number {
  let options: Options
  try {
    options = parse(argv)
  } catch (error) {
    console.error((error as Error).message)
    return 2
  }
  if (options.emit) {
    return emitDaySet()
  }
  if (options.dayFrom !== null) {
    return transcribeDayRange(options.dayFrom, options.dayTo!)
  }
  return transcribeTiers()
}

try {
  process.exitCode = main(process.argv.slice(2))
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 2
}
