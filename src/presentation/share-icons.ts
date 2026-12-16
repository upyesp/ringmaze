/**
 * The Share glyph (ADR 0025 "The Share", ticket #81): the web cannot
 * draw the OS's literal icon, so each platform family gets its own
 * drawing — the iOS arrow-out-of-square on Apple (iPhone, iPad, macOS:
 * the platform family, sniffed from the user agent, not the browser —
 * every browser on an Apple device opens the same Apple sheet), the
 * Material three dots elsewhere. The drawing exists twice from one
 * primitive list, so the two renderings cannot disagree: the inline
 * SVG string ({@link shareIconSvg} — the editor part-icons pattern:
 * static markup computed at module load, `aria-hidden`, headless) and
 * the primitives the game scene renders on the canvas
 * ({@link shareGlyphPrimitives} — Phaser Graphics draws what the SVG
 * describes).
 */

/** The platform family a Share glyph is drawn for. */
export type SharePlatformFamily = 'apple' | 'other'

/**
 * The platform family of a user agent: Apple's — iPhone, iPod, iPad,
 * and macOS (which iPadOS reports as `Macintosh` — the family is the
 * same either way) — versus everywhere else.
 */
export const sharePlatformFamily = (userAgent: string): SharePlatformFamily =>
  /iPhone|iPad|iPod|Macintosh/.test(userAgent) ? 'apple' : 'other'

/**
 * One path command of a glyph's stroke: a move, a line, or a circular
 * arc in centre form — from/to in clockwise screen degrees (0° = +x,
 * y down; `to < from` draws counter-clockwise, the rounded corners'
 * direction). Centre form serves both renderings: Phaser's `arc` takes
 * it directly, and the SVG builder converts it to endpoint form.
 */
export type ShareGlyphCommand =
  | { readonly c: 'M'; readonly x: number; readonly y: number }
  | { readonly c: 'L'; readonly x: number; readonly y: number }
  | { readonly c: 'A'; readonly cx: number; readonly cy: number; readonly r: number; readonly from: number; readonly to: number }

/** One primitive: a filled dot, or a stroked path of commands. */
export type ShareGlyphPrimitive =
  | { readonly kind: 'dot'; readonly cx: number; readonly cy: number; readonly r: number }
  | { readonly kind: 'stroke'; readonly commands: readonly ShareGlyphCommand[] }

/** Two decimals, like every other vector surface's output. */
const f = (n: number): string => n.toFixed(2)

/** The point at polar (r, deg°) around a centre — screen angles, y down. */
const polar = (cx: number, cy: number, r: number, deg: number): { x: number; y: number } => {
  const rad = (deg * Math.PI) / 180
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) }
}

/**
 * The Apple family's glyph: the iOS arrow-out-of-square — a box open at
 * the top edge, the arrow leaving through the gap, in the 24-unit box.
 * The rounded corners are 90° arcs; the stroke joins and caps are
 * round, as the OS icon's are.
 */
const APPLE_GLYPH: readonly ShareGlyphPrimitive[] = [
  {
    kind: 'stroke',
    commands: [
      // The box: in at the top edge's left, around three sides, out at
      // the top edge's right — the gap the arrow passes through.
      { c: 'M', x: 9, y: 9 },
      { c: 'L', x: 6, y: 9 },
      { c: 'A', cx: 6, cy: 11, r: 2, from: 270, to: 180 },
      { c: 'L', x: 4, y: 19 },
      { c: 'A', cx: 6, cy: 19, r: 2, from: 180, to: 90 },
      { c: 'L', x: 18, y: 21 },
      { c: 'A', cx: 18, cy: 19, r: 2, from: 90, to: 0 },
      { c: 'L', x: 20, y: 11 },
      { c: 'A', cx: 18, cy: 11, r: 2, from: 0, to: -90 },
      { c: 'L', x: 18, y: 9 },
      { c: 'L', x: 15, y: 9 },
      // The arrow: the stem rising from inside the box, the chevron at
      // its tip.
      { c: 'M', x: 12, y: 13.5 },
      { c: 'L', x: 12, y: 4 },
      { c: 'M', x: 8.6, y: 7.4 },
      { c: 'L', x: 12, y: 4 },
      { c: 'L', x: 15.4, y: 7.4 },
    ],
  },
]

