/**
 * Shared machinery for the transcription pipelines (ADR 0020, ADR 0025):
 * judging a Maze file's text against its Tier's curation criteria, and
 * the ±1° nudge ladder that repairs a candidate the judge rejects. Both
 * the story transcription (`mazes-transcribe.ts`) and the Day
 * transcription (`day-generate.ts`) walk the same ladder — the repair
 * practice is content history (recorded in each file's provenance), not
 * either script's private rule.
 *
 * Pure functions over file content; no I/O. The caller owns rendering
 * file text (its own meta shape) and the solve budget (the cap on
 * candidates tried).
 */
import { loadMazeFile, MIN_ROUNDED_RIM_PIECE_UNITS, type MazeFileContent } from '../src/content/maze-file'
import { MIN_GAP_UNITS, minOpeningUnits, wallArcs, type MazeModel } from '../src/content/maze'
import type { Tier } from '../src/content/tiers'
import { judgeMaze, verifyMaze, type CurationVerdict } from '../src/content/verify'

/** Copy the content with one position nudged; positions only. The kind
 * is one of paddle:<i>, trap:<i>, gate:<i> (global gate index),
 * jump-from:<i>, jump-to:<i>. */
export function nudgeDegree(content: MazeFileContent, at: { kind: string; index: number }, delta: number): MazeFileContent {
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
export function nudgeSpan(content: MazeFileContent, at: { kind: string; index: number }, delta: number): MazeFileContent {
  const gates = content.gates.map((gate, index) =>
    index === at.index && !(gate.wall === 'rim' && gate.degree === 0) ? { ...gate, span: gate.span + delta } : gate,
  )
  return { ...content, gates }
}

/** Every nudgable position, in repair priority order. */
export function movablePositions(content: MazeFileContent): readonly { kind: string; index: number }[] {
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

/** Every gate's span position, in wall order. */
export function gateSpans(content: MazeFileContent): readonly { kind: string; index: number }[] {
  const moves: { kind: string; index: number }[] = []
  content.gates.forEach((gate, index) => {
    if (gate.wall === 'rim' && gate.degree === 0) {
      return
    }
    moves.push({ kind: `gate:${index}`, index })
  })
  return moves
}

/** Read a moved element out of the start content, for the repair's provenance line. */
export function describeMove(start: MazeFileContent, move: { kind: string; index: number }, delta: number): string {
  const [kind, rawIndex] = [move.kind.split(':')[0]!, Number(move.kind.split(':')[1])]
  const before =
    kind === 'paddle'
      ? start.paddles[rawIndex]!
      : kind === 'trap'
        ? start.traps[rawIndex]!
        : kind.startsWith('jump')
          ? start.jumps[rawIndex]!
          : start.gates[rawIndex]!
  const degree =
    'degree' in before ? before.degree : kind === 'jump-from' ? (before as { from: number }).from : (before as { to: number }).to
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

/**
 * The cheap structural rungs both judges share: the rim's wall-piece
 * floor (ADR 0015, pinned by the content tests) — whole-degree rounding
 * can shave a wall piece below the rung the generator kept, so the gate
 * catches it here and the nudge ladder repairs it like any other
 * rejection — then a hairline opening, rejected without paying for a
 * solve. 'below-min-gap' or null.
 */
export function structuralRejections(maze: MazeModel): 'below-min-gap' | null {
  const rim = maze.outer.outerWall
  const narrowestPiece = Math.min(...wallArcs(rim.gates).map((arc) => arc.span * rim.radius))
  if (narrowestPiece < MIN_ROUNDED_RIM_PIECE_UNITS) {
    return 'below-min-gap'
  }
  const gap = minOpeningUnits(maze)
  if (gap < MIN_GAP_UNITS) {
    return 'below-min-gap'
  }
  return null
}

/**
 * Judge one candidate: parse its file text, then the structural rungs
 * and the Solver + Tier-band judge — the story curation's full ladder.
 * Throws when the text breaks a file rule — callers catch.
 */
export function judgeFileText(text: string, key: string, tier: Tier): { verdict: CurationVerdict; maze: MazeModel } {
  const file = loadMazeFile(text)
  const structural = structuralRejections(file.maze)
  if (structural !== null) {
    return { maze: file.maze, verdict: { key, tier, verified: null, rejection: structural } }
  }
  const verified = verifyMaze(file.maze, key, tier)
  return { maze: file.maze, verdict: judgeMaze(verified, key, tier) }
}

/**
 * The repair ladder's nudge rung (ADR 0020): try every movable position
 * × ±1°, then every gate span ±1°, keeping any candidate the caller's
 * `tryCandidate` accepts (it renders the text, judges it, catches file
 * rules, and owns its solve cap — the Solver costs seconds per
 * candidate). Returns the first accepted candidate, or null when no
 * single nudge repaired it.
 */
export function nudgeRepair<T>(
  start: MazeFileContent,
  tryCandidate: (content: MazeFileContent, nudges: readonly string[]) => T | null,
): T | null {
  for (const move of movablePositions(start)) {
    for (const delta of [1, -1]) {
      const moved = nudgeDegree(start, move, delta)
      if (moved === start) {
        continue
      }
      const fixed = tryCandidate(moved, [describeMove(start, move, delta)])
      if (fixed !== null) {
        return fixed
      }
    }
  }
  for (const move of gateSpans(start)) {
    for (const delta of [1, -1]) {
      const moved = nudgeSpan(start, move, delta)
      const fixed = tryCandidate(moved, [
        `span of gate ${start.gates[move.index]!.wall} ${start.gates[move.index]!.degree} → ${moved.gates[move.index]!.span}`,
      ])
      if (fixed !== null) {
        return fixed
      }
    }
  }
  return null
}
