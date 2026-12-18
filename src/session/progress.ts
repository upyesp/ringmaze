import { loadMazeFile } from '../content/maze-file'
import { DAY_COUNT, dayKey, dayOfKey, isDayNumber } from '../content/day-identity'
import type { Pars } from '../content/pars'
import type { Route } from '../content/solver'
import type { Tier } from '../content/tiers'
import {
  cloneCustomText,
  customIdOfText,
  mintCustomId,
  nextDefaultCustomName,
  renamedCustomText,
  type CustomMazeDraft,
  type StoredCustomMaze,
} from './custom-mazes'

/**
 * Device persistence for progress (spec: "Progression and persistence —
 * Stored on the device under a versioned key"). The Session and the
 * screens never touch a storage API: storage goes through this adapter,
 * injected at construction, so tests use the in-memory adapter and the
 * browser hands in a localStorage wrapper.
 *
 * The adapter is deliberately dumb — strings in, strings out — so every
 * rule (the version, the shape, the merge) lives here, in the headless
 * layer.
 */
export interface ProgressAdapter {
  /** The stored string for a key, or null when nothing is stored. */
  read(key: string): string | null
  /** Store a string under a key. Failures are the adapter's to surface;
   * the store treats a throw as "not persisted" and carries on. */
  write(key: string, value: string): void
}

/**
 * An in-memory {@link ProgressAdapter} for tests (spec: "tests use an
 * in-memory adapter").
 */
export class InMemoryProgressAdapter implements ProgressAdapter {
  readonly #map = new Map<string, string>()

  read(key: string): string | null {
    return this.#map.get(key) ?? null
  }

  write(key: string, value: string): void {
    this.#map.set(key, value)
  }
}

/**
 * The versioned storage key. The version is part of the key so a future
 * shape change moves keys instead of misreading old ones; the payload
 * also carries the version, and anything that does not match is treated
 * as unknown data and reset (never crash on stored data).
 */
export const PROGRESS_STORAGE_KEY = 'ringmaze.progress.v6'
export const PROGRESS_STORAGE_VERSION = 6

/**
 * The v5 key this payload migrated from (ADR 0026: the Maze language's
 * `cove at` keyword became `blocker at`, so every stored Custom's file
 * text moves with it). One-time migration: each customs entry's file
 * text is respelled on read ({@link migrateV5CustomFileText}) and the
 * result persists under the v6 key on the store's next write. The
 * adapter has no delete, so the old key lingers in storage harmlessly.
 */
export const LEGACY_V5_PROGRESS_STORAGE_KEY = 'ringmaze.progress.v5'
const V5_PROGRESS_STORAGE_VERSION = 5

/**
 * A whole `cove at <angle>` part-line — the old keyword spelling
 * (ADR 0026), in the parser's own blocker-line shape. Only a line that
 * matches whole is the keyword line; a name, a comment, or any other
 * text merely containing the term never matches whole, and is never
 * touched by the migration below.
 */