/** The Material share glyph: three dots, joined by two strokes. */
const dots = (points: readonly { readonly x: number; readonly y: number }[]): readonly ShareGlyphPrimitive[] =>
  points.map((p) => ({ kind: 'dot', cx: p.x, cy: p.y, r: 2.2 }))

/** The points just outside two dots, along the line joining them. */
const join = (a: { readonly x: number; readonly y: number }, b: { readonly x: number; readonly y: number }, r: number): readonly { readonly x: number; readonly y: number }[] => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  const ux = dx / length
  const uy = dy / length
  return [
    { x: a.x + ux * r, y: a.y + uy * r },
    { x: b.x - ux * r, y: b.y - uy * r },
  ]
}

const MATERIAL_NODE_A = { x: 18, y: 5 }
const MATERIAL_NODE_B = { x: 6, y: 12 }
const MATERIAL_NODE_C = { x: 18, y: 19 }
const MATERIAL_DOT_RADIUS = 2.2
const ab = join(MATERIAL_NODE_A, MATERIAL_NODE_B, MATERIAL_DOT_RADIUS)
const bc = join(MATERIAL_NODE_B, MATERIAL_NODE_C, MATERIAL_DOT_RADIUS)

const MATERIAL_GLYPH: readonly ShareGlyphPrimitive[] = [
  ...dots([MATERIAL_NODE_A, MATERIAL_NODE_B, MATERIAL_NODE_C]),
  { kind: 'stroke', commands: [{ c: 'M', x: ab[0]!.x, y: ab[0]!.y }, { c: 'L', x: ab[1]!.x, y: ab[1]!.y }] },
  { kind: 'stroke', commands: [{ c: 'M', x: bc[0]!.x, y: bc[0]!.y }, { c: 'L', x: bc[1]!.x, y: bc[1]!.y }] },
]

const GLYPHS: Record<SharePlatformFamily, readonly ShareGlyphPrimitive[]> = {
  apple: APPLE_GLYPH,
  other: MATERIAL_GLYPH,
}

/** The primitives the game scene renders on the canvas for a family. */
export const shareGlyphPrimitives = (family: SharePlatformFamily): readonly ShareGlyphPrimitive[] => GLYPHS[family]

/**
 * The inline SVG string for a family (the editor part-icons pattern):
 * dots become `<circle>` fills, strokes one `<path>` of round-capped
 * commands — the reference drawing any DOM surface can drop in, and
 * the same geometry the scene renders.
 */
const svgFor = (primitives: readonly ShareGlyphPrimitive[]): string => {
  const body = primitives
    .map((p) => {
      if (p.kind === 'dot') {
        return `<circle class="share-glyph-dot" cx="${f(p.cx)}" cy="${f(p.cy)}" r="${f(p.r)}"/>`
      }
      const d = p.commands
        .map((c) => {
          if (c.c === 'M') return `M ${f(c.x)} ${f(c.y)}`
          if (c.c === 'L') return `L ${f(c.x)} ${f(c.y)}`
          const end = polar(c.cx, c.cy, c.r, c.to)
          const sweep = c.to > c.from ? 1 : 0
          const large = c.to - c.from > 180 ? 1 : 0
          return `A ${f(c.r)} ${f(c.r)} 0 ${large} ${sweep} ${f(end.x)} ${f(end.y)}`
        })
        .join(' ')
      return `<path class="share-glyph" d="${d}" fill="none"/>`
    })
    .join('')
  return `<svg class="share-glyph-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">${body}</svg>`
}

const svgs: Record<SharePlatformFamily, string> = {
  apple: svgFor(GLYPHS.apple),
  other: svgFor(GLYPHS.other),
}

/** The inline SVG drawing for a family, computed once at module load. */
export const shareIconSvg = (family: SharePlatformFamily): string => svgs[family]
