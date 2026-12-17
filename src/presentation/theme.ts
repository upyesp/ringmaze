import { cssVariables, themePalette, type EffectiveTheme, type ThemePalette } from './palette'
import type { PreferencesStore } from '../session/preferences'

/**
 * The DOM surface the theme controller touches (spec: "CSS variables
 * drive the DOM" and "the document theme colour and the manifest theme
 * colour follow the active theme"). Injected, exactly like the storage
 * adapter: the browser passes {@link createBrowserThemeDom}'s real
 * implementation, tests pass a recording stub, and every decision stays
 * in the headless controller.
 */
export interface ThemeDom {
  /** The root element's data-theme attribute ('light' | 'dark'). */
  setRootTheme(theme: EffectiveTheme): void
  /** Write the palette's named CSS variables onto the root. */
  setCssVariables(variables: Record<string, string>): void
  /** The browser tab's theme colour (the meta element). */
  setDocumentThemeColor(color: string): void
  /** The installed app's manifest theme_colour. */
  setManifestThemeColor(color: string): void
  /** Whether the OS currently prefers a dark scheme. */
  systemPrefersDark(): boolean
  /** Whether the OS currently asks for reduced motion. */
  prefersReducedMotion(): boolean
  /** The OS theme changed live; the listener re-resolves. Unsubscribe returned. */
  onSystemThemeChange(listener: () => void): () => void
  /** The OS reduced-motion preference changed live. Unsubscribe returned. */
  onReducedMotionChange(listener: () => void): () => void
}

/** What a palette application carries: the palette plus the motion flag. */
export interface AppliedTheme {
  readonly palette: ThemePalette
  readonly reducedMotion: boolean
}

/**
 * The theme's single decision point: resolves the stored choice against
 * the OS, applies the whole palette to the injected DOM surface, and
 * re-applies — without being asked — whenever the OS changes while the
 * choice is System (spec: "System follows the OS choice and its live
 * changes"). Presentation subscribes via {@link onApplied}; the scene
 * re-derives its colours from the notification and the DOM already has
 * the new variables, so a theme switch restyles everything without a
 * reload.
 */
export class ThemeController {
  readonly #preferences: PreferencesStore
  readonly #dom: ThemeDom
  readonly #listeners = new Set<(applied: AppliedTheme) => void>()
  readonly #stopSystem: () => void
  readonly #stopMotion: () => void
  #reducedMotion: boolean

  constructor(preferences: PreferencesStore, dom: ThemeDom) {
    this.#preferences = preferences
    this.#dom = dom
    // The OS theme matters while the choice is System: listen always,
    // re-apply only then (a chosen theme outranks the OS).
    this.#stopSystem = dom.onSystemThemeChange(() => {
      if (this.#preferences.theme === 'system') {
        this.#apply()
      }
    })
    this.#reducedMotion = dom.prefersReducedMotion()
    this.#stopMotion = dom.onReducedMotionChange(() => {
      this.#reducedMotion = dom.prefersReducedMotion()
      this.#apply()
    })
    this.#apply()
  }

  /** The stored choice ('system' until the player picks one). */
  get choice(): PreferencesStore['theme'] {
    return this.#preferences.theme
  }

  /** The theme System resolves to right now. */
  get effective(): EffectiveTheme {
    return themePalette(this.#preferences.theme, this.#dom.systemPrefersDark()).name
  }

  /** The palette the DOM and the scene currently draw with. */
  get palette(): ThemePalette {
    return themePalette(this.#preferences.theme, this.#dom.systemPrefersDark())
  }

  /** Whether the OS asks for reduced motion right now. */
  get reducedMotion(): boolean {
    return this.#reducedMotion
  }

  /** Choose a theme, persist the choice, apply it now. */
  setTheme(choice: PreferencesStore['theme']): void {
    this.#preferences.setTheme(choice)
    this.#apply()
  }

  /** Subscribe to applied themes (palette + motion flag); unsubscribe returned. */
  onApplied(listener: (applied: AppliedTheme) => void): () => void {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  /** Tear down the media listeners (the composition root's shutdown). */
  dispose(): void {
    this.#stopSystem()
    this.#stopMotion()
    this.#listeners.clear()
  }

  /** Resolve, paint the DOM, and tell the presentation. */
  #apply(): void {
    const palette = this.palette
    this.#dom.setRootTheme(palette.name)
    this.#dom.setCssVariables(cssVariables(palette))
    // The tab's and the installed app's chrome follow the theme
    // (spec: "the browser's theme colour to follow the active theme").
    this.#dom.setDocumentThemeColor(palette.themeColor)
    this.#dom.setManifestThemeColor(palette.themeColor)
    const applied: AppliedTheme = { palette, reducedMotion: this.#reducedMotion }
    for (const listener of this.#listeners) {
      listener(applied)
    }
  }
}
