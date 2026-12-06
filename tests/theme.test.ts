import { describe, expect, it } from 'vitest'
import { PALETTES, cssVariables } from '../src/presentation/palette'
import { ThemeController, type ThemeDom } from '../src/presentation/theme'
import { InMemoryProgressAdapter, type ProgressAdapter } from '../src/session/progress'
import { PreferencesStore } from '../src/session/preferences'

/**
 * A recording DOM stub: every write the controller makes is journalled,
 * so tests assert what the DOM would receive without a browser.
 */
interface Recording {
  readonly calls: { op: string; args: string[] }[]
  systemDark: boolean
  reducedMotion: boolean
  systemListeners: (() => void)[]
  motionListeners: (() => void)[]
}

const stubDom = (systemDark = false, reducedMotion = false): ThemeDom & Recording => {
  const rec: Recording = {
    calls: [],
    systemDark,
    reducedMotion,
    systemListeners: [],
    motionListeners: [],
  }
  const journal = (op: string, args: string[]): void => {
    rec.calls.push({ op, args })
  }
  // Getters/setters, not a spread: the tests flip rec's state through the
  // returned object, so the fields must alias, not copy.
  return {
    get systemDark() {
      return rec.systemDark
    },
    set systemDark(value) {
      rec.systemDark = value
    },
    get reducedMotion() {
      return rec.reducedMotion
    },
    set reducedMotion(value) {
      rec.reducedMotion = value
    },
    get calls() {
      return rec.calls
    },
    get systemListeners() {
      return rec.systemListeners
    },
    set systemListeners(value) {
      rec.systemListeners = value
    },
    get motionListeners() {
      return rec.motionListeners
    },
    set motionListeners(value) {
      rec.motionListeners = value
    },
    setRootTheme: (theme) => journal('root-theme', [theme]),
    setCssVariables: (variables) => {
      for (const [name, value] of Object.entries(variables)) journal('css-var', [name, value])
    },
    setDocumentThemeColor: (color) => journal('document-theme-color', [color]),
    setManifestThemeColor: (color) => journal('manifest-theme-color', [color]),
    systemPrefersDark: () => rec.systemDark,
    prefersReducedMotion: () => rec.reducedMotion,
    onSystemThemeChange: (listener) => {
      rec.systemListeners.push(listener)
      return () => {
        rec.systemListeners = rec.systemListeners.filter((l) => l !== listener)
      }
    },
    onReducedMotionChange: (listener) => {
      rec.motionListeners.push(listener)
      return () => {
        rec.motionListeners = rec.motionListeners.filter((l) => l !== listener)
      }
    },
  }
}

const preferences = (adapter: ProgressAdapter = new InMemoryProgressAdapter()): PreferencesStore =>
  new PreferencesStore(adapter)

/** All journalled values for one op ('css-var' pairs as a record). */
const opsOf = (dom: Recording, op: string): string[][] =>
  dom.calls.filter((call) => call.op === op).map((call) => call.args)

const cssVarsOf = (dom: Recording): Record<string, string> =>
  Object.fromEntries(opsOf(dom, 'css-var').map(([name, value]) => [name!, value!]))

