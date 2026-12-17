import { describe, expect, it } from 'vitest'
import { shareGlyphPrimitives, shareIconSvg, sharePlatformFamily, type ShareGlyphCommand, type ShareGlyphPrimitive } from '../src/presentation/share-icons'

/**
 * The Share glyph (ADR 0025 "The Share", ticket #81, amended 2026-12-16):
 * the web cannot draw the OS's literal icon, so each operating system
 * gets its own drawing — five platform families sniffed from the user
 * agent (the platform, never the browser): iOS (the arrow-out-of-square,
 * unchanged; iPadOS included — it reports `Macintosh` with touch),
 * macOS (the same Apple square-and-arrow drawing today, kept as its own
 * family so future divergence is a one-line change), Android (the
 * Material three dots, unchanged), Windows (the box with the arrow
 * leaving at 45° through a gap toward the top-right corner) and Linux
 * (the emblem-share three-node drawing — outlined nodes; Linux desktops'
 * de-facto share icon is the same three-node family as Android's). The
 * drawing exists twice from one primitive list, so they cannot disagree:
 * the inline SVG string (the editor part-icons pattern — static markup,
 * aria-hidden, headless) and the primitives the game scene renders on
 * the canvas.
 */

const FAMILIES = ['ios', 'macos', 'android', 'windows', 'linux'] as const

describe('sharePlatformFamily', () => {
  it('reads ios on iPhone, iPod and iPad user agents', () => {
    expect(sharePlatformFamily('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1')).toBe('ios')
    expect(sharePlatformFamily('Mozilla/5.0 (iPod touch; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15')).toBe('ios')
    expect(sharePlatformFamily('Mozilla/5.0 (iPad; CPU OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1')).toBe('ios')
  })

  it('reads ios on a touch-reporting Macintosh — iPadOS reports Macintosh', () => {
    expect(sharePlatformFamily('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15', 5)).toBe('ios')
    expect(sharePlatformFamily('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36', 5)).toBe('ios')
  })

  it('reads macos on a Macintosh without touch', () => {
    expect(sharePlatformFamily('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15')).toBe('macos')
    expect(sharePlatformFamily('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36', 0)).toBe('macos')
    expect(sharePlatformFamily('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36', 1)).toBe('macos')
  })

  it('reads android on Android user agents — which also say Linux', () => {
    expect(sharePlatformFamily('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36')).toBe('android')
  })

  it('reads windows on Windows user agents', () => {
    expect(sharePlatformFamily('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36')).toBe('windows')
  })

  it('reads linux on X11, unknown and empty agents — the sensible default', () => {
    expect(sharePlatformFamily('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36')).toBe('linux')
    expect(sharePlatformFamily('a very unusual agent string')).toBe('linux')
    expect(sharePlatformFamily('')).toBe('linux')
  })
})

const dots = (primitives: readonly ShareGlyphPrimitive[]): number =>
  primitives.filter((p) => p.kind === 'dot').length
const strokes = (primitives: readonly ShareGlyphPrimitive[]): number =>
  primitives.filter((p) => p.kind === 'stroke').length

describe('the inline SVG drawings', () => {
  it('ios draws the Apple arrow out of the open box — strokes, no dots', () => {
    const svg = shareIconSvg('ios')
    expect(svg.startsWith('<svg '), 'an svg element').toBe(true)
    expect(svg.endsWith('</svg>')).toBe(true)
    expect(svg).toContain('aria-hidden="true"')
    expect(svg).toContain('viewBox="0 0 24 24"')
    expect(svg).toContain('<path')
    expect(svg).not.toContain('<circle')
    expect(svg).toContain('fill="none"')
  })

  it('macos shares the identical Apple drawing — a separate family so future divergence is a one-line change', () => {
    expect(shareIconSvg('macos')).toBe(shareIconSvg('ios'))
    expect(shareGlyphPrimitives('macos')).toEqual(shareGlyphPrimitives('ios'))
  })

  it('android draws the Material three dots, connected', () => {
    const svg = shareIconSvg('android')
    expect(svg.startsWith('<svg '), 'an svg element').toBe(true)
    expect(svg).toContain('aria-hidden="true"')
    expect(svg).toContain('viewBox="0 0 24 24"')
    const circles = svg.match(/<circle/g) ?? []
    expect(circles).toHaveLength(3)
  })

  it('windows draws the box with the arrow leaving at 45° through the top-right corner — no dots', () => {
    const svg = shareIconSvg('windows')
    expect(svg.startsWith('<svg '), 'an svg element').toBe(true)
    expect(svg).toContain('viewBox="0 0 24 24"')
    expect(svg).toContain('<path')
    expect(svg).not.toContain('<circle')
  })

  it('linux draws the emblem-share three outlined nodes, connected — no filled dots', () => {
    const svg = shareIconSvg('linux')
    expect(svg.startsWith('<svg '), 'an svg element').toBe(true)
    expect(svg).toContain('viewBox="0 0 24 24"')
    expect(svg).toContain('<path')
    expect(svg).not.toContain('<circle')
  })

  it('the families draw distinct glyphs — except the deliberate ios/macos sharing', () => {
    for (const a of FAMILIES) {
      for (const b of FAMILIES) {
        if (a === b) continue
        if (new Set([a, b]).has('ios') && new Set([a, b]).has('macos')) continue
        expect(shareIconSvg(a), `${a} vs ${b}`).not.toBe(shareIconSvg(b))
      }
    }
  })
})

