import {
  loadTierMazeFile,
  MazeFileError,
  radiansToDegrees,
  serializeMazeFile,
  type BlockerEntry,
  type GateEntry,
  type JumpEntry,
  type MazeFileContent,
  type PaddleEntry,
  type TierMazeFile,
  type TierMazeFileMeta,
  type TrapEntry,
  type WallWord,
} from '../content/maze-file'
import { deepFreeze } from '../content/maze'
import { TIER_RULES, type GravityMode } from '../content/tiers'

/**
 * The editor model (spec #41 stories 7–17, ADR 0022): the Session
 * layer's Custom Maze draft. A draft is a copy of a Template's Maze
 * file whose parts — the Gates, Paddles, Blockers, the Pocket, the Traps
 * and each Ramp with its Chasm — the author rearranges; the rules (the
 * Timer flag and the gravity mode) are the Template's Tier's, fixed at
 * creation, and surface as display data with no mutation path.
 *
 * The file is always the truth (ADR 0020): the draft's state IS a
 * parsed Maze file, and every mutation rebuilds the content, writes
 * the file text and loads it again through the real loader — so every
 * reachable state parses and validates cleanly, and a mutation that
 * would break the language is refused with the loader's own message
 * instead of being kept. Positions arrive in radians (the Session
 * layer's native unit, what the game's drag speaks) and snap to whole
 * degrees — the Maze file's own unit — inside the model, so everything
 * built here round-trips the file language exactly (ADR 0022). The
 * screen that drives these mutations is T9's; this module is DOM-free.
 */

/** The rules a draft plays under: display data, derived from its Tier. */
export interface EditorRules {
  readonly timer: boolean
  readonly gravity: GravityMode
}

/**
 * A Custom Maze being authored: the parsed file (the truth — meta,
 * content and the Maze it builds), its Tier's rules, and whether the
 * parts have changed since the draft opened.
 */
export interface EditorDraft {
  /** The draft's file: a Tier file — a Day Maze is never a Template (ADR 0025). */
  readonly file: TierMazeFile
  readonly rules: EditorRules
  /** The parts differ from the draft's starting point (save gating). */
  readonly dirty: boolean
  /** The serialized text the draft opened from — `dirty`'s baseline. */
  readonly beginText: string
}

/** The identity a new clone is minted: its stable id and its name. */
export interface DraftIdentity {
  /** The `custom` line's id (6–16 lowercase letters and digits). */
  readonly customId: string
  /** The `name` line's text, carried verbatim; optional. */
  readonly name?: string
}

/**
 * One mutation's outcome: a new draft, or a refusal with the loader's
 * own reason ("Line 7: …" / a whole-file rule). Refusing — never
 * keeping a half-broken state — is what makes the file the truth.
 */
export type EditorMutation =
  | { readonly ok: true; readonly draft: EditorDraft }
  | { readonly ok: false; readonly reason: string }

/** A draft's rules, read straight from its Tier (ADR 0022: rules are not parts). */
const rulesOf = (meta: TierMazeFileMeta): EditorRules => {
  const rules = TIER_RULES[meta.tier]
  return deepFreeze({ timer: rules.timer, gravity: rules.gravity })
}

/**
 * Apply rebuilt content: write its file text, load it again through the
 * real loader, and keep the loader's output — or refuse with the
 * loader's message. `dirty` compares against the draft's begin text,
 * so an edit that returns to the opening state reads clean again.
 */
const apply = (draft: EditorDraft, content: MazeFileContent): EditorMutation => {
  try {
    const text = serializeMazeFile({ meta: draft.file.meta, content })
    const file = loadTierMazeFile(text)
    return {
      ok: true,
      draft: deepFreeze({
        file,
        rules: rulesOf(file.meta),
        dirty: text !== draft.beginText,
        beginText: draft.beginText,
      }),
    }
  } catch (error) {
    if (error instanceof MazeFileError) {
      return { ok: false, reason: error.message }
    }
    throw error
  }
}

/** A part looked up by identity: the entry object this draft's content holds. */
const isPartOf = <T>(entries: readonly T[], ref: T): boolean => entries.includes(ref)

/**
 * Open a draft from a Template: the Template's file text (a played
 * Maze's or an existing Custom Maze's), with a freshly minted identity.
 * The clone keeps the Template's Tier, number and provenance and
 * replaces its `custom`/`name` lines with the given identity — a clone
 * never inherits its Template's name (spec story 20). Throws
 * {@link MazeFileError} when the Template text does not load (the
 * played set's texts always do; stored Customs were verified at save)
 * or when the identity breaks the language.
 */
