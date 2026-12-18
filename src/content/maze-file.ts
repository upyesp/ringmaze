import { deepFreeze, MIN_GAP_UNITS, type GateModel, type JumpModel, type MazeModel, type PaddleModel, type PocketModel, type TrapModel } from './maze'
import { JUMP_FLOOR_RADIUS, JUMP_RAMP_SPAN_RAD, JUMP_RISE_UNITS, RECIPE } from './recipe'
import { TIER_RULES, TIERS, type Tier, type TierRules } from './tiers'
import { wrapToPi } from '../session/geometry'

/**
 * The Maze file loader (spec: `docs/maze-language.md`, ADR 0020): the
 * only way the game builds a Maze. A Maze file is the definitive
 * definition of one Maze — short, whole-number text a player can read.
 *
 * The loader is strict but friendly: a file that breaks a rule fails
 * with a plain-English error naming the line. Whether the Maze is
 * *good* — solvable, no straight drop, Pars in its Tier's band, every
 * opening visible — is Curation's job (the content tests pin it), not
 * the loader's. Custom Mazes use the same language (ADR 0022): a
 * `custom <id>` line marks a file player-authored and a `name` line
 * carries the author's name. Day Mazes declare themselves with a
 * `collection day` line (ADR 0025): a file's identity is one
 * collection — a `tier` line or a `collection` line, never both — and
 * one parser validates every kind.
 *
 * Degrees are whole numbers clockwise from 12 o'clock; the model's
 * radians are `wrapToPi((D − 90) × π / 180)` — exact in floating point
 * and deterministic across platforms (ADR 0001). Files carry
 * placement; the shapes come from the shared recipe (`recipe.ts`).
 */

/** The Maze-file language version, carried by every file-built Maze. */
export const MAZE_FILE_VERSION = 1

/**
 * The narrowest rim wall piece a Maze file may leave (ADR 0020).
 *
 * The generator's separation ladder keeps rim wall pieces at least
 * {@link MIN_GAP_UNITS} (16.68 units) wide, but a file carries whole
 * degrees, so rounding can shave up to one degree of arc — half a
 * degree at each end. The floor is therefore the first rung's
 * whole-degree image at the Rim: 16.68 − 3.84 = 12.84 units, still more
 * than three times the ladder's last rung and plainly drawn.
 */
export const MIN_ROUNDED_RIM_PIECE_UNITS = MIN_GAP_UNITS - (Math.PI / 180) * RECIPE.rim

/** A file's wall word; the wall implies which Ring turns its Gates. */
export type WallWord = 'rim' | 'moat-outer' | 'moat-inner' | 'home'

/** One parsed line of placement, with the line number for error messages. */
export interface GateEntry {
  readonly wall: WallWord
  readonly degree: number
  readonly span: number
  readonly line: number
}

export interface PaddleEntry {
  readonly ring: 'outer' | 'inner'
  readonly degree: number
  readonly line: number
}

export interface TrapEntry {
  readonly degree: number
  readonly span: number
  readonly line: number
}

export interface BlockerEntry {
  readonly degree: number
  readonly line: number
}

export interface JumpEntry {
  /** The take-off cliff's degree: the Ball leaves the Ramp here. */
  readonly from: number
  /** The landing degree: the floor resumes here. */
  readonly to: number
  readonly line: number
}

/** A file's placement, in file order. This is what a nudge repairs. */
export interface MazeFileContent {
  readonly gates: readonly GateEntry[]
  readonly paddles: readonly PaddleEntry[]
  readonly traps: readonly TrapEntry[]
  readonly blockers: readonly BlockerEntry[]
  readonly pocket: BlockerEntry | undefined
  readonly jumps: readonly JumpEntry[]
  /** The `timer on` lines' numbers (the flag's consistency is the Tier's rule). */
  readonly timerLines: readonly number[]
  /** The `gravity centre` lines' numbers. */
  readonly gravityLines: readonly number[]
}

/** A non-Tier collection a Maze file may declare (ADR 0025). */
export type MazeCollection = 'day'

/** A Tier file's identity: its Tier, its number in the Tier, its header comments. */
export interface TierMazeFileMeta {
  readonly tier: Tier
  /** A Tier file declares no non-Tier collection — the union's discriminant. */
  readonly collection?: never
  readonly number: number
  /** The header comment lines, verbatim (provenance, nudges). */
  readonly provenance: readonly string[]
  /** The `custom` line's id, marking the file player-authored (ADR 0022); played files carry none. */
  readonly customId?: string
  /** The `name` line's text, the author's Maze name, verbatim; the "Custom 1" default is not the parser's job. */
  readonly name?: string
}

