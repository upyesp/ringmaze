import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { APP_TITLE } from '../src/title'

interface ManifestIcon {
  src: string
  sizes: string
  type: string
  purpose: string
}

interface WebManifest {
  name: string
  short_name: string
  description: string
  start_url: string
  scope: string
  display: string
  orientation: string
  icons: ManifestIcon[]
}

const manifest: WebManifest = JSON.parse(
  readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'),
)

describe('web manifest', () => {
  it('is named Ring Maze for the tab, install prompt and launcher', () => {
    expect(manifest.name).toBe(APP_TITLE)
    expect(manifest.short_name).toBe(APP_TITLE)
  })

  it('installs standalone and allows any orientation', () => {
    expect(manifest.display).toBe('standalone')
    expect(manifest.orientation).toBe('any')
  })

  it('uses relative start URL and scope for the Pages sub-path', () => {
    expect(manifest.start_url).toBe('./')
    expect(manifest.scope).toBe('./')
  })

  it('keeps every listed icon on disk', () => {
    expect(manifest.icons.length).toBeGreaterThan(0)
    for (const icon of manifest.icons) {
      const onDisk = existsSync(new URL(`../public/${icon.src}`, import.meta.url))
      expect(onDisk, icon.src).toBe(true)
    }
  })
})
