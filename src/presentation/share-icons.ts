/**
 * The Share glyph (ADR 0025 "The Share", ticket #81, amended
 * 2026-12-16): the web cannot draw the OS's literal icon, so each
 * operating system gets its own drawing — five platform families
 * sniffed from the user agent, never the browser (every browser on a
 * device opens the same OS dialogue): iOS (the Apple
 * arrow-out-of-square; iPadOS included — it reports `Macintosh` with
 * touch), macOS (the same Apple drawing today, kept as its own family
 * so future divergence is a one-line change), Android (the Material
 * three dots), Windows (the box with the arrow leaving at 45° through
 * a gap toward the top-right corner) and Linux (the emblem-share
 * three-node drawing — outlined nodes; Linux desktops' de-facto share
 * icon is the same three-node family as Android's, so the two nearly
 * coincide by design). The drawing exists twice from one primitive
 * list, so the two renderings cannot disagree: the inline SVG string
 * ({@link shareIconSvg} — the editor part-icons pattern: static markup
 * computed at module load, `aria-hidden`, headless) and the primitives
 * the game scene renders on the canvas ({@link shareGlyphPrimitives}
 * — Phaser Graphics draws what the SVG describes).
 */

/** The operating system a Share glyph is drawn for. */
export type SharePlatformFamily = 'ios' | 'macos' | 'android' | 'windows' | 'linux'

/**
 * The icon box every family's primitives are drawn in: 24 units square,
 * origin top-left — the box the inline SVG's viewBox declares and the
 * scene scales around its centre (see {@link SHARE_GLYPH_SCALE} in
 * layout.ts). Every family's ink is horizontally centred in the box, so
 * centring the box centres the drawing; vertically the families differ
 * by a unit or so, which the scene's cap-height anchor absorbs.
 */
export const SHARE_GLYPH_BOX = 24

/**
 * The operating system of a user agent: iOS for iPhone, iPod and iPad;
 * macOS for a `Macintosh` without touch — an iPadOS device also
 * reports `Macintosh`, but reports touch, so the touch points tell the
 * two apart (a desktop Mac reports none); Android and Windows by their
 * own tokens (an Android agent also says Linux, so Android is tested
 * first); Linux for everything else — Linux desktops, X11, and any
 * unknown agent, the sensible default for a drawing nobody matches.
 * The caller injects what it read from the browser: this module never
 * reaches for a global to find out.
 */
export const sharePlatformFamily = (userAgent: string, touchPoints?: number): SharePlatformFamily => {
  if (/iPhone|iPod|iPad/.test(userAgent)) return 'ios'
  if (/Android/.test(userAgent)) return 'android'
  if (/Windows/.test(userAgent)) return 'windows'
  if (/Macintosh/.test(userAgent)) return touchPoints !== undefined && touchPoints > 1 ? 'ios' : 'macos'
  return 'linux'
}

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
 * The Apple families' glyph (iOS and macOS): the arrow-out-of-square —
 * a box open at the top edge, the arrow leaving straight up through
 * the gap, in the 24-unit box. The rounded corners are 90° arcs; the
 * stroke joins and caps are round, as the OS icon's are.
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

/**
 * The Windows glyph: the Segoe-style share — a box whose top-right
 * corner is the gap, the arrow leaving at 45° up-right through it, in
 * the 24-unit box. Three rounded corners remain (the fourth is the
 * gap); the stem rises exactly 45°, the chevron's arms axis-aligned at
 * the tip — visibly distinct from the Apple glyph's vertical arrow and
 * top-edge gap. Round joins and caps, the same stroke weight feel.
 */
const WINDOWS_GLYPH: readonly ShareGlyphPrimitive[] = [
  {
    kind: 'stroke',
    commands: [
      // The arrow: the stem rising at 45° toward the top-right, the
      // chevron at its tip — one horizontal arm, one vertical.
      { c: 'M', x: 10, y: 13 },
      { c: 'L', x: 17, y: 6 },
      { c: 'M', x: 13, y: 6 },
      { c: 'L', x: 17, y: 6 },
      { c: 'L', x: 17, y: 10 },
      // The box: in on the top edge left of the gap, around three
      // sides, out on the right edge — the gap is the top-right corner
      // the 45° arrow passes through.
      { c: 'M', x: 13, y: 8 },
      { c: 'L', x: 6, y: 8 },
      { c: 'A', cx: 6, cy: 10, r: 2, from: 270, to: 180 },
      { c: 'L', x: 4, y: 19 },
      { c: 'A', cx: 6, cy: 19, r: 2, from: 180, to: 90 },
      { c: 'L', x: 18, y: 21 },
      { c: 'A', cx: 18, cy: 19, r: 2, from: 90, to: 0 },
      { c: 'L', x: 20, y: 10 },
    ],
  },
]

/**
 * The Linux glyph: the emblem-share three nodes — the same three-node
 * family as Android's Material share (Linux desktops' de-facto share
 * icon — GNOME Files, Firefox — is that same family), drawn as
 * outlined nodes instead of filled dots so the variant reads distinct.
 * The nodes sit at the Material positions; each is a full circle drawn
 * as two clockwise semicircle arcs, and the connectors join at the
 * nodes' outline edges.
 */
const LINUX_NODE_RADIUS = 3
const LINUX_NODES = [MATERIAL_NODE_A, MATERIAL_NODE_B, MATERIAL_NODE_C] as const
const outlinedNode = (n: { readonly x: number; readonly y: number }): ShareGlyphPrimitive => ({
  kind: 'stroke',
  commands: [
    { c: 'M', x: n.x + LINUX_NODE_RADIUS, y: n.y },
    { c: 'A', cx: n.x, cy: n.y, r: LINUX_NODE_RADIUS, from: 0, to: 180 },
    { c: 'A', cx: n.x, cy: n.y, r: LINUX_NODE_RADIUS, from: 180, to: 360 },
  ],
})
const linuxJoin = (a: { readonly x: number; readonly y: number }, b: { readonly x: number; readonly y: number }): readonly { readonly x: number; readonly y: number }[] =>
  join(a, b, LINUX_NODE_RADIUS)
const lab = linuxJoin(LINUX_NODES[0]!, LINUX_NODES[1]!)
const lbc = linuxJoin(LINUX_NODES[1]!, LINUX_NODES[2]!)

const LINUX_GLYPH: readonly ShareGlyphPrimitive[] = [
  ...LINUX_NODES.map(outlinedNode),
  { kind: 'stroke', commands: [{ c: 'M', x: lab[0]!.x, y: lab[0]!.y }, { c: 'L', x: lab[1]!.x, y: lab[1]!.y }] },
  { kind: 'stroke', commands: [{ c: 'M', x: lbc[0]!.x, y: lbc[0]!.y }, { c: 'L', x: lbc[1]!.x, y: lbc[1]!.y }] },
]

const GLYPHS: Record<SharePlatformFamily, readonly ShareGlyphPrimitive[]> = {
  ios: APPLE_GLYPH,
  macos: APPLE_GLYPH,
  android: MATERIAL_GLYPH,
  windows: WINDOWS_GLYPH,
  linux: LINUX_GLYPH,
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
  ios: svgFor(GLYPHS.ios),
  macos: svgFor(GLYPHS.macos),
  android: svgFor(GLYPHS.android),
  windows: svgFor(GLYPHS.windows),
  linux: svgFor(GLYPHS.linux),
}

/** The inline SVG drawing for a family, computed once at module load. */
export const shareIconSvg = (family: SharePlatformFamily): string => svgs[family]
