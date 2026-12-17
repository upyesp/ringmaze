import type { ThemeDom } from './theme'
import { onReducedMotionChange, prefersReducedMotion } from './motion'

/**
 * The browser's theme surface: the real {@link ThemeDom}. The palette is
 * written as CSS variables and a data-theme attribute on the document
 * root; the tab colour is the theme-color meta; the installed app's
 * manifest colour is rewritten through the manifest link (a fresh blob
 * URL per application, so the installed chrome follows the theme too).
 * Reduced motion reads through the motion module's named seam (left by
 * #15), so the media query lives in one place.
 * Like the storage adapter, nothing here throws: a missing element or a
 * failed manifest rewrite is not worth crashing a game over.
 */
export function createBrowserThemeDom(): ThemeDom {
  const systemQuery = window.matchMedia('(prefers-color-scheme: dark)')

  // The manifest is fetched once; each application just re-points the
  // link at a fresh blob with the new theme colour.
  let cachedManifest: Record<string, unknown> | null = null
  let manifestUrl: string | null = null

  const writeManifestColour = (color: string): void => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
    if (link === null) {
      return
    }
    const apply = (manifest: Record<string, unknown>): void => {
      manifest.theme_color = color
      if (manifestUrl !== null) {
        URL.revokeObjectURL(manifestUrl)
      }
      manifestUrl = URL.createObjectURL(
        new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }),
      )
      link.href = manifestUrl
    }
    if (cachedManifest !== null) {
      apply(cachedManifest)
      return
    }
    fetch(link.href)
      .then((response) => response.json())
      .then((manifest: Record<string, unknown>) => {
        cachedManifest = manifest
        apply(manifest)
      })
      .catch(() => {
        // The installed chrome keeps its original colour; nothing breaks.
      })
  }

  return {
    setRootTheme(theme: string): void {
      document.documentElement.dataset.theme = theme
    },
    setCssVariables(variables: Record<string, string>): void {
      for (const [name, value] of Object.entries(variables)) {
        document.documentElement.style.setProperty(name, value)
      }
    },
    setDocumentThemeColor(color: string): void {
      document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', color)
    },
    setManifestThemeColor(color: string): void {
      writeManifestColour(color)
    },
    systemPrefersDark(): boolean {
      return systemQuery.matches
    },
    prefersReducedMotion(): boolean {
      return prefersReducedMotion()
    },
    onSystemThemeChange(listener: () => void): () => void {
      systemQuery.addEventListener('change', listener)
      return () => {
        systemQuery.removeEventListener('change', listener)
      }
    },
    onReducedMotionChange(listener: () => void): () => void {
      return onReducedMotionChange(() => listener())
    },
  }
}
