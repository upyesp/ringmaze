import type { ProgressAdapter } from './progress'

/**
 * Device persistence for preferences (spec: "stored on the device", the
 * theme/sound half). Deliberately a separate versioned namespace from the
 * progress payload (ADR 0010): resetting progress wipes Mazes' results and
 * device flags while keeping theme and sound — different keys make that
 * keep-set structural, not a rule to remember. The same adapter seam as
 * progress is reused, so tests use the in-memory adapter and the browser
 * hands in the localStorage wrapper.
 */
export const PREFERENCES_STORAGE_KEY = 'ringmaze.preferences.v1'
export const PREFERENCES_STORAGE_VERSION = 1

/** The player's theme choice. 'system' follows the OS (the default). */
export type ThemeChoice = 'system' | 'light' | 'dark'

const THEME_CHOICES: readonly ThemeChoice[] = ['system', 'light', 'dark']

const isThemeChoice = (value: unknown): value is ThemeChoice =>
  typeof value === 'string' && (THEME_CHOICES as readonly string[]).includes(value)

interface PreferencesPayload {
  readonly version: number
  readonly theme: ThemeChoice
  /** The sound toggle's state; ticket #14 owns the audio behind it. */
  readonly sound: boolean
}

const emptyPayload = (): PreferencesPayload => ({
  version: PREFERENCES_STORAGE_VERSION,
  theme: 'system',
  sound: true,
})

/**
 * Parse stored data defensively (spec: "Unknown or corrupt data resets
 * gracefully to defaults rather than crashing"): wrong version, wrong
 * shape or an unknown theme falls back to the defaults field by field.
 */
function parsePayload(raw: string | null): PreferencesPayload {
  if (raw === null || raw === '') {
    return emptyPayload()
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return emptyPayload()
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return emptyPayload()
  }
  const record = parsed as Record<string, unknown>
  if (record.version !== PREFERENCES_STORAGE_VERSION) {
    return emptyPayload()
  }
  return {
    version: PREFERENCES_STORAGE_VERSION,
    theme: isThemeChoice(record.theme) ? record.theme : 'system',
    sound: typeof record.sound === 'boolean' ? record.sound : true,
  }
}

/**
 * The device's preferences: the theme choice and the sound toggle's
 * state, persisted through the injected adapter under their own versioned
 * key. Setting a value persists it; a persistence failure is swallowed —
 * the in-memory value stays right for the running session, exactly like
 * the progress store's.
 */
export class PreferencesStore {
  readonly #adapter: ProgressAdapter
  #theme: ThemeChoice
  #sound: boolean

  constructor(adapter: ProgressAdapter) {
    this.#adapter = adapter
    let payload = emptyPayload()
    try {
      payload = parsePayload(adapter.read(PREFERENCES_STORAGE_KEY))
    } catch {
      // A throwing adapter reads as "nothing stored": defaults.
      payload = emptyPayload()
    }
    this.#theme = payload.theme
    this.#sound = payload.sound
  }

  /** The chosen theme; 'system' follows the OS. The default is System. */
  get theme(): ThemeChoice {
    return this.#theme
  }

  /** Choose a theme and persist it. */
  setTheme(theme: ThemeChoice): void {
    this.#theme = theme
    this.#persist()
  }

  /** Whether sound is on. Defaults to on; ticket #14 builds the audio. */
  get sound(): boolean {
    return this.#sound
  }

  /** Turn sound on or off and persist it (the #14 seam: storage only). */
  setSound(sound: boolean): void {
    this.#sound = sound
    this.#persist()
  }

  /** Serialise the whole payload through the adapter; failures are swallowed. */
  #persist(): void {
    const payload: PreferencesPayload = {
      version: PREFERENCES_STORAGE_VERSION,
      theme: this.#theme,
      sound: this.#sound,
    }
    try {
      this.#adapter.write(PREFERENCES_STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // Not persisted (quota, private mode, a failing test adapter):
      // the in-memory preference stays right for the running session.
    }
  }
}