describe('the theme controller', () => {
  it('applies the resolved theme once at construction', () => {
    const dom = stubDom(false)
    new ThemeController(preferences(), dom)
    expect(opsOf(dom, 'root-theme')).toEqual([['light']])
    expect(dom.calls.some((call) => call.op === 'document-theme-color')).toBe(true)
    expect(dom.calls.some((call) => call.op === 'manifest-theme-color')).toBe(true)
  })

  it('writes the whole palette out as named CSS variables', () => {
    const dom = stubDom(true)
    new ThemeController(preferences(), dom)
    const vars = cssVarsOf(dom)
    for (const [name, value] of Object.entries(cssVariables(PALETTES.dark))) {
      expect(vars[name], name).toBe(value)
    }
  })

  it('resolves System to the OS choice', () => {
    expect(new ThemeController(preferences(), stubDom(true)).effective).toBe('dark')
    expect(new ThemeController(preferences(), stubDom(false)).effective).toBe('light')
  })

  it('follows a live OS change while on System, without being asked', () => {
    const dom = stubDom(false)
    new ThemeController(preferences(), dom)
    expect(opsOf(dom, 'root-theme').at(-1)).toEqual(['light'])
    dom.systemDark = true
    for (const listener of dom.systemListeners) listener()
    expect(opsOf(dom, 'root-theme').at(-1)).toEqual(['dark'])
    // The tab and manifest colours followed too.
    expect(opsOf(dom, 'document-theme-color').at(-1)).toEqual([PALETTES.dark.themeColor])
    expect(opsOf(dom, 'manifest-theme-color').at(-1)).toEqual([PALETTES.dark.themeColor])
  })

  it('ignores OS changes once Light or Dark is chosen', () => {
    const dom = stubDom(false)
    const controller = new ThemeController(preferences(), dom)
    controller.setTheme('light')
    const applied = opsOf(dom, 'root-theme').length
    dom.systemDark = true
    for (const listener of dom.systemListeners) listener()
    expect(opsOf(dom, 'root-theme').length).toBe(applied)
    expect(controller.effective).toBe('light')
  })

  it('persists a choice and re-applies the whole palette', () => {
    const adapter = new InMemoryProgressAdapter()
    const dom = stubDom(false)
    const controller = new ThemeController(preferences(adapter), dom)
    controller.setTheme('dark')
    expect(new PreferencesStore(adapter).theme).toBe('dark')
    expect(opsOf(dom, 'root-theme').at(-1)).toEqual(['dark'])
    expect(opsOf(dom, 'manifest-theme-color').at(-1)).toEqual([PALETTES.dark.themeColor])
  })

  it('notifies presentation listeners on every applied change', () => {
    const dom = stubDom(true)
    const controller = new ThemeController(preferences(), dom)
    const seen: string[] = []
    controller.onApplied((applied) => seen.push(applied.palette.name))
    controller.setTheme('light')
    dom.systemDark = true
    controller.setTheme('system')
    // system + OS dark = dark again.
    expect(seen).toEqual(['light', 'dark'])
  })

  it('stops notifying after an unsubscribe', () => {
    const dom = stubDom(false)
    const controller = new ThemeController(preferences(), dom)
    const seen: string[] = []
    const stop = controller.onApplied((applied) => seen.push(applied.palette.name))
    stop()
    controller.setTheme('dark')
    expect(seen).toEqual([])
  })

  it('exposes the palette the scene reads', () => {
    const controller = new ThemeController(preferences(), stubDom(true))
    controller.setTheme('light')
    expect(controller.palette).toBe(PALETTES.light)
  })
})

describe('the reduced-motion preference', () => {
  it('reads the OS preference at construction', () => {
    expect(new ThemeController(preferences(), stubDom(false, true)).reducedMotion).toBe(true)
    expect(new ThemeController(preferences(), stubDom(false, false)).reducedMotion).toBe(false)
  })

  it('follows a live change of the OS preference', () => {
    const dom = stubDom(false, false)
    const controller = new ThemeController(preferences(), dom)
    expect(controller.reducedMotion).toBe(false)
    dom.reducedMotion = true
    for (const listener of dom.motionListeners) listener()
    expect(controller.reducedMotion).toBe(true)
  })
})

describe('the manifest theme colour follows the active theme', () => {
  it('rewrites the manifest colour on every applied change', () => {
    const dom = stubDom(false)
    const controller = new ThemeController(preferences(), dom)
    expect(opsOf(dom, 'manifest-theme-color')).toEqual([[PALETTES.light.themeColor]])
    controller.setTheme('dark')
    expect(opsOf(dom, 'manifest-theme-color').at(-1)).toEqual([PALETTES.dark.themeColor])
    controller.setTheme('system')
    expect(opsOf(dom, 'manifest-theme-color').at(-1)).toEqual([PALETTES.light.themeColor])
  })
})