export function beginEditorDraft(templateText: string, identity: DraftIdentity): EditorDraft {
  if (identity.name !== undefined && identity.name.includes('#')) {
    throw new MazeFileError(0, `a Maze name cannot contain "#" — everything from a hash is a comment, so "${identity.name}" could never survive a save-and-open round trip`)
  }
  const template = loadTierMazeFile(templateText)
  const meta: TierMazeFileMeta = {
    tier: template.meta.tier,
    number: template.meta.number,
    provenance: template.meta.provenance,
    customId: identity.customId,
    ...(identity.name === undefined ? {} : { name: identity.name }),
  }
  const text = serializeMazeFile({ meta, content: template.content })
  const file = loadTierMazeFile(text)
  return deepFreeze({ file, rules: rulesOf(file.meta), dirty: false, beginText: text })
}

/**
 * Rename the draft (spec story 18): the `name` line changes, every part
 * and the `custom` identity stay. The same refusals a file's own name
 * line meets apply: “#” starts a comment, so a name carrying one could
 * never survive a save-and-open round trip; past 60 characters or empty
 * is the loader's word. A refused rename keeps the draft — the screen
 * surfaces `reason` inline next to the naming field.
 */
export function renameDraft(draft: EditorDraft, name: string): EditorMutation {
  if (name.includes('#')) {
    return {
      ok: false,
      reason: `a Maze name cannot contain "#" — everything from a hash is a comment, so "${name}" could never survive a save-and-open round trip`,
    }
  }
  const meta: TierMazeFileMeta = { ...draft.file.meta, name }
  try {
    const text = serializeMazeFile({ meta, content: draft.file.content })
    const file = loadTierMazeFile(text)
    return {
      ok: true,
      draft: deepFreeze({
        file,
        rules: rulesOf(file.meta),
        dirty: text !== draft.beginText,
        beginText: draft.beginText,
      }),
    }
  } catch (error) {
    if (error instanceof MazeFileError) {
      return { ok: false, reason: error.message }
    }
    throw error
  }
}

/** The parts an editor can address: every editable kind plus the hub
 * Pocket (addressable for drags — the language pins it at 12 o'clock —
 * but never addable or removable). */
export type PartKind = 'gate' | 'paddle' | 'blocker' | 'trap' | 'jump' | 'pocket'

/** The kinds a draft can gain: Paddles are locked (one per Ring), the
 * Pocket is one and pinned, so neither has an add. */
export type AddablePartKind = Exclude<PartKind, 'paddle' | 'pocket'>

/**
 * A part of the draft, by kind and position in its array. Entries are
 * rebuilt by every mutation, so a drag speaks in refs and the flow
 * re-resolves the ref against the CURRENT draft for each move — the
 * same entry an on-screen marker stands for. A discriminated union, so
 * a narrowed ref resolves to its own entry type.
 */
export type PartRef =
  | { readonly kind: 'gate'; readonly index: number }
  | { readonly kind: 'paddle'; readonly index: number }
  | { readonly kind: 'blocker'; readonly index: number }
  | { readonly kind: 'trap'; readonly index: number }
  | { readonly kind: 'jump'; readonly index: number }
  | { readonly kind: 'pocket'; readonly index: number }

/** Build a ref for a kind — the one place a kind-and-index pair becomes
 * a PartRef (a literal kind from a switch narrows cleanly). */
export function partRef(kind: 'gate', index: number): { readonly kind: 'gate'; readonly index: number }
export function partRef(kind: 'paddle', index: number): { readonly kind: 'paddle'; readonly index: number }
export function partRef(kind: 'blocker', index: number): { readonly kind: 'blocker'; readonly index: number }
export function partRef(kind: 'trap', index: number): { readonly kind: 'trap'; readonly index: number }
export function partRef(kind: 'jump', index: number): { readonly kind: 'jump'; readonly index: number }
export function partRef(kind: 'pocket', index: number): { readonly kind: 'pocket'; readonly index: number }
export function partRef(kind: PartKind, index: number): PartRef {
  return { kind, index } as PartRef
}

/** The entry a ref addresses in this draft, or null for a ref the
 * draft does not hold (a stale ref after a remove — refused, never
 * guessed). The per-kind overloads let a narrowed ref resolve to its
 * own entry type: a gate ref resolves to a GateEntry. */
