import { describe, expect, it } from 'vitest'
import {
  PREFERENCES_STORAGE_KEY,
  PREFERENCES_STORAGE_VERSION,
  PreferencesStore,
} from '../src/session/preferences'
import { InMemoryProgressAdapter, PROGRESS_STORAGE_KEY, type ProgressAdapter } from '../src/session/progress'

/** An adapter pre-seeded with a raw payload under the preferences key. */
const seededAdapter = (raw: string | null): ProgressAdapter => {
  const backing = new Map<string, string>()
  if (raw !== null) {
    backing.set(PREFERENCES_STORAGE_KEY, raw)
  }
  return {
    read: (key) => backing.get(key) ?? null,
    write: (key, value) => {
      backing.set(key, value)
    },
  }
}

const storedPayload = (adapter: ProgressAdapter): unknown =>
  JSON.parse(adapter.read(PREFERENCES_STORAGE_KEY) ?? 'null')

describe('the preferences store', () => {
  it('defaults to the System theme on a fresh device', () => {
    expect(new PreferencesStore(new InMemoryProgressAdapter()).theme).toBe('system')
  })

  it('persists a theme choice through the adapter', () => {
    const adapter = new InMemoryProgressAdapter()
    new PreferencesStore(adapter).setTheme('dark')
    expect(storedPayload(adapter)).toMatchObject({ theme: 'dark' })
  })

  it('reads a chosen theme back after a reload', () => {
    const adapter = new InMemoryProgressAdapter()
    new PreferencesStore(adapter).setTheme('light')
    expect(new PreferencesStore(adapter).theme).toBe('light')
  })

  it('resets gracefully to the default on corrupt data, never crashing', () => {
    expect(new PreferencesStore(seededAdapter('not json at all')).theme).toBe('system')
    expect(new PreferencesStore(seededAdapter('{"version":99,"theme":"dark"}')).theme).toBe('system')
    expect(new PreferencesStore(seededAdapter('{"version":1,"theme":"sepia"}')).theme).toBe('system')
  })

  it('carries the version in its payload', () => {
    const adapter = new InMemoryProgressAdapter()
    new PreferencesStore(adapter).setTheme('dark')
    expect(storedPayload(adapter)).toMatchObject({ version: PREFERENCES_STORAGE_VERSION })
  })

  it('lives under its own key, apart from the progress payload', () => {
    const adapter = new InMemoryProgressAdapter()
    new PreferencesStore(adapter).setTheme('dark')
    // The versioned progress key is untouched by a theme change.
    expect(adapter.read(PROGRESS_STORAGE_KEY)).toBeNull()
  })

  it('keeps a throwing adapter from crashing the game', () => {
    const store = new PreferencesStore({
      read: () => {
        throw new Error('read exploded')
      },
      write: () => {
        throw new Error('write exploded')
      },
    })
    expect(store.theme).toBe('system')
    // The in-memory choice stays right even when persistence fails.
    store.setTheme('light')
    expect(store.theme).toBe('light')
  })
})

describe('the sound preference seam', () => {
  it('defaults to on (the spec: one toggle, default on) — ticket #14 fills it', () => {
    expect(new PreferencesStore(new InMemoryProgressAdapter()).sound).toBe(true)
  })

  it('persists a sound choice through the adapter', () => {
    const adapter = new InMemoryProgressAdapter()
    new PreferencesStore(adapter).setSound(false)
    expect(storedPayload(adapter)).toMatchObject({ sound: false })
    expect(new PreferencesStore(adapter).sound).toBe(false)
  })

  it('resets gracefully to the default on corrupt data', () => {
    expect(new PreferencesStore(seededAdapter('{"version":1,"sound":"no"}')).sound).toBe(true)
  })
})
