import { describe, expect, it } from 'vitest'
import { shareGlyphPrimitives, shareIconSvg, sharePlatformFamily, type ShareGlyphPrimitive } from '../src/presentation/share-icons'

/**
 * The Share glyph (ADR 0025 "The Share", ticket #81): the web cannot
 * draw the OS's literal icon, so each platform family gets its own
 * drawing — the iOS arrow-out-of-square on Apple (iPhone, iPad, macOS —
 * sniffed from the user agent, the platform family, not the browser),
 * the Material three dots elsewhere. The drawing exists twice from one
 * primitive list, so they cannot disagree: the inline SVG string (the
 * editor part-icons pattern — static markup, aria-hidden, headless) and
 * the primitives the game scene renders on the canvas.
 */

describe('sharePlatformFamily', () => {
  it('reads Apple on iPhone and iPod user agents', () => {
    expect(sharePlatformFamily('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1')).toBe('apple')
    expect(sharePlatformFamily('Mozilla/5.0 (iPod touch; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15')).toBe('apple')
  })

  it('reads Apple on iPad and Macintosh user agents — iPadOS reports Macintosh', () => {
    expect(sharePlatformFamily('Mozilla/5.0 (iPad; CPU OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1')).toBe('apple')
    expect(sharePlatformFamily('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15')).toBe('apple')
    expect(sharePlatformFamily('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36')).toBe('apple')
  })

  it('reads the other family on Android, Windows and unknown agents', () => {
    expect(sharePlatformFamily('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36')).toBe('other')
    expect(sharePlatformFamily('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36')).toBe('other')
    expect(sharePlatformFamily('')).toBe('other')
  })
})

describe('the inline SVG drawings', () => {
  it('the Apple family draws the arrow out of the open box — strokes, no dots', () => {
    const svg = shareIconSvg('apple')
    expect(svg.startsWith('<svg '), 'an svg element').toBe(true)
    expect(svg.endsWith('</svg>')).toBe(true)
    expect(svg).toContain('aria-hidden="true"')
    expect(svg).toContain('viewBox="0 0 24 24"')
    expect(svg).toContain('<path')
    expect(svg).not.toContain('<circle')
    // The box is open at the top: the arrow leaves through the gap.
    expect(svg).toContain('fill="none"')
  })

  it('the other family draws the Material three dots, connected', () => {
    const svg = shareIconSvg('other')
    expect(svg.startsWith('<svg '), 'an svg element').toBe(true)
    expect(svg).toContain('aria-hidden="true"')
    expect(svg).toContain('viewBox="0 0 24 24"')
    const dots = svg.match(/<circle/g) ?? []
    expect(dots).toHaveLength(3)
  })

  it('the two families draw different glyphs', () => {
    expect(shareIconSvg('apple')).not.toBe(shareIconSvg('other'))
  })
})

describe('the primitives the scene renders', () => {
  const dots = (primitives: readonly ShareGlyphPrimitive[]): number =>
    primitives.filter((p) => p.kind === 'dot').length
  const strokes = (primitives: readonly ShareGlyphPrimitive[]): number =>
    primitives.filter((p) => p.kind === 'stroke').length

  it('the Apple glyph is strokes only: box and arrow, no fills', () => {
    const primitives = shareGlyphPrimitives('apple')
    expect(dots(primitives)).toBe(0)
    expect(strokes(primitives)).toBeGreaterThan(0)
  })

  it('the other glyph is three dots and their connecting strokes', () => {
    const primitives = shareGlyphPrimitives('other')
    expect(dots(primitives)).toBe(3)
    expect(strokes(primitives)).toBe(2)
  })

  it('every primitive stays inside the 24-unit box, so the svg and the canvas agree', () => {
    for (const family of ['apple', 'other'] as const) {
      for (const p of shareGlyphPrimitives(family)) {
        if (p.kind === 'dot') {
          expect(p.cx - p.r, family).toBeGreaterThanOrEqual(0)
          expect(p.cx + p.r, family).toBeLessThanOrEqual(24)
          expect(p.cy - p.r, family).toBeGreaterThanOrEqual(0)
          expect(p.cy + p.r, family).toBeLessThanOrEqual(24)
        } else {
          for (const c of p.commands) {
            // An arc's reach is its centre ± radius; a line's is its own
            // points. Either way the drawing stays inside the box.
            const xs = c.c === 'A' ? [c.cx - c.r, c.cx + c.r] : [c.x, c.x]
            const ys = c.c === 'A' ? [c.cy - c.r, c.cy + c.r] : [c.y, c.y]
            for (const x of xs) {
              expect(x, family).toBeGreaterThanOrEqual(0)
              expect(x, family).toBeLessThanOrEqual(24)
            }
            for (const y of ys) {
              expect(y, family).toBeGreaterThanOrEqual(0)
              expect(y, family).toBeLessThanOrEqual(24)
            }
          }
        }
      }
    }
  })
})