export function partEntry(draft: EditorDraft, ref: { kind: 'gate'; index: number }): GateEntry | null
export function partEntry(draft: EditorDraft, ref: { kind: 'paddle'; index: number }): PaddleEntry | null
export function partEntry(draft: EditorDraft, ref: { kind: 'blocker'; index: number }): BlockerEntry | null
export function partEntry(draft: EditorDraft, ref: { kind: 'trap'; index: number }): TrapEntry | null
export function partEntry(draft: EditorDraft, ref: { kind: 'jump'; index: number }): JumpEntry | null
export function partEntry(draft: EditorDraft, ref: PartRef): GateEntry | PaddleEntry | BlockerEntry | TrapEntry | JumpEntry | null
export function partEntry(draft: EditorDraft, ref: PartRef): GateEntry | PaddleEntry | BlockerEntry | TrapEntry | JumpEntry | null {
  const content = draft.file.content
  switch (ref.kind) {
    case 'gate':
      return content.gates[ref.index] ?? null
    case 'paddle':
      return content.paddles[ref.index] ?? null
    case 'blocker':
      return content.blockers[ref.index] ?? null
    case 'trap':
      return content.traps[ref.index] ?? null
    case 'jump':
      return content.jumps[ref.index] ?? null
    case 'pocket':
      return content.pocket ?? null
  }
}

/**
 * Move one Gate to a whole degree (snapped from radians). A Transfer
 * passage — a moat-inner Gate and its moat-outer host on the same
 * radial line (GLOSSARY: Transfer Gate) — moves as one: the loader
 * requires the pair aligned at every state, so the partner follows.
 * Refused when the destination breaks the language (a second Entry
 * Gate under the Spout, a duplicate Gate on the wall, an orphaned
 * Transfer).
 */
export function moveGate(draft: EditorDraft, gate: GateEntry, toRadians: number): EditorMutation {
  if (!isPartOf(draft.file.content.gates, gate)) {
    return { ok: false, reason: 'that gate is not part of this draft' }
  }
  const to = radiansToDegrees(toRadians)
  const gates = draft.file.content.gates.map((other) => {
    if (other === gate) {
      return { ...gate, degree: to }
    }
    // The Transfer passage's partner follows: a moat-inner Gate moves
    // with its moat-outer host, and a hosting moat-outer Gate carries
    // its moat-inner Gate — the pair stays on one radial line.
    const paired =
      (gate.wall === 'moat-outer' && other.wall === 'moat-inner' && other.degree === gate.degree) ||
      (gate.wall === 'moat-inner' && other.wall === 'moat-outer' && other.degree === gate.degree)
    return paired ? { ...other, degree: to } : other
  })
  return apply(draft, { ...draft.file.content, gates })
}

/**
 * Add a Gate to a wall at a whole degree (snapped from radians) with a
 * whole-degree span. The loader's rules govern the outcome: a moat-inner
 * Gate needs a moat-outer host on the same radial line (add the host
 * first, or add the pair by two adds), the Spout keeps exactly one
 * Entry Gate, spans run 1–90 degrees, and a wall holds one Gate per
 * degree — each refusal carries the loader's own message.
 */
export function addGate(draft: EditorDraft, wall: WallWord, atRadians: number, spanDegrees: number): EditorMutation {
  const gates = [
    ...draft.file.content.gates,
    { wall, degree: radiansToDegrees(atRadians), span: Math.round(spanDegrees), line: 0 },
  ]
  return apply(draft, { ...draft.file.content, gates })
}

/**
 * Remove one Gate. Removing a Transfer passage's moat-inner Gate leaves
 * its moat-outer host as a plain Gate; removing the host itself is
 * refused — the loader demands a host for every moat-inner Gate — so a
 * passage is taken apart by removing the moat-inner Gate first. The
 * last Gate into Home and the Entry Gate are likewise loader-refused:
 * a Maze that can never be solved is never kept.
 */
export function removeGate(draft: EditorDraft, gate: GateEntry): EditorMutation {
  if (!isPartOf(draft.file.content.gates, gate)) {
    return { ok: false, reason: 'that gate is not part of this draft' }
  }
  const gates = draft.file.content.gates.filter((other) => other !== gate)
  return apply(draft, { ...draft.file.content, gates })
}

/**
 * Move a Ring's Paddle to a whole degree (snapped from radians). The
 * language locks the paddles' count — each Ring turns on exactly one —
 * so a paddle moves but is never added or removed; the model offers no
 * mutation that could break that rule.
 */
export function movePaddle(draft: EditorDraft, ring: 'outer' | 'inner', toRadians: number): EditorMutation {
  const paddles = draft.file.content.paddles.map((paddle) =>
    paddle.ring === ring ? { ...paddle, degree: radiansToDegrees(toRadians) } : paddle,
  )
  return apply(draft, { ...draft.file.content, paddles })
}

/** Move a Blocker to a whole degree (snapped from radians). */
export function moveBlocker(draft: EditorDraft, blocker: BlockerEntry, toRadians: number): EditorMutation {
  if (!isPartOf(draft.file.content.blockers, blocker)) {
    return { ok: false, reason: 'that blocker is not part of this draft' }
  }
  const blockers = draft.file.content.blockers.map((other) => (other === blocker ? { ...blocker, degree: radiansToDegrees(toRadians) } : other))
  return apply(draft, { ...draft.file.content, blockers: blockers })
}