describe('the primitives the scene renders', () => {
  const corners = (commands: readonly ShareGlyphCommand[]): number =>
    commands.filter((c) => c.c === 'A' && c.to < c.from).length

  it('ios is the Apple glyph: one stroke, box and arrow, no fills', () => {
    const primitives = shareGlyphPrimitives('ios')
    expect(dots(primitives)).toBe(0)
    expect(strokes(primitives)).toBe(1)
  })

  it('android is three dots and their connecting strokes', () => {
    const primitives = shareGlyphPrimitives('android')
    expect(dots(primitives)).toBe(3)
    expect(strokes(primitives)).toBe(2)
  })

  it('windows keeps three rounded corners — the top-right corner is the gap the arrow leaves through', () => {
    const primitives = shareGlyphPrimitives('windows')
    expect(dots(primitives)).toBe(0)
    expect(strokes(primitives)).toBe(1)
    const box = primitives[0]
    if (box === undefined || box.kind !== 'stroke') {
      throw new Error('windows draws a stroke')
    }
    // The Apple box keeps all four rounded corners and opens its top
    // edge; the Windows box gives the top-right corner over to the gap.
    expect(corners(box.commands)).toBe(3)
    // The arrow stem rises at 45° toward that corner: some M→L pair
    // moves right exactly as much as it moves up.
    const stem = box.commands.some((c, i) => {
      const next = box.commands[i + 1]
      if (c.c !== 'M' || next === undefined || next.c !== 'L') return false
      const dx = next.x - c.x
      const dy = next.y - c.y
      return dx > 0 && dx === -dy
    })
    expect(stem, 'a 45° up-right stem').toBe(true)
  })

  it('linux is three outlined nodes (full circles) and two connectors — no fills', () => {
    const primitives = shareGlyphPrimitives('linux')
    expect(dots(primitives)).toBe(0)
    expect(strokes(primitives)).toBe(5)
    const nodeStrokes = primitives.filter(
      (p) => p.kind === 'stroke' && p.commands.some((c) => c.c === 'A'),
    )
    expect(nodeStrokes).toHaveLength(3)
    for (const node of nodeStrokes) {
      if (node.kind !== 'stroke') continue
      // An outlined node is a full circle drawn as two clockwise
      // semicircle arcs — 360° in total.
      const arcs = node.commands.filter((c) => c.c === 'A')
      expect(arcs).toHaveLength(2)
      const sweep = arcs.reduce((total, c) => (c.c === 'A' ? total + (c.to - c.from) : total), 0)
      expect(sweep).toBe(360)
    }
  })

  it('every primitive stays inside the 24-unit box, so the svg and the canvas agree', () => {
    for (const family of FAMILIES) {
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

  it('each svg is its primitives: the same circle and path counts, so the two renderings cannot disagree', () => {
    for (const family of FAMILIES) {
      const primitives = shareGlyphPrimitives(family)
      const svg = shareIconSvg(family)
      const circles = svg.match(/<circle/g) ?? []
      const paths = svg.match(/<path/g) ?? []
      expect(circles, `${family} circle count`).toHaveLength(dots(primitives))
      expect(paths, `${family} path count`).toHaveLength(strokes(primitives))
    }
  })
})
