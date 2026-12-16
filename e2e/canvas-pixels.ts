import type { Page } from '@playwright/test'
import { STAGE_WIDTH } from '../src/session/stage'

/**
 * Pixel probes over the built app's canvas (see share-button.spec.ts
 * for the founding rationale): canvas-drawn HUD reads identically in
 * the debug hook whether or not its pixels land, so assertions about
 * what the player sees must read the composited output. The screenshot
 * is decoded inside the page — renderer-agnostic, no baselines.
 */

/** The CSS colour `name` resolves to on the document root, as a triple. */
const themeTriple = async (page: Page, name: string): Promise<{ r: number; g: number; b: number }> => {
  const value = await page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name)
  const m = value.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i)
  if (m === null) throw new Error(`--${name.replace(/^--/, '')} is not #rrggbb: ${value}`)
  return { r: Number.parseInt(m[1]!, 16), g: Number.parseInt(m[2]!, 16), b: Number.parseInt(m[3]!, 16) }
}

/** The screenshot clip for a stage-space rect, over the game canvas. */
export const clipForStage = async (
  page: Page,
  rect: { x: number; y: number; width: number; height: number },
): Promise<{ x: number; y: number; width: number; height: number }> => {
  const canvas = page.locator('#game canvas')
  const box = (await canvas.boundingBox()) as { x: number; y: number; width: number }
  const scale = box.width / STAGE_WIDTH
  return { x: box.x + rect.x * scale, y: box.y + rect.y * scale, width: rect.width * scale, height: rect.height * scale }
}

/** The clip's composited pixels, decoded inside the page. */
const pixelsOf = async (
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
): Promise<{ width: number; height: number; data: number[] }> => {
  const shot = await page.screenshot({ clip })
  return page.evaluate(async (src) => {
    const img = new Image()
    img.src = src
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = reject
    })
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')
    if (ctx === null) throw new Error('no 2d context')
    ctx.drawImage(img, 0, 0)
    const id = ctx.getImageData(0, 0, canvas.width, canvas.height)
    return { width: id.width, height: id.height, data: Array.from(id.data) }
  }, `data:image/png;base64,${shot.toString('base64')}`)
}

/** How many pixels of the stage-space rect differ from the theme colour
 * `name` (with a small per-channel tolerance for antialiasing): a flat
 * fill reads zero, any ink on it shows up at once. */
export const countNotTheme = async (
  page: Page,
  name: string,
  rect: { x: number; y: number; width: number; height: number },
): Promise<number> => {
  const { r, g, b } = await themeTriple(page, name)
  const clip = await clipForStage(page, rect)
  const img = await pixelsOf(page, clip)
  let count = 0
  for (let i = 0; i < img.data.length; i += 4) {
    const dr = img.data[i]! - r
    const dg = img.data[i + 1]! - g
    const db = img.data[i + 2]! - b
    if (dr * dr + dg * dg + db * db > 12 * 12 * 3) count += 1
  }
  return count
}
