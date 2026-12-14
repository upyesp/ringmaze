/**
 * File-mode transcription (one deliberate physics change, ADR 0020):
 * re-solve every committed Maze file as it stands — nudges and all —
 * and print pars/Routes as content data. The files are definitive; the
 * checked-in pars and Routes move with the physics, the placements do
 * not. No file is written, no curation judge runs: the played set is
 * established content, not a fresh admission.
 *
 *   pnpm exec vite build -c vite.cli.config.ts --ssr scripts/mazes-transcribe-files.ts && node dist-cli/mazes-transcribe-files.js
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadMazeFile } from '../src/content/maze-file'
import { TIERS, TIER_RULES, type Tier } from '../src/content/tiers'
import type { Route } from '../src/content/solver'
import { verifyMaze, type CuratedMaze } from '../src/content/verify'

const MAZES_PER_TIER = 10

const curated: CuratedMaze[] = []
const routes: Record<string, Route> = {}
const failures: string[] = []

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
  process.exitCode = 1
}
