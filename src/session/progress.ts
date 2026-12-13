import type { Tier } from '../content/tiers'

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
export const PROGRESS_STORAGE_KEY = 'ringmaze.progress.v4'
export const PROGRESS_STORAGE_VERSION = 4

/**
 * A Maze's storage key: its Tier and number (GLOSSARY: Maze file — a
 * Maze is its file, and its number line is its identity; seeds are
 * provenance in the file's header comments, not keys). A content change
 * that alters a Maze itself is a storage-version change: bump
 * {@link PROGRESS_STORAGE_VERSION} (and the key) so old bests, earned on
 * the old Maze, never masquerade as the new Maze's.
 */
export function mazeStorageKey(tier: Tier, number: number): string {
  return `${tier}:${number}`
}

/**
 * The persisted payload (version 4). The version is part of the key, so
 * a shape change that old code could not read would move keys; the one
 * field added after the first v1 payload shipped — the first-Hint
 * confirmation — is optional and defaulted (unconfirmed), so v1 code
 * that predates it still reads these payloads, and these readers accept
 * payloads without the field. Version 4 exists for the same reason v3
 * did: the content became Maze files (ADR 0020), changing every Maze
 * slightly (whole-degree placement) and every key (tier:number), so
 * bests earned on the seeded Mazes reset instead of masquerading as the
 * file Mazes' (ADR 0006; ADR 0020).
 */
interface ProgressPayload {
  readonly version: number
  /** Best (maximum ever) Stars per Maze key. */
  readonly bestStars: Record<string, number>
  /** Best (minimum ever) Solve Time per Maze key, milliseconds. */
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
}

const emptyPayload = (): ProgressPayload => ({
  version: PROGRESS_STORAGE_VERSION,
  bestStars: {},
  bestSolveTimeMs: {},
  hintConfirmed: false,
  coachSeen: false,
  tierUnlocksSeen: 0,
})

/** Stars are 1–3 (spec: "Stars"); nothing else stored is plausible. */
const isPlausibleStars = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 1 && value <= 3

/** Solve Times are positive finite milliseconds. */
const isPlausibleSolveTimeMs = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Parse stored data defensively (spec: "Unknown or corrupt data resets
 * gracefully to defaults rather than crashing"). A payload that is not
 * the expected shape — wrong version, wrong fields — resets wholly;
 * individual entries with implausible values are dropped so one bad
 * Maze's best cannot poison the rest.
 */
function parsePayload(raw: string | null): ProgressPayload {
  if (raw === null || raw === '') {
    return emptyPayload()
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return emptyPayload()
  }
  if (!isRecord(parsed) || parsed.version !== PROGRESS_STORAGE_VERSION) {
    return emptyPayload()
  }
  const bestStars = isRecord(parsed.bestStars) ? parsed.bestStars : null
  const bestSolveTimeMs = isRecord(parsed.bestSolveTimeMs) ? parsed.bestSolveTimeMs : null
  if (bestStars === null || bestSolveTimeMs === null) {
    return emptyPayload()
  }
  const stars: Record<string, number> = {}
  for (const [key, value] of Object.entries(bestStars)) {
    if (isPlausibleStars(value)) {
      stars[key] = value
    }
  }
  const times: Record<string, number> = {}
  for (const [key, value] of Object.entries(bestSolveTimeMs)) {
    if (isPlausibleSolveTimeMs(value)) {
      times[key] = value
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
  }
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

  constructor(adapter: ProgressAdapter) {
    this.#adapter = adapter
    let payload = emptyPayload()
    try {
      payload = parsePayload(adapter.read(PROGRESS_STORAGE_KEY))
    } catch {
      // A throwing adapter reads as "nothing stored": defaults.
      payload = emptyPayload()
    }
    this.#bestStars = { ...payload.bestStars }
    this.#bestSolveTimeMs = { ...payload.bestSolveTimeMs }
    this.#hintConfirmed = payload.hintConfirmed
    this.#coachSeen = payload.coachSeen
    this.#tierUnlocksSeen = payload.tierUnlocksSeen ?? 0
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
   * coach flag; theme and sound are kept"): every Maze's Bests go and
   * the coach-seen flag clears (the first-run coach shows again), while
   * the first-Hint acknowledgement — a preference, not progress — stays.
   * Theme and sound live under the separate preferences key, so they
   * survive structurally (ADR 0011). The gallery re-locks in the same
   * stroke: unlocks are the Bests (ADR 0008).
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

  /** Serialise the whole payload through the adapter; failures are swallowed. */
  #persist(): void {
    const payload: ProgressPayload = {
      version: PROGRESS_STORAGE_VERSION,
      bestStars: this.#bestStars,
      bestSolveTimeMs: this.#bestSolveTimeMs,
      hintConfirmed: this.#hintConfirmed,
      coachSeen: this.#coachSeen,
      tierUnlocksSeen: this.#tierUnlocksSeen,
    }
    try {
      this.#adapter.write(PROGRESS_STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // Not persisted (quota, private mode, a failing test adapter):
      // the session's state stays right in memory.
    }
  }
}