const COVE_AT_LINE_PATTERN = /^cove\s+at\s+(\S+(?:\s+o'?clock)?)$/

/**
 * The v5→v6 Custom-file migration (ADR 0026): every whole `cove at`
 * line of a stored Custom's file text becomes the `blocker at`
 * spelling. The keyword is part of the Maze language, and the file is
 * the truth (ADR 0020), so v6 code could not otherwise parse the very
 * files its own store wrote. The respell is the migration's only
 * licensed edit — ids, names, Bests and every other byte ride along —
 * and it runs at read: what the store reads is what the next write
 * persists, so the migration happens once per device. A line the
 * pattern cannot match is left alone, and an entry whose file still
 * fails to parse drops at read, like any unusable entry.
 */
const migrateV5CustomFileText = (fileText: string): string =>
  fileText
    .split('\n')
    .map((line) => line.replace(COVE_AT_LINE_PATTERN, 'blocker at $1'))
    .join('\n')

/**
 * The v4 key, the deepest legacy read (ADR 0022: Custom Mazes joined
 * the payload there; a v4 payload has no customs at all). The adapter
 * has no delete, so the old key lingers in storage harmlessly; the v6
 * key is authoritative once written, and the v4 payload is read only
 * while both newer keys are missing or unusable.
 */
export const LEGACY_PROGRESS_STORAGE_KEY = 'ringmaze.progress.v4'
const LEGACY_PROGRESS_STORAGE_VERSION = 4

/**
 * A Maze's storage key: for a played Maze its Tier and number
 * (GLOSSARY: Maze file — a Maze is its file, and its number line is its
 * identity); for a Custom Maze the `custom` id itself (ADR 0022), which
 * can never collide with a `tier:number` key — ids are 6–16 lowercase
 * alphanumerics, keys carry the colon. A content change that alters a
 * Maze itself is a storage-version change: bump
 * {@link PROGRESS_STORAGE_VERSION} (and the key) so old bests, earned on
 * the old Maze, never masquerade as the new Maze's.
 */
export function mazeStorageKey(tier: Tier, number: number): string {
  return `${tier}:${number}`
}

/**
 * The persisted payload (version 6). The version is part of the key, so
 * a shape change that old code could not read would move keys; the one
 * field added after the first v1 payload shipped — the first-Hint
 * confirmation — is optional and defaulted (unconfirmed), so v1 code
 * that predates it still reads these payloads, and these readers accept
 * payloads without the field. Version 4 exists for the same reason v3
 * did: the content became Maze files (ADR 0020), changing every Maze
 * slightly (whole-degree placement) and every key (tier:number), so
 * bests earned on the seeded Mazes reset instead of masquerading as the
 * file Mazes' (ADR 0006; ADR 0020).
 *
 * Version 5 (ADR 0022) gains the Custom Mazes: per-custom entries keyed
 * by the custom id — file text, verified Route, Pars — while their
 * Stars and Bests live in the same bestStars/bestSolveTimeMs maps as
 * the played set's, keyed by the custom id (which can never collide
 * with a tier:number key). The result is one payload, one writer, and
 * a reset that clears every Maze's results in one stroke while keeping
 * the Customs themselves.
 *
 * Version 6 (ADR 0026) respells the Maze language's `cove at` keyword
 * as `blocker at`. The keyword is part of every stored Custom's file
 * text — the file is the truth (ADR 0020) — so v6 reads a v5 payload
 * once, respelling each Custom's `cove at` lines in flight
 * ({@link migrateV5CustomFileText}); ids, names, Bests and flags are
 * untouched. A v4 payload (no customs) is still read when no newer
 * payload is usable ({@link LEGACY_PROGRESS_STORAGE_KEY}).
 */
interface ProgressPayload {
  readonly version: number
  /** Best (maximum ever) Stars per Maze key — played, custom and day alike. */
  readonly bestStars: Record<string, number>
  /** Best (minimum ever) Solve Time per Maze key, milliseconds — played,
   * custom and day alike. */
  readonly bestSolveTimeMs: Record<string, number>
  /** Whether the device has acknowledged the first-Hint cost dialog. */
  readonly hintConfirmed: boolean
  /** Whether the device has completed the first-run coach (ticket #15).
   * Optional-and-defaulted (false) so payloads from before the flag
   * existed still read: the coach simply shows once, which is its rule. */
  readonly coachSeen: boolean
  /**
   * How many Tier boundaries' unlock celebrations the device has seen
   * (GLOSSARY: Tier Unlock; ADR 0017): solving the tenth Maze of a Tier
   * names the next Tier on the banner once, and this count is the once.
   * Optional-and-defaulted (0) so payloads from before it existed still
   * read: every boundary simply celebrates once more, which is the rule
   * after a reset anyway. Progress, not a preference: cleared by
   * {@link ProgressStore.resetProgress} with the Bests, like the coach
   * flag.
   */
  readonly tierUnlocksSeen?: number
  /**
   * The stored Custom Mazes, keyed by the custom id their results use
   * (ADR 0022). Optional-and-defaulted (empty) so the v4 payload reads
   * as a payload without Customs — which, at v4, it is.
   */
  readonly customs?: Record<string, StoredCustomMaze>
}

const emptyPayload = (): ProgressPayload => ({
  version: PROGRESS_STORAGE_VERSION,
  bestStars: {},
  bestSolveTimeMs: {},
  hintConfirmed: false,
  coachSeen: false,
  tierUnlocksSeen: 0,
  customs: {},
})

/** Stars are 1–3 (spec: "Stars"); nothing else stored is plausible. */
const isPlausibleStars = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 1 && value <= 3

/**
 * Whether a key names a day the Day collection does not answer — a
 * `day:NNN` whose number is outside 1…366 (ADR 0025). An entry under
 * such a key can never be read back (the day readers refuse the day),
 * so it drops at parse like any implausible entry: foreign or corrupt
 * data never accumulates. Keys that are not day keys at all — Tier
 * keys, custom ids — are not this rule's business.
 */
const isForeignDayKey = (key: string): boolean => {
  const day = dayOfKey(key)
  return day !== undefined && !isDayNumber(day)
}

/** Solve Times are positive finite milliseconds. */
const isPlausibleSolveTimeMs = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The walls and rings a Route step may name (GLOSSARY: Route). */
const isPlausibleRouteStep = (value: unknown): boolean =>
  isRecord(value) &&
  (value.ring === 'outer' || value.ring === 'inner') &&
  (value.wall === 'entry' || value.wall === 'moat' || value.wall === 'transfer' || value.wall === 'home') &&
  typeof value.gateIndex === 'number' &&
  Number.isInteger(value.gateIndex) &&
  value.gateIndex >= 0 &&
  typeof value.rotation === 'number' &&
  Number.isFinite(value.rotation) &&
  (value.role === 'align' || value.role === 'carry')

/** A stored Route is structurally a Route: at least one step of the
 * right shape and a finite rotation. Whether it solves its Maze is the
 * verifier's assurance at save time — never re-checked at boot (no
 * solver run at launch, spec #41 story 32). */
const isPlausibleRoute = (value: unknown): value is Route =>
  isRecord(value) &&
  Array.isArray(value.steps) &&
  value.steps.length > 0 &&
  value.steps.every((step) => isPlausibleRouteStep(step)) &&
  typeof value.rotation === 'number' &&
  Number.isFinite(value.rotation)

/** Pars are positive finite numbers (a Maze that beats nothing is not a
 * pars figure). */
const isPlausiblePars = (value: unknown): value is Pars =>
  isRecord(value) &&
  typeof value.rotationPar === 'number' &&
  Number.isFinite(value.rotationPar) &&
  value.rotationPar > 0 &&
  typeof value.solveTimeParMs === 'number' &&
  Number.isFinite(value.solveTimeParMs) &&
  value.solveTimeParMs > 0

/**
 * One stored Custom Maze entry, read defensively: the file text must be
 * a Maze file that parses, must carry its own `custom` line matching
 * the key it is stored under, and must carry its Maze name (the store's
 * save rule). An entry is either *verified* — a plausible Route and
 * Pars, the pair, never one half — or *unverified* — neither, an import
 * awaiting its first-open verification (ticket #46). An entry that
 * fails any of these is dropped — one bad Custom must not poison the
 * collection, and the next write persists the collection without it.
 *
 * A legacy payload's file text may need a one-time respell before it
 * can parse (the v5 keyword migration): pass `migrateFileText` and the
 * entry is stored under its migrated text, so the next write persists
 * the migration.
 */
function parseStoredCustom(
  key: string,
  value: unknown,
  migrateFileText?: (fileText: string) => string,
): StoredCustomMaze | null {
  if (!isRecord(value) || typeof value.fileText !== 'string' || value.fileText === '') {
    return null
  }
  const verifiedRoute = isPlausibleRoute(value.route) ? value.route : null
  const verifiedPars = isPlausiblePars(value.pars) ? value.pars : null
  // Either both (verified) or neither (unverified, ticket #46) — never
  // one half: a Route without Pars verifies nothing.
  if ((verifiedRoute === null) !== (verifiedPars === null)) {
    return null
  }
  // A v5 payload's files still speak the old keyword (ADR 0026); a
  // current payload's file text is read exactly as stored.
  const fileText = migrateFileText === undefined ? value.fileText : migrateFileText(value.fileText)
  try {
    const file = loadMazeFile(fileText)
    if (file.meta.customId !== key || file.meta.name === undefined) {
      return null
    }
  } catch {
    // A file that no longer parses is not a Maze; drop the entry.
    return null
  }
  return {
    fileText,
    route: verifiedRoute,
    pars: verifiedPars,
  }
}

/**
 * Whether a stored Custom Maze is Unverified (GLOSSARY): its entry
 * carries no Route yet — an import kept the moment it parsed, awaiting
 * its first-open verification (ticket #46). One owner of the gate
 * fact, so the readers that act on it (the gallery card's Verify
 * affordance, verifyStored's already-verified guard) cannot drift
 * apart. A verified entry's Pars always rides with its Route (the pair,
 * never one half — {@link parseStoredCustom}), so this one null is the
 * whole state.
 */
export const isUnverified = (entry: StoredCustomMaze): boolean => entry.route === null

/**
 * Parse stored data defensively (spec: "Unknown or corrupt data resets
 * gracefully to defaults rather than crashing"). A payload that is not
 * the expected shape — wrong version, wrong fields — resets wholly;
 * individual entries with implausible values are dropped so one bad
 * Maze's best cannot poison the rest.
 */
function parsePayload(raw: string | null, expectedVersion: number): ProgressPayload | null {
  if (raw === null || raw === '') {
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(parsed) || parsed.version !== expectedVersion) {
    return null
  }
  const bestStars = isRecord(parsed.bestStars) ? parsed.bestStars : null
  const bestSolveTimeMs = isRecord(parsed.bestSolveTimeMs) ? parsed.bestSolveTimeMs : null
  if (bestStars === null || bestSolveTimeMs === null) {
    return null
  }
  const stars: Record<string, number> = {}
  for (const [key, value] of Object.entries(bestStars)) {
    if (isPlausibleStars(value) && !isForeignDayKey(key)) {
      stars[key] = value
    }
  }
  const times: Record<string, number> = {}
  for (const [key, value] of Object.entries(bestSolveTimeMs)) {
    if (isPlausibleSolveTimeMs(value) && !isForeignDayKey(key)) {
      times[key] = value
    }
  }
  const customs: Record<string, StoredCustomMaze> = {}
  // Customs joined the payload at v5 (ADR 0022), so every version since
  // parses them; a v5 payload's files are respelled on the way in — the
  // keyword rename (ADR 0026) is the one change the stored files
  // themselves must move for.
  if (expectedVersion >= V5_PROGRESS_STORAGE_VERSION && isRecord(parsed.customs)) {
    for (const [key, value] of Object.entries(parsed.customs)) {
      const entry = parseStoredCustom(
        key,
        value,
        expectedVersion === V5_PROGRESS_STORAGE_VERSION ? migrateV5CustomFileText : undefined,
      )
      if (entry !== null) {
        customs[key] = entry
      }
    }
  }
  // A payload from before a flag existed reads as unset: the coach
  // simply shows once more and the dialog asks once more, which are the
  // rules they exist for.
  return {
    version: PROGRESS_STORAGE_VERSION,
    bestStars: stars,
    bestSolveTimeMs: times,
    hintConfirmed: parsed.hintConfirmed === true,
    coachSeen: parsed.coachSeen === true,
    tierUnlocksSeen:
      typeof parsed.tierUnlocksSeen === 'number' &&
      Number.isFinite(parsed.tierUnlocksSeen) &&
      Number.isInteger(parsed.tierUnlocksSeen) &&
      parsed.tierUnlocksSeen >= 0
        ? parsed.tierUnlocksSeen
        : 0,
    customs,
  }
}

/**
 * The day number a day-progress call addresses, validated: the Day
 * collection answers 1…366 (ADR 0025), and a solve or a best outside it
 * is a caller bug, not a state — it would write a `day:NNN` key no Day
 * Maze answers and read as never-solved forever. The key format itself
 * is the collection's own (day-identity's {@link dayKey}), the very key
 * the checked-in pars and Routes are transcribed under, so progress and
 * content name a Day Maze identically by construction.
 */
const requireDay = (day: number): number => {
  if (!isDayNumber(day)) {
    throw new Error(`no Day Maze for ${day} — day progress answers 1…${DAY_COUNT} (ADR 0025)`)
  }
  return day
}

/**
 * The progress of one device: best Stars (maximum ever) and best Solve
 * Time (minimum ever) per Maze, persisted through the injected adapter
 * under the versioned key. A worse replay never lowers a best; that rule
 * lives here so every caller gets it (spec: "Bests — a worse replay
 * never lowers them").
 */
export class ProgressStore {
  readonly #adapter: ProgressAdapter
  #bestStars: Record<string, number>
  #bestSolveTimeMs: Record<string, number>
  /** The device's once-ever acknowledgement of the Hint cost. */
  #hintConfirmed: boolean
  /** The device's once-ever completion of the first-run coach. */
  #coachSeen: boolean
  /** How many Tier boundaries' unlock celebrations the device has seen. */
  #tierUnlocksSeen: number
  /** The stored Custom Mazes by id (ADR 0022), in stored order. */
  readonly #customs = new Map<string, StoredCustomMaze>()

  constructor(adapter: ProgressAdapter) {
    this.#adapter = adapter
    // The v6 payload is authoritative; below it a v5 payload (the
    // keyword rename's source, ADR 0026) is read while no usable v6
    // payload exists — its Customs' `cove at` lines respelled once, in
    // flight — and a v4 payload (the version the Customs bump migrated
    // from, ADR 0022) is read while neither newer one is usable; a
    // throwing adapter reads as "nothing stored". The migrated payload
    // persists on the store's next write, like any other change; until
    // then re-reading a legacy key is idempotent.
    let payload: ProgressPayload | null = null
    try {
      payload = parsePayload(adapter.read(PROGRESS_STORAGE_KEY), PROGRESS_STORAGE_VERSION)
    } catch {
      payload = null
    }
    if (payload === null) {
      try {
        payload = parsePayload(adapter.read(LEGACY_V5_PROGRESS_STORAGE_KEY), V5_PROGRESS_STORAGE_VERSION)
      } catch {
        payload = null
      }
    }
    if (payload === null) {
      try {
        payload = parsePayload(adapter.read(LEGACY_PROGRESS_STORAGE_KEY), LEGACY_PROGRESS_STORAGE_VERSION)
      } catch {
        payload = null
      }
    }
    if (payload === null) {
      payload = emptyPayload()
    }
    this.#bestStars = { ...payload.bestStars }
    this.#bestSolveTimeMs = { ...payload.bestSolveTimeMs }
    this.#hintConfirmed = payload.hintConfirmed
    this.#coachSeen = payload.coachSeen
    this.#tierUnlocksSeen = payload.tierUnlocksSeen ?? 0
    for (const [customId, entry] of Object.entries(payload.customs ?? {})) {
      this.#customs.set(customId, entry)
    }
  }

  /** The best Stars ever recorded for the Maze, or null for none. */
  bestStars(mazeKey: string): number | null {
    return this.#bestStars[mazeKey] ?? null
  }

  /** The best Solve Time ever recorded for the Maze (ms), or null for none. */
  bestSolveTimeMs(mazeKey: string): number | null {
    return this.#bestSolveTimeMs[mazeKey] ?? null
  }

  /**
   * Whether the device still owes the first-Hint confirmation (spec:
   * "a Hint button... asks for confirmation the first time it is used,
   * explaining the cost"). A preference, not progress: resetting
   * progress clears Mazes' results and the coach flag, and keeps this,
   * like theme and sound — a player who chose "don't ask again" is not
   * re-asked because their Stars were wiped.
   */
  hintConfirmationNeeded(): boolean {
    return !this.#hintConfirmed
  }

  /** Record the device's acknowledgement and persist it. A persistence
   * failure is swallowed — the in-memory flag stays set. */
  recordHintConfirmation(): void {
    this.#hintConfirmed = true
    this.#persist()
  }

  /** Whether the first-run coach has been completed on this device
   * (ticket #15): the coach shows until both gestures have been
   * performed once, then never again — including after a reload.
   * Progress, not a preference: resetting progress clears it
   * ({@link resetProgress}, and spec: "Reset progress clears Mazes'
   * results and the coach flag"). */
  coachSeen(): boolean {
    return this.#coachSeen
  }

  /** How many Tier boundaries' unlock celebrations the device has seen
   * (GLOSSARY: Tier Unlock). Progress, not a preference: resetting
   * progress clears it with the Bests, so a reset replays the next
   * boundary's banner. */
  tierUnlocksSeen(): number {
    return this.#tierUnlocksSeen
  }

  /** The stored Custom Mazes' ids, in stored order (ADR 0022). */
  customIds(): string[] {
    return [...this.#customs.keys()]
  }

  /** The stored Custom Maze with this id — its file text, verified
   * Route and Pars — or null for no such Custom. */
  customMaze(customId: string): StoredCustomMaze | null {
    return this.#customs.get(customId) ?? null
  }

  /** The stored Custom Maze with this id, or a loud failure: callers
   * address Customs by ids the gallery handed them, so an unknown id is
   * a bug, not a state. */
  #requireCustom(customId: string): StoredCustomMaze {
    const entry = this.#customs.get(customId)
    if (entry === undefined) {
      throw new Error(`no Custom Maze “${customId}” is stored`)
    }
    return entry
  }

  /**
   * Store a verified Custom Maze (ADR 0022; the save flow's last step):
   * its file text under its own `custom` id, with the Route and Pars
   * its verification produced. The store verifies the *file*: it must
   * parse, carry its Maze name, and carry the very id it is stored as —
   * a MazeFileError for a bad file, a plain Error for anything else. The
   * Route and Pars are stored as the verification's product, trusted as
   * data: verifying is the save flow's job (the solver never runs
   * here, so no solve ever runs at boot, spec #41 story 32). Re-saving
   * an id replaces it — the import flow's Replace.
   */
  saveCustomMaze(customId: string, entry: StoredCustomMaze): void {
    const file = loadMazeFile(entry.fileText)
    if (file.meta.customId !== customId) {
      throw new Error(
        `the file carries custom ${file.meta.customId ?? 'none'} — it cannot be stored as ${customId}`,
      )
    }
    if (file.meta.name === undefined) {
      throw new Error('a stored Custom Maze carries its Maze name — name it first ("Custom 1", …)')
    }
    if (!isPlausibleRoute(entry.route)) {
      throw new Error('a Custom Maze is saved with its verified Route (steps and rotation)')
    }
    if (!isPlausiblePars(entry.pars)) {
      throw new Error('a Custom Maze is saved with its verified Pars (positive rotation and Solve Time)')
    }
    this.#customs.set(customId, entry)
    this.#persist()
  }

  /**
   * Store an *imported* Custom Maze before its verification (ADR 0022's
   * first-open verification; ticket #46): the file is kept the moment
   * it parses — under its own `custom` id, with no Route or Pars — so a
   * cancelled, budget-failed or refused verification leaves the
   * received Maze stored, awaiting another first-open verification,
   * and never half-broken. Re-importing an id replaces the stored file
   * wholesale (the import flow's Replace) while the results keyed by
   * the id stay. The text must parse as a custom file carrying its
   * Maze name — MazeFileError for a grammar mistake, a plain Error
   * otherwise; the import flow names a nameless file before calling.
   * Returns the custom id the file was stored under.
   */
  importCustomMaze(fileText: string): string {
    const file = loadMazeFile(fileText)
    if (file.meta.customId === undefined) {
      throw new Error('an import is a Custom Maze file — it carries its `custom` line')
    }
    if (file.meta.name === undefined) {
      throw new Error('a stored Custom Maze carries its Maze name — name it first ("Custom 1", …)')
    }
    const customId = file.meta.customId
    this.#customs.set(customId, { fileText, route: null, pars: null })
    this.#persist()
    return customId
  }

  /**
   * Mint a fresh draft from a Template's file text (spec stories 2–5):
   * a new grammar-valid id unique among the stored Customs, the next
   * default name ("Custom 1", … — never the Template's), and the
   * Template's parts, rules and provenance in canonical file text. The
   * draft is returned, not stored: a draft becomes a Custom Maze only
   * through {@link saveCustomMaze}, after its verification. A Template
   * that is not a valid Maze file throws MazeFileError.
   */
  createCustomDraft(templateText: string): CustomMazeDraft {
    const customId = mintCustomId(new Set(this.#customs.keys()))
    const name = nextDefaultCustomName(this.customNames())
    return { customId, name, fileText: cloneCustomText(templateText, customId, name) }
  }

  /** The stored Customs' Maze names (each entry is name-checked at
   * save and at read), in stored order — the input the default-name
   * rule ("Custom 1", …) counts against, unverified Customs included. */
  customNames(): string[] {
    return [...this.#customs.values()].map((entry) => loadMazeFile(entry.fileText).meta.name!)
  }

  /**
   * Rename a stored Custom Maze (spec story 21): the name line is
   * rewritten in its file text; the custom id — and so every result
   * keyed by it — is untouched. An empty or overlong name throws
   * MazeFileError, and nothing is stored.
   */
  renameCustomMaze(customId: string, name: string): void {
    const entry = this.#requireCustom(customId)
    this.#customs.set(customId, { ...entry, fileText: renamedCustomText(entry.fileText, name) })
    this.#persist()
  }

  /**
   * Share a stored Custom Maze (spec story 37): the raw Maze file text,
   * exactly as stored — the same human-readable format the played set
   * ships, carrying the `custom` line that re-identifies it on a
   * friend's device.
   */
  shareCustomText(customId: string): string {
    return this.#requireCustom(customId).fileText
  }

  /**
   * Delete a stored Custom Maze (spec story 34): its file, Route, Pars
   * and its results — the Stars and Bests keyed by its id — all go
   * together. Other Customs are untouched.
   */
  deleteCustomMaze(customId: string): void {
    this.#requireCustom(customId)
    this.#customs.delete(customId)
    delete this.#bestStars[customId]
    delete this.#bestSolveTimeMs[customId]
    this.#persist()
  }

  /**
   * Duplicate detection for an import (spec story 43): parse the
   * candidate text and report which stored Custom — if any — already
   * owns its id: the decision data Replace / Keep both are chosen from.
   * The choice itself is the Import dialog's, not the store's (ticket
   * T7 builds that UI). A text that does not parse throws
   * MazeFileError; a text with no `custom` line (a played Maze's file)
   * reports a null id — it is not player-authored and cannot be
   * imported as one.
   */
  duplicateCustom(text: string): { customId: string | null; duplicateOf: string | null } {
    const customId = customIdOfText(text)
    const duplicateOf = customId !== null && this.#customs.has(customId) ? customId : null
    return { customId, duplicateOf }
  }
  /** Record the next boundary's celebration as seen (raising the count
   * to at least `count`) and persist. A persistence failure is swallowed
   * — the in-memory count stays set, so the running session never
   * replays the banner. */
  recordTierUnlockSeen(count: number): void {
    this.#tierUnlocksSeen = Math.max(this.#tierUnlocksSeen, count)
    this.#persist()
  }

  /** Record the coach's completion and persist it. A persistence
   * failure is swallowed — the in-memory flag stays set, so the coach
   * stays done for the running session. */
  recordCoachSeen(): void {
    this.#coachSeen = true
    this.#persist()
  }

  /**
   * Reset progress (spec: "Reset progress clears Mazes' results and the
   * coach flag; theme and sound are kept"): every Maze's Bests go — the
   * played set's and the Customs' alike (ADR 0022: reset clears Custom
   * results, never the Mazes themselves) — and the coach-seen flag
   * clears (the first-run coach shows again), while the first-Hint
   * acknowledgement — a preference, not progress — stays. The Custom
   * Mazes themselves: kept, files, Routes, Pars and all. Theme and sound
   * live under the separate preferences key, so they survive
   * structurally (ADR 0011). The gallery re-locks in the same stroke:
   * unlocks are the Bests (ADR 0008).
   */
  resetProgress(): void {
    this.#bestStars = {}
    this.#bestSolveTimeMs = {}
    this.#coachSeen = false
    this.#tierUnlocksSeen = 0
    this.#persist()
  }

  /**
   * A solved Attempt: raise the Maze's best Stars, lower its best Solve
   * Time, and persist. A persistence failure is swallowed — the in-memory
   * bests stay correct for the running session.
   */
  recordSolve(mazeKey: string, stars: number, solveTimeMs: number): void {
    const previousStars = this.#bestStars[mazeKey]
    this.#bestStars[mazeKey] = previousStars === undefined ? stars : Math.max(previousStars, stars)
    const previousTime = this.#bestSolveTimeMs[mazeKey]
    this.#bestSolveTimeMs[mazeKey] = previousTime === undefined ? solveTimeMs : Math.min(previousTime, solveTimeMs)
    this.#persist()
  }

  /**
   * A solved Attempt on the Puzzle of the Day (ADR 0025): scored
   * exactly like any Attempt — {@link recordSolve}'s best rules — but
   * keyed by the day number under the collection's `day:NNN` key, never
   * a calendar date. A recurring Maze therefore keeps its best across
   * years (Feb 29's Maze 60 is non-leap Mar 1's Maze 60), and day bests
   * stay outside the Tier keys the Gallery's lifetime total reads.
   * Throws outside 1…366: {@link requireDay}.
   */
  recordDaySolve(day: number, stars: number, solveTimeMs: number): void {
    this.recordSolve(dayKey(requireDay(day)), stars, solveTimeMs)
  }

  /** The best Stars ever recorded for the day-numbered Maze, or null
   * for none. Throws outside 1…366: {@link requireDay}. */
  bestDayStars(day: number): number | null {
    return this.bestStars(dayKey(requireDay(day)))
  }

  /** The best Solve Time ever recorded for the day-numbered Maze (ms),
   * or null for none. Throws outside 1…366: {@link requireDay}. */
  bestDaySolveTimeMs(day: number): number | null {
    return this.bestSolveTimeMs(dayKey(requireDay(day)))
  }

  /** Serialise the whole payload through the adapter; failures are swallowed. */
  #persist(): void {
    const payload: ProgressPayload = {
      version: PROGRESS_STORAGE_VERSION,
      bestStars: this.#bestStars,
      bestSolveTimeMs: this.#bestSolveTimeMs,
      hintConfirmed: this.#hintConfirmed,
      coachSeen: this.#coachSeen,
      tierUnlocksSeen: this.#tierUnlocksSeen,
      customs: Object.fromEntries(this.#customs),
    }
    try {
      this.#adapter.write(PROGRESS_STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // Not persisted (quota, private mode, a failing test adapter):
      // the session's state stays right in memory.
    }
  }
}
