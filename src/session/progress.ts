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
export const PROGRESS_STORAGE_KEY = 'ringmaze.progress.v1'
export const PROGRESS_STORAGE_VERSION = 1

/**
 * A Maze's storage key: its Tier and Seed (GLOSSARY: "the same Seed in
 * the same Tier always makes the same Maze, so its Pars and players'
 * best times stay comparable"). A generator version change that alters
 * seeded output is a storage-version change: bump
 * {@link PROGRESS_STORAGE_VERSION} (and the key) so old bests, earned on
 * the old Maze, never masquerade as the new Maze's.
 */
export function mazeStorageKey(tier: Tier, seed: string): string {
  return `${tier}:${seed}`
}

/**
 * The persisted payload (version 1). The version is part of the key, so
 * a shape change that old code could not read would move keys; the fields
 * added after the first v1 payload shipped — the first-Hint confirmation
 * and the device flags bag — are optional and defaulted, so v1 code that
 * predates them still reads these payloads, and these readers accept
 * payloads without them.
 */
interface ProgressPayload {
  readonly version: number
  /** Best (maximum ever) Stars per Maze key. */
  readonly bestStars: Record<string, number>
  /** Best (minimum ever) Solve Time per Maze key, milliseconds. */
  readonly bestSolveTimeMs: Record<string, number>
  /** Whether the device has acknowledged the first-Hint cost dialog. */
  readonly hintConfirmed: boolean
  /** One-time device acknowledgements (GLOSSARY: coach-seen and heirs);
   * reset clears the bag wholesale. */
  readonly flags: Record<string, true>
}

/**
 * The coach flag's storage name (ticket #15's seam): a "seen the coach
 * once" acknowledgement lives at `flags['coach-seen']`, so resetting
 * progress — which clears the whole bag — wipes it in the same stroke
 * (spec: "Reset progress clears Mazes' results and the coach flag").
 */
export const PROGRESS_FLAG_COACH_SEEN = 'coach-seen'

const emptyPayload = (): ProgressPayload => ({
  version: PROGRESS_STORAGE_VERSION,
  bestStars: {},
  bestSolveTimeMs: {},
  hintConfirmed: false,
  flags: {},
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
  // A payload from before the flag existed reads as unconfirmed: the
  // dialog simply asks once more, which is the rule it exists for.
  // A payload from before the flags bag existed reads as no flags.
  return {
    version: PROGRESS_STORAGE_VERSION,
    bestStars: stars,
    bestSolveTimeMs: times,
    hintConfirmed: parsed.hintConfirmed === true,
    flags: parseFlags(parsed.flags),
  }
}

/** Only `true` values are plausible flags; anything else is dropped. */
function parseFlags(raw: unknown): Record<string, true> {
  if (!isRecord(raw)) {
    return {}
  }
  const flags: Record<string, true> = {}
  for (const [name, value] of Object.entries(raw)) {
    if (value === true) {
      flags[name] = true
    }
  }
  return flags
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
  /** One-time device acknowledgements (the coach flag among them). */
  #flags: Record<string, true>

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
    this.#flags = { ...payload.flags }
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

  /** Whether a one-time device acknowledgement is set. */
  hasFlag(name: string): boolean {
    return this.#flags[name] === true
  }

  /** Set a one-time device acknowledgement (the coach flag, #15) and
   * persist it. A persistence failure is swallowed. */
  recordFlag(name: string): void {
    this.#flags[name] = true
    this.#persist()
  }

  /**
   * Reset progress (spec: "Reset progress clears Mazes' results and the
   * coach flag; theme and sound are kept"): every Maze's Bests go and
   * the device flags bag clears wholesale (the coach flag among them),
   * while the first-Hint acknowledgement — a preference, not progress —
   * stays. Theme and sound live under the separate preferences key, so
   * they survive structurally (ADR 0009). The gallery re-locks in the
   * same stroke: unlocks are the Bests (ADR 0008).
   */
  resetProgress(): void {
    this.#bestStars = {}
    this.#bestSolveTimeMs = {}
    this.#flags = {}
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
      flags: this.#flags,
    }
    try {
      this.#adapter.write(PROGRESS_STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // Not persisted (quota, private mode, a failing test adapter):
      // the session's state stays right in memory.
    }
  }
}