/**
 * A Day file's identity (ADR 0025): the Day collection, the day number, its header comments.
 *
 * `customId` and `name` are `never` here, not merely absent: the parser
 * refuses a `custom` line (a Day Maze is not player-authored) and a
 * `name` line (its label is the Puzzle of the Day and the day's date)
 * on a Day file — pinned by tests — so neither identity can ever
 * populate, and the type refuses the values just as the grammar
 * refuses the lines.
 */
export interface DayMazeFileMeta {
  /** A Day Maze belongs to no Tier — Warm-Up's ranges, none of a Tier's identity. */
  readonly tier?: never
  readonly collection: MazeCollection
  readonly number: number
  /** The header comment lines, verbatim (provenance, nudges). */
  readonly provenance: readonly string[]
  /** Never populated: the parser refuses a `custom` line on a Day file. */
  readonly customId?: never
  /** Never populated: the parser refuses a `name` line on a Day file. */
  readonly name?: never
}

/** A Maze file's identity: whichever collection the file itself declares (ADR 0020). */
export type MazeFileMeta = TierMazeFileMeta | DayMazeFileMeta

/** One parsed Maze file: its identity, its placement, and the Maze it builds. */
export interface MazeFile {
  readonly meta: MazeFileMeta
  readonly content: MazeFileContent
  readonly maze: MazeModel
}

/** A parsed file whose identity is a Tier: a played Maze's or a Custom Maze's. */
export interface TierMazeFile extends MazeFile {
  readonly meta: TierMazeFileMeta
}

/** A parsed file whose identity is the Day collection (ADR 0025). */
export interface DayMazeFile extends MazeFile {
  readonly meta: DayMazeFileMeta
}

/** A whole-degree position converted to the model's radians. */
export function degreeToRadians(degree: number): number {
  return wrapToPi(((degree - 90) * Math.PI) / 180)
}

/** A model angle converted to its whole degree clockwise from 12 o'clock. */
export function radiansToDegrees(angle: number): number {
  return (((Math.round(wrapToPi(angle) * (180 / Math.PI)) + 90) % 360) + 360) % 360
}

/** A whole-degree span converted to the model's half-angle radians. */
export function spanToHalfAngle(span: number): number {
  return (span * Math.PI) / 360
}

/** A model half-angle converted to its whole-degree span. */
export function halfAngleToSpan(halfAngle: number): number {
  return Math.round((halfAngle * 360) / Math.PI)
}

/**
 * A Maze file that breaks a rule: the loader's only failure mode. The
 * message reads like a helpful human — it names the line, quotes what
 * was there, and says what would be right.
 */
export class MazeFileError extends Error {
  /** The 1-based file line the error is about; 0 for whole-file rules. */
  readonly line: number

  constructor(line: number, message: string) {
    super(line === 0 ? message : `Line ${line}: ${message}`)
    this.name = 'MazeFileError'
    this.line = line
  }
}

/** The keywords a line may start with, for "did you mean" hints. */
const KEYWORDS = ['maze', 'tier', 'collection', 'custom', 'name', 'timer', 'gravity', 'gate', 'paddle', 'trap', 'blocker', 'pocket', 'jump'] as const

/** A custom line's id: short lowercase alphanumeric (the Custom Maze's stable identity, ADR 0022).
 * Exported for the Session layer's id minter, which must emit ids inside this very grammar. */
export const CUSTOM_ID_PATTERN = /^[a-z0-9]{6,16}$/
/** A name line's longest carry: a Card label, not a file's content. */
const MAX_NAME_CHARACTERS = 60

/** Edit distance ≤ 2, for close-miss keyword hints only. */
const closeTo = (word: string, keyword: string): boolean => {
  if (Math.abs(word.length - keyword.length) > 2) {
    return false
  }
  const distance: number[][] = Array.from({ length: word.length + 1 }, () => [])
  for (let j = 0; j <= keyword.length; j++) {
    distance[0]![j] = j
  }
  for (let i = 1; i <= word.length; i++) {
    distance[i]![0] = i
    for (let j = 1; j <= keyword.length; j++) {
      const substitution = distance[i - 1]![j - 1]! + (word[i - 1] === keyword[j - 1] ? 0 : 1)
      distance[i]![j] = Math.min(distance[i - 1]![j]! + 1, distance[i]![j - 1]! + 1, substitution)
    }
  }
  return distance[word.length]![keyword.length]! <= 2
}

const WALL_WORDS: readonly WallWord[] = ['rim', 'moat-outer', 'moat-inner', 'home']