/** Add a Blocker at a whole degree (snapped from radians). */
export function addBlocker(draft: EditorDraft, atRadians: number): EditorMutation {
  const blockers = [...draft.file.content.blockers, { degree: radiansToDegrees(atRadians), line: 0 }]
  return apply(draft, { ...draft.file.content, blockers: blockers })
}

/** Remove a Blocker. */
export function removeBlocker(draft: EditorDraft, blocker: BlockerEntry): EditorMutation {
  if (!isPartOf(draft.file.content.blockers, blocker)) {
    return { ok: false, reason: 'that blocker is not part of this draft' }
  }
  const blockers = draft.file.content.blockers.filter((other) => other !== blocker)
  return apply(draft, { ...draft.file.content, blockers: blockers })
}

/**
 * Move the hub Pocket — which the language pins above Home at 12
 * o'clock (every shipped file reads "pocket at 0"). A move to 12
 * o'clock is a clean no-op; any other degree is refused with the
 * loader's message. Relocating Home is therefore not a part edit: it
 * would need a different rule than the played set plays under, and
 * rules change only by cloning a different Template (ADR 0022).
 */
export function movePocket(draft: EditorDraft, toRadians: number): EditorMutation {
  const pocket = { degree: radiansToDegrees(toRadians), line: 0 }
  return apply(draft, { ...draft.file.content, pocket })
}

/** Move a Trap to a whole degree (snapped from radians); its span rides along. */
export function moveTrap(draft: EditorDraft, trap: TrapEntry, toRadians: number): EditorMutation {
  if (!isPartOf(draft.file.content.traps, trap)) {
    return { ok: false, reason: 'that trap is not part of this draft' }
  }
  const traps = draft.file.content.traps.map((other) => (other === trap ? { ...trap, degree: radiansToDegrees(toRadians) } : other))
  return apply(draft, { ...draft.file.content, traps })
}

/** Add a Trap at a whole degree (snapped from radians) with a whole-degree span. */
export function addTrap(draft: EditorDraft, atRadians: number, spanDegrees: number): EditorMutation {
  const traps = [...draft.file.content.traps, { degree: radiansToDegrees(atRadians), span: Math.round(spanDegrees), line: 0 }]
  return apply(draft, { ...draft.file.content, traps })
}

/** Remove a Trap. */
export function removeTrap(draft: EditorDraft, trap: TrapEntry): EditorMutation {
  if (!isPartOf(draft.file.content.traps, trap)) {
    return { ok: false, reason: 'that trap is not part of this draft' }
  }
  const traps = draft.file.content.traps.filter((other) => other !== trap)
  return apply(draft, { ...draft.file.content, traps })
}

/** A signed shortest shift between two whole degrees, in (−180, 180]. */
const shortestShift = (from: number, to: number): number => ((((to - from) % 360) + 540) % 360) - 180

/**
 * Move a Ramp and its Chasm as one unit (GLOSSARY: Ramp, Chasm): the
 * take-off lands at the snapped whole degree and the landing keeps its
 * offset, so the flight's span never changes — there is no operation
 * that moves the bridge without the cliff, or the cliff without the
 * bridge (spec story 13). The drag's shortest way round the clock is
 * the move, so a pair carried across 12 o'clock goes the short way.
 */
export function moveJump(draft: EditorDraft, jump: JumpEntry, toRadians: number): EditorMutation {
  if (!isPartOf(draft.file.content.jumps, jump)) {
    return { ok: false, reason: 'that jump is not part of this draft' }
  }
  const from = radiansToDegrees(toRadians)
  const shift = shortestShift(jump.from, from)
  const to = (jump.to + shift + 360) % 360
  const jumps = draft.file.content.jumps.map((other) => (other === jump ? { ...jump, from, to } : other))
  return apply(draft, { ...draft.file.content, jumps })
}

/**
 * Add a Ramp over its Chasm: one jump line, the take-off and landing
 * snapped to whole degrees. The loader governs the flight — it must go
 * somewhere, span at least 3 and at most 60 degrees.
 */
export function addJump(draft: EditorDraft, fromRadians: number, toRadians: number): EditorMutation {
  const jumps = [
    ...draft.file.content.jumps,
    { from: radiansToDegrees(fromRadians), to: radiansToDegrees(toRadians), line: 0 },
  ]
  return apply(draft, { ...draft.file.content, jumps })
}

/** Remove a Ramp and its Chasm together — the one jump line is the pair. */
export function removeJump(draft: EditorDraft, jump: JumpEntry): EditorMutation {
  if (!isPartOf(draft.file.content.jumps, jump)) {
    return { ok: false, reason: 'that jump is not part of this draft' }
  }
  const jumps = draft.file.content.jumps.filter((other) => other !== jump)
  return apply(draft, { ...draft.file.content, jumps })
}