/** Parse an `at` value: a whole degree, or a clock hour ("3 o'clock"). */
function parseAngle(text: string, line: number): number {
  const clock = text.match(/^(\d+)\s+o'?clock$/)
  if (clock !== null) {
    const hour = Number(clock[1])
    if (hour < 1 || hour > 12) {
      throw new MazeFileError(line, `clock hours run 1 to 12, not "${text}" — write the degrees for anything off the hour`)
    }
    return (hour % 12) * 30
  }
  if (!/^\d+$/.test(text)) {
    throw new MazeFileError(line, `"${text}" is not a whole number — positions are whole degrees clockwise from 12 o'clock (0 is up, 90 is 3 o'clock)`)
  }
  const degree = Number(text)
  if (degree > 359) {
    throw new MazeFileError(line, `${degree} is past one full turn — positions run 0 to 359 degrees clockwise from 12 o'clock`)
  }
  return degree
}

/** Parse a `span` value: a whole degree, at least 1. */
function parseSpan(text: string, line: number, what: string): number {
  if (!/^\d+$/.test(text)) {
    throw new MazeFileError(line, `"${text}" is not a whole number — a ${what}'s span is a whole number of degrees`)
  }
  return Number(text)
}

const GATE_PATTERN = /^gate\s+(\S+)\s+at\s+(\S+(?:\s+o'?clock)?)\s*,\s*span\s+(\S+)$/
const PADDLE_PATTERN = /^paddle\s+(outer|inner)\s+at\s+(\S+(?:\s+o'?clock)?)$/
const TRAP_PATTERN = /^trap\s+at\s+(\S+(?:\s+o'?clock)?)\s*,\s*span\s+(\S+)$/
const BLOCKER_PATTERN = /^blocker\s+at\s+(\S+(?:\s+o'?clock)?)$/
const POCKET_PATTERN = /^pocket\s+at\s+(\S+(?:\s+o'?clock)?)$/
const JUMP_PATTERN = /^jump\s+from\s+(\S+(?:\s+o'?clock)?)\s+to\s+(\S+(?:\s+o'?clock)?)$/

/**
 * Parse a Maze file's text into its placement (no model building, no
 * Tier-dependent checks — see {@link buildMazeFile}). Throws
 * {@link MazeFileError} on any grammar mistake.
 */
export function parseMazeFileContent(text: string): {
  /** The declared Tier word, for a Tier file; undefined for a Day file. */
  tierWord: Tier | undefined
  /** The declared non-Tier collection, for a Day file; undefined for a Tier file. */
  collection: MazeCollection | undefined
  number: number
  provenance: readonly string[]
  content: MazeFileContent
  customId?: string
  name?: string
} {
  const lines = text.split('\n')
  const gates: GateEntry[] = []
  const paddles: PaddleEntry[] = []
  const traps: TrapEntry[] = []
  const blockers: BlockerEntry[] = []
  let pocket: BlockerEntry | undefined
  const jumps: JumpEntry[] = []
  const provenance: string[] = []
  let mazeNumber: number | undefined
  let tierLine: { tier: Tier; line: number } | undefined
  let collectionLine: { collection: MazeCollection; line: number } | undefined
  let customLine: { id: string; line: number } | undefined
  let nameLine: { name: string; line: number } | undefined
  let timerLines: number[] = []
  let gravityLines: number[] = []
  let bodyStarted = false

  lines.forEach((raw, index) => {
    const line = index + 1
    const hash = raw.indexOf('#')
    const comment = hash === -1 ? '' : raw.slice(hash).trim()
    const code = (hash === -1 ? raw : raw.slice(0, hash)).trim()
    if (code === '') {
      if (!bodyStarted && comment !== '') {
        provenance.push(comment)
      }
      return
    }
    bodyStarted = true
    const word = code.split(/\s+/)[0]!

    if (word === 'maze') {
      const rest = code.slice('maze'.length).trim()
      if (!/^\d+$/.test(rest)) {
        throw new MazeFileError(line, `"${rest}" is not a whole number — the maze line is the Maze's number in its Tier, like "maze 3"`)
      }
      if (mazeNumber !== undefined) {
        throw new MazeFileError(line, 'a second maze line — a file defines one Maze')
      }
      mazeNumber = Number(rest)
      return
    }
    if (word === 'tier') {
      const rest = code.slice('tier'.length).trim()
      if (!TIERS.includes(rest as Tier)) {
        // The Tier words are long and hyphenated, so a near miss is the
        // likeliest mistake in the whole language; name the intended one.
        const near = TIERS.find((tier) => closeTo(rest, tier))
        throw new MazeFileError(
          line,
          near === undefined
            ? `"${rest}" is not a Tier — choose from ${TIERS.join(', ')}`
            : `"${rest}" is not a Tier — did you mean "${near}"?`,
        )
      }
      if (tierLine !== undefined) {
        throw new MazeFileError(line, 'a second tier line — a file defines one Maze')
      }
      if (collectionLine !== undefined) {
        throw new MazeFileError(line, 'a file declares one collection — "tier warm-up" for a story Maze or "collection day" for a Day Maze, never both')
      }
      tierLine = { tier: rest as Tier, line }
      return
    }
    if (word === 'collection') {
      const rest = code.slice('collection'.length).trim()
      if (rest !== 'day') {
        // "day" is short, so a near miss is likelier than a second
        // collection existing; suggest it when the word is close.
        const near = closeTo(rest, 'day') ? 'day' : undefined
        throw new MazeFileError(
          line,
          rest === ''
            ? 'a collection line names the collection — "collection day"'
            : near === undefined
              ? `"${rest}" is not a collection — the Maze language knows only "collection day" (ADR 0025)`
              : `"${rest}" is not a collection — did you mean "${near}"?`,
        )
      }
      if (collectionLine !== undefined) {
        throw new MazeFileError(line, 'a second collection line — a file defines one Maze')
      }
      if (tierLine !== undefined) {
        throw new MazeFileError(line, 'a file declares one collection — "tier warm-up" for a story Maze or "collection day" for a Day Maze, never both')
      }
      if (customLine !== undefined) {
        throw new MazeFileError(line, 'a Day Maze is not player-authored — a file cannot be both a Custom Maze and a Day Maze (ADR 0025)')
      }
      if (nameLine !== undefined) {
        throw new MazeFileError(line, 'a Day Maze carries no name line — its label is the Puzzle of the Day and the day\'s date (ADR 0025)')
      }
      collectionLine = { collection: rest as MazeCollection, line }
      return
    }
    if (word === 'custom') {
      const rest = code.slice('custom'.length).trim()
      if (!CUSTOM_ID_PATTERN.test(rest)) {
        throw new MazeFileError(
          line,
          rest === ''
            ? 'a custom line carries the Maze\'s id — "custom 7k3f9a"'
            : `"${rest}" is not a valid custom id — ids are 6 to 16 lowercase letters and digits, like "7k3f9a"`,
        )
      }
      if (customLine !== undefined) {
        throw new MazeFileError(line, 'a second custom line — a file carries one id')
      }
      if (collectionLine !== undefined) {
        throw new MazeFileError(line, 'a Day Maze is not player-authored — a file cannot be both a Custom Maze and a Day Maze (ADR 0025)')
      }
      customLine = { id: rest, line }
      return
    }
    if (word === 'name') {
      const rest = code.slice('name'.length).trim()
      if (rest === '') {
        throw new MazeFileError(line, 'a name line carries the Maze\'s name — "name Custom 1"')
      }
      if (rest.length > MAX_NAME_CHARACTERS) {
        throw new MazeFileError(line, `the name runs past ${MAX_NAME_CHARACTERS} characters — keep a Maze name short enough for a Card`)
      }
      if (nameLine !== undefined) {
        throw new MazeFileError(line, 'a second name line')
      }
      if (collectionLine !== undefined) {
        throw new MazeFileError(line, 'a Day Maze carries no name line — its label is the Puzzle of the Day and the day\'s date (ADR 0025)')
      }
      nameLine = { name: rest, line }
      return
    }
    if (word === 'timer') {
      if (code !== 'timer on') {
        throw new MazeFileError(line, `a Timer is either on or off — write "timer on", or delete the line ("${code}")`)
      }
      timerLines.push(line)
      return
    }
    if (word === 'gravity') {
      if (code !== 'gravity centre') {
        throw new MazeFileError(line, `gravity is "centre" (the Black Hole pull) or left alone (down the screen) — not "${code}"`)
      }
      gravityLines.push(line)
      return
    }

    const gateMatch = code.match(GATE_PATTERN)
    if (gateMatch !== null) {
      const wall = gateMatch[1]!
      if (!WALL_WORDS.includes(wall as WallWord)) {
        throw new MazeFileError(line, `"${wall}" is not a wall — gates cut into rim, moat-outer, moat-inner or home`)
      }
      const span = parseSpan(gateMatch[3]!, line, 'gate')
      if (span < 1 || span > 90) {
        throw new MazeFileError(line, `a gate span of ${span} degrees is ${span < 1 ? 'too small to enter' : 'wider than a quarter of the Maze'} — spans run 1 to 90 degrees`)
      }
      gates.push({ wall: wall as WallWord, degree: parseAngle(gateMatch[2]!, line), span, line })
      return
    }
    const paddleMatch = code.match(PADDLE_PATTERN)
    if (paddleMatch !== null) {
      paddles.push({ ring: paddleMatch[1] as 'outer' | 'inner', degree: parseAngle(paddleMatch[2]!, line), line })
      return
    }
    const trapMatch = code.match(TRAP_PATTERN)
    if (trapMatch !== null) {
      const span = parseSpan(trapMatch[2]!, line, 'trap')
      if (span < 1 || span > 90) {
        throw new MazeFileError(line, `a trap span of ${span} degrees is ${span < 1 ? 'too small to see' : 'wider than a quarter of the Maze'} — spans run 1 to 90 degrees`)
      }
      traps.push({ degree: parseAngle(trapMatch[1]!, line), span, line })
      return
    }
    const blockerMatch = code.match(BLOCKER_PATTERN)
    if (blockerMatch !== null) {
      blockers.push({ degree: parseAngle(blockerMatch[1]!, line), line })
      return
    }
    const pocketMatch = code.match(POCKET_PATTERN)
    if (pocketMatch !== null) {
      if (pocket !== undefined) {
        throw new MazeFileError(line, 'a second pocket line — every Maze has exactly one, the hub funnel at 12 o\'clock')
      }
      pocket = { degree: parseAngle(pocketMatch[1]!, line), line }
      return
    }
    const jumpMatch = code.match(JUMP_PATTERN)
    if (jumpMatch !== null) {
      const from = parseAngle(jumpMatch[1]!, line)
      const to = parseAngle(jumpMatch[2]!, line)
      jumps.push({ from, to, line })
      return
    }

    const suggestion = KEYWORDS.find((keyword) => closeTo(word, keyword))
    throw new MazeFileError(
      line,
      `I don't understand "${code}"${suggestion !== undefined && suggestion !== word ? ` — did you mean "${suggestion}"?` : ''}. Each line starts with one of: ${KEYWORDS.join(', ')}.`,
    )
  })

  if (mazeNumber === undefined) {
    throw new MazeFileError(0, 'the file never says which Maze it is — add a "maze 3" line before the parts')
  }
  if (tierLine === undefined && collectionLine === undefined) {
    throw new MazeFileError(0, 'the file never says its collection — add a "tier warm-up" line, or "collection day" for a Day Maze, before the parts')
  }
  if (timerLines.length > 1) {
    throw new MazeFileError(timerLines[1]!, 'a second timer line')
  }
  if (gravityLines.length > 1) {
    throw new MazeFileError(gravityLines[1]!, 'a second gravity line')
  }

  return {
    tierWord: tierLine?.tier,
    collection: collectionLine?.collection,
    number: mazeNumber,
    provenance,
    ...(customLine === undefined ? {} : { customId: customLine.id }),
    ...(nameLine === undefined ? {} : { name: nameLine.name }),
    content: { gates, paddles, traps, blockers, pocket, jumps, timerLines, gravityLines },
  }
}

/**
 * The structural rules every Maze file obeys, independent of the
 * collection it declares. Throws {@link MazeFileError} naming the
 * offending line.
 */
function checkStructure(content: MazeFileContent): void {
  const rim = content.gates.filter((gate) => gate.wall === 'rim')
  const moatOuter = content.gates.filter((gate) => gate.wall === 'moat-outer')
  const moatInner = content.gates.filter((gate) => gate.wall === 'moat-inner')
  const home = content.gates.filter((gate) => gate.wall === 'home')

  const entry = rim.filter((gate) => gate.degree === 0)
  if (entry.length === 0) {
    const near = rim.find((gate) => Math.min((gate.degree - 360) % 360, gate.degree) <= 6)
    throw new MazeFileError(
      near?.line ?? 0,
      'every Maze keeps one Entry Gate under the Spout at 12 o\'clock — add "gate rim at 0, span …"',
    )
  }
  if (entry.length > 1) {
    throw new MazeFileError(entry[1]!.line, 'a second Entry Gate at 12 o\'clock — one gate sits under the Spout')
  }
  if (moatOuter.length === 0) {
    throw new MazeFileError(0, 'no moat-outer gates — a Maze with no way across the moat can never be solved')
  }
  if (moatInner.length === 0) {
    throw new MazeFileError(0, 'no moat-inner gates — a Maze with no Transfer Gate can never reach Home')
  }
  if (home.length === 0) {
    throw new MazeFileError(0, 'no home gates — a Maze with no way into Home can never be solved')
  }
  for (const transfer of moatInner) {
    const host = moatOuter.find((gate) => gate.degree === transfer.degree)
    if (host === undefined) {
      throw new MazeFileError(
        transfer.line,
        `a Transfer passage pierces both moat walls on the same radial line — no moat-outer gate sits at ${transfer.degree}; give the moat-outer wall one`,
      )
    }
  }
  for (const wall of [rim, moatOuter, moatInner, home]) {
    const seen = new Map<number, GateEntry>()
    for (const gate of wall) {
      const duplicate = seen.get(gate.degree)
      if (duplicate !== undefined) {
        throw new MazeFileError(gate.line, `a second ${gate.wall} gate at ${gate.degree} — the wall already has one (line ${duplicate.line})`)
      }
      seen.set(gate.degree, gate)
    }
  }

  for (const ring of ['outer', 'inner'] as const) {
    const count = content.paddles.filter((paddle) => paddle.ring === ring).length
    if (count === 0) {
      throw new MazeFileError(0, `no paddle ${ring} line — each Ring turns on exactly one paddle`)
    }
    if (count > 1) {
      const second = content.paddles.filter((paddle) => paddle.ring === ring)[1]!
      throw new MazeFileError(second.line, `a second paddle ${ring} — each Ring turns on exactly one paddle`)
    }
  }

  if (content.pocket === undefined) {
    throw new MazeFileError(0, 'no pocket line — every Maze has exactly one, the hub funnel: "pocket at 0"')
  }
  if (content.pocket.degree !== 0) {
    throw new MazeFileError(content.pocket.line, `the hub funnel sits above Home at 12 o'clock — "pocket at 0", not at ${content.pocket.degree}`)
  }

  for (const jump of content.jumps) {
    const forward = (jump.to - jump.from + 360) % 360
    const span = Math.min(forward, 360 - forward)
    if (span === 0) {
      throw new MazeFileError(jump.line, 'a jump from 140 to 140 goes nowhere — the landing must differ from the take-off')
    }
    if (span < 3) {
      throw new MazeFileError(jump.line, `a ${span}-degree chasm is a hairline — the flight from ${jump.from} to ${jump.to} must span at least 3 degrees`)
    }
    if (span > 60) {
      throw new MazeFileError(jump.line, `a ${span}-degree chasm is wider than the Maze's channel ever needs — keep the flight within 60 degrees`)
    }
  }
}

/** The Day Maze's mechanics (ADR 0025): Warm-Up's — no Timer, gravity down the screen. */
const DAY_MECHANICS: Pick<TierRules, 'timer' | 'gravity'> = { timer: false, gravity: 'down' }

/**
 * The file's flags must agree with its collection's mechanics: the
 * loader builds the model's Timer and gravity from the collection, so
 * a file that says otherwise would silently lie. `subject` is the
 * phrase the errors name ("the warm-up Tier", "the Day collection").
 */
function checkFlags(content: MazeFileContent, rules: Pick<TierRules, 'timer' | 'gravity'>, subject: string): void {
  const timerLines = content.timerLines
  if (rules.timer && timerLines.length === 0) {
    throw new MazeFileError(0, `the ${subject} carries a Timer — add a "timer on" line after the tier line`)
  }
  if (!rules.timer && timerLines.length > 0) {
    throw new MazeFileError(timerLines[0]!, `the ${subject} has no Timer — delete this line (only Against the Clock Mazes carry one)`)
  }
  const gravityLines = content.gravityLines
  if (rules.gravity === 'radial' && gravityLines.length === 0) {
    throw new MazeFileError(0, `the ${subject}'s pull is toward the centre — add a "gravity centre" line after the tier line`)
  }
  if (rules.gravity !== 'radial' && gravityLines.length > 0) {
    throw new MazeFileError(gravityLines[0]!, `only the Black Hole Tier pulls toward the centre — delete this line (the ${subject} pulls down the screen)`)
  }
}

/**
 * The structural rules plus a Tier's mechanics: the Tier files' check.
 * Throws {@link MazeFileError} naming the offending line.
 */
export function checkContent(content: MazeFileContent, tier: Tier): void {
  checkStructure(content)
  checkFlags(content, TIER_RULES[tier], `${tier} Tier`)
}

/** Build one wall's Gates, in file order (Route gateIndexes are order-sensitive). */
const buildGates = (content: MazeFileContent, wall: WallWord): GateModel[] =>
  content.gates
    .filter((gate) => gate.wall === wall)
    .map((gate) => ({ angle: degreeToRadians(gate.degree), halfAngle: spanToHalfAngle(gate.span) }))

/**
 * The whole load: parse the file's text, check the structural rules,
 * and build the Maze model. Throws {@link MazeFileError} when the file
 * breaks a rule.
 */
export function loadMazeFile(text: string): MazeFile {
  const { tierWord, collection, number, provenance, customId, name, content } = parseMazeFileContent(text)
  // The parser admits exactly one identity — a Tier word or the Day
  // collection — so each side of this split holds its own.
  const isDay = collection !== undefined
  const rules = isDay ? DAY_MECHANICS : TIER_RULES[tierWord!]
  checkStructure(content)
  checkFlags(content, rules, isDay ? 'Day collection' : `${tierWord!} Tier`)
  const meta: MazeFileMeta = isDay
    ? { collection: collection!, number, provenance }
    : {
        tier: tierWord!,
        number,
        provenance,
        ...(customId === undefined ? {} : { customId }),
        ...(name === undefined ? {} : { name }),
      }

  const paddles = (ring: 'outer' | 'inner'): PaddleModel[] =>
    content.paddles
      .filter((paddle) => paddle.ring === ring)
      .map((paddle) => ({
        angle: degreeToRadians(paddle.degree),
        ...(ring === 'outer' ? RECIPE.outerPaddle : RECIPE.innerPaddle),
      }))

  const traps: TrapModel[] = content.traps.map((trap) => ({
    angle: degreeToRadians(trap.degree),
    halfAngle: spanToHalfAngle(trap.span),
    ...RECIPE.trap,
  }))

  const pocketShape = (entry: BlockerEntry): PocketModel => ({
    angle: degreeToRadians(entry.degree),
    ...(entry === content.pocket ? RECIPE.hubPocket : RECIPE.rimPocket),
  })

  const jumps: JumpModel[] | undefined =
    content.jumps.length === 0
      ? undefined
      : content.jumps.map((jump) => {
          // The Ball travels from A to B the short way round the clock.
          const forward = (jump.to - jump.from + 360) % 360
          const clockwise = forward <= 180
          const takeOff = degreeToRadians(jump.from)
          return {
            // The Ramp is a recipe shape; the Chasm is the file's own
            // gap (rampStart is derived, chasmEnd is the landing).
            rampStart: clockwise ? takeOff - JUMP_RAMP_SPAN_RAD : takeOff + JUMP_RAMP_SPAN_RAD,
            rampEnd: takeOff,
            chasmEnd: degreeToRadians(jump.to),
            rise: JUMP_RISE_UNITS,
            floorRadius: JUMP_FLOOR_RADIUS,
          }
        })

  const maze = deepFreeze({
    centre: RECIPE.centre,
    inner: {
      outerWall: { radius: RECIPE.innerOuterWall, gates: buildGates(content, 'moat-inner') },
      innerWall: { radius: RECIPE.innermostWall, gates: buildGates(content, 'home') },
      paddles: paddles('inner'),
      traps: [],
    },
    outer: {
      outerWall: { radius: RECIPE.rim, gates: buildGates(content, 'rim') },
      innerWall: { radius: RECIPE.outerInnerWall, gates: buildGates(content, 'moat-outer') },
      paddles: paddles('outer'),
      traps,
    },
    spout: RECIPE.spout,
    pockets: [...content.blockers.map(pocketShape), pocketShape(content.pocket!)],
    homeRadius: RECIPE.homeRadius,
    contentVersion: MAZE_FILE_VERSION,
    hasTimer: rules.timer,
    ...(rules.gravity === 'radial' ? ({ gravityMode: 'radial' } as const) : {}),
    ...(jumps === undefined ? {} : { jumps }),
  })

  return {
    meta,
    content,
    maze,
  }
}

/**
 * Parse a Maze file whose Tier is declared by its own `tier` line —
 * the form the shipped files and the bundler use.
 */
export const parseMazeFile = loadMazeFile

/**
 * Load a Maze file whose identity is a Tier — the played sixty and
 * every Custom Maze. The Template, Custom and save flows only ever see
 * these files: a Day Maze is never a Template and never Custom
 * (ADR 0025), so Day text is refused loudly here instead of drifting
 * into a flow that cannot carry it. Throws {@link MazeFileError}.
 */
export function loadTierMazeFile(text: string): TierMazeFile {
  const file = loadMazeFile(text)
  if (file.meta.tier === undefined) {
    throw new MazeFileError(0, 'this file declares the Day collection — a Day Maze is never a Template and never Custom (ADR 0025)')
  }
  return file as TierMazeFile
}

/**
 * Transcribe a model into file placement: every angle to its nearest
 * whole degree (ADR 0020's transcription rule; jumps re-derived — the
 * take-off and landing round, the Ramp keeps its recipe shape). This
 * is the generator's "emit this language" mode.
 */
export function toMazeFileContent(maze: MazeModel): MazeFileContent {
  const gates: GateEntry[] = [
    ...maze.outer.outerWall.gates.map((gate) => ({ wall: 'rim' as const, degree: radiansToDegrees(gate.angle), span: halfAngleToSpan(gate.halfAngle), line: 0 })),
    ...maze.outer.innerWall.gates.map((gate) => ({ wall: 'moat-outer' as const, degree: radiansToDegrees(gate.angle), span: halfAngleToSpan(gate.halfAngle), line: 0 })),
    ...maze.inner.outerWall.gates.map((gate) => ({ wall: 'moat-inner' as const, degree: radiansToDegrees(gate.angle), span: halfAngleToSpan(gate.halfAngle), line: 0 })),
    ...maze.inner.innerWall.gates.map((gate) => ({ wall: 'home' as const, degree: radiansToDegrees(gate.angle), span: halfAngleToSpan(gate.halfAngle), line: 0 })),
  ]
  return {
    gates,
    paddles: [
      ...maze.outer.paddles.map((paddle) => ({ ring: 'outer' as const, degree: radiansToDegrees(paddle.angle), line: 0 })),
      ...maze.inner.paddles.map((paddle) => ({ ring: 'inner' as const, degree: radiansToDegrees(paddle.angle), line: 0 })),
    ],
    traps: maze.outer.traps.map((trap) => ({ degree: radiansToDegrees(trap.angle), span: halfAngleToSpan(trap.halfAngle), line: 0 })),
    blockers: maze.pockets
      .filter((pocket) => pocket.innerRadius !== RECIPE.hubPocket.innerRadius)
      .map((pocket) => ({ degree: radiansToDegrees(pocket.angle), line: 0 })),
    pocket: {
      degree: radiansToDegrees(
        maze.pockets.find((pocket) => pocket.innerRadius === RECIPE.hubPocket.innerRadius)?.angle ?? -Math.PI / 2,
      ),
      line: 0,
    },
    jumps: (maze.jumps ?? []).map((jump) => ({ from: radiansToDegrees(jump.rampEnd), to: radiansToDegrees(jump.chasmEnd), line: 0 })),
    timerLines: [],
    gravityLines: [],
  }
}

/**
 * Write a Maze file's canonical text: the exact formatting the shipped
 * 60 use, and a fixed point of {@link parseMazeFile} +
 * {@link serializeMazeFile} (parse(write(f)) rewrites byte-identical).
 * A custom file's header reads identity → authorship → mechanics:
 * maze, tier, custom, name, then the Tier's flags (ADR 0022); a Day
 * file's reads maze, collection day (ADR 0025).
 */
export function serializeMazeFile(file: Pick<MazeFile, 'meta' | 'content'>): string {
  const { meta, content } = file
  const rules = meta.collection === 'day' ? DAY_MECHANICS : TIER_RULES[meta.tier]
  const lines: string[] = [...meta.provenance, '', `maze ${meta.number}`]
  if (meta.collection === 'day') {
    // A Day Maze is not player-authored and carries no name — the
    // parser refuses both lines, so serialization can never emit them.
    lines.push('collection day')
  } else {
    lines.push(`tier ${meta.tier}`)
    if (meta.customId !== undefined) {
      lines.push(`custom ${meta.customId}`)
    }
    if (meta.name !== undefined) {
      lines.push(`name ${meta.name}`)
    }
  }
  if (rules.timer) {
    lines.push('timer on')
  }
  if (rules.gravity === 'radial') {
    lines.push('gravity centre')
  }
  const gates = (wall: WallWord): string[] =>
    content.gates
      .filter((gate) => gate.wall === wall)
      .map((gate) => `gate ${gate.wall.padEnd(11)}at ${gate.degree}, span ${gate.span}`)
  lines.push('', '# --- Outer Ring ---')
  lines.push(...gates('rim'), ...gates('moat-outer'))
  for (const paddle of content.paddles.filter((paddle) => paddle.ring === 'outer')) {
    lines.push(`paddle outer    at ${paddle.degree}`)
  }
  // A Trap is the Outer Ring's: the language has one trap form, and the
  // model keeps every Trap there (inner Traps are always empty).
  for (const trap of content.traps) {
    lines.push(`trap at ${trap.degree}, span ${trap.span}`)
  }
  lines.push('', '# --- Inner Ring ---')
  lines.push(...gates('moat-inner'), ...gates('home'))
  for (const paddle of content.paddles.filter((paddle) => paddle.ring === 'inner')) {
    lines.push(`paddle inner    at ${paddle.degree}`)
  }
  lines.push('', '# --- Fixed parts (never turn) ---')
  for (const blocker of content.blockers) {
    lines.push(`blocker at ${blocker.degree}`)
  }
  if (content.pocket === undefined) {
    throw new MazeFileError(0, 'cannot serialize a file with no pocket')
  }
  lines.push(`pocket at ${content.pocket.degree}`)
  for (const jump of content.jumps) {
    lines.push(`jump from ${jump.from} to ${jump.to}`)
  }
  return `${lines.join('\n')}\n`
}
