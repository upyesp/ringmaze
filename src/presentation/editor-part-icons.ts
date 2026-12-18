import type { AddablePartKind } from '../session/editor'
import { blockerCheckerboard } from './maze-markings'
import type { PocketModel } from '../content/maze'

/**
 * Miniature drawings of the four addable parts, one per editor control
 * button: the same shapes the maze preview draws — the rim's gap (the
 * Entry Gate), the Blocker's checker between its lips, the Trap's annular
 * sector, the Ramp rising over its Chasm — wearing the same named
 * classes and theme colours, so what a button offers is what the part
 * looks like on the board. The markup is static: each icon is computed
 * once, at module load.
 */

interface Polar {
  readonly x: number
  readonly y: number
}

/** Fixed two decimals, like every other vector surface's output. */
const f = (n: number): string => n.toFixed(2)

const rad = (deg: number): number => (deg * Math.PI) / 180

const polar = (cx: number, cy: number, r: number, deg: number): Polar => ({
  x: cx + r * Math.cos(rad(deg)),
  y: cy + r * Math.sin(rad(deg)),
})

const pt = (p: Polar): string => `${f(p.x)} ${f(p.y)}`

/** An arc along a circle, start→end in increasing (screen-clockwise) degrees. */
const arcPath = (cx: number, cy: number, r: number, start: number, end: number): string => {
  const a = polar(cx, cy, r, start)
  const b = polar(cx, cy, r, end)
  return `M ${pt(a)} A ${f(r)} ${f(r)} 0 0 1 ${pt(b)}`
}

/** A radial line, root→tip (a Pocket lip). */
const lipLine = (cx: number, cy: number, r0: number, r1: number, deg: number): string =>
  `M ${pt(polar(cx, cy, r0, deg))} L ${pt(polar(cx, cy, r1, deg))}`

/** An annular-sector cell between two radii and two angles — the
 * Trap's shape, and one Blocker checker cell. */
const sectorCell = (cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): string => {
  const outerStart = polar(cx, cy, r1, a0)
  const outerEnd = polar(cx, cy, r1, a1)
  const innerEnd = polar(cx, cy, r0, a1)
  const innerStart = polar(cx, cy, r0, a0)
  const large = a1 - a0 > 180 ? 1 : 0
  return (
    `M ${pt(outerStart)}` +
    ` A ${f(r1)} ${f(r1)} 0 ${large} 1 ${pt(outerEnd)}` +
    ` L ${pt(innerEnd)}` +
    ` A ${f(r0)} ${f(r0)} 0 ${large} 0 ${pt(innerStart)}` +
    ' Z'
  )
}

const svg = (inner: string): string =>
  `<svg class="maze-preview editor-action-icon" viewBox="0 0 64 48" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`

/** The Blocker button's miniature of the rim Pocket: near-parallel
 * lips — a fifth of a radian either side of 12 o'clock (the Pocket's
 * true taper is 0.09; the old 40° V read as a different, angular
 * part) — about a centre below the viewBox so the wedge points up
 * into it. The wedge fills the same footprint as the row's other
 * icons (the Trap's 34-unit height, the same 12-o'clock pose), so
 * the four buttons carry equal weight. */
const BLOCKER_ICON_CENTRE = { x: 32, y: 60 }
const BLOCKER_ICON_LIP_RAD = 14
const BLOCKER_ICON_LIP_RAD_OUTER = 46
const BLOCKER_HALF_ANGLE_RAD = 0.2
const blockerHalfAngleDeg = (BLOCKER_HALF_ANGLE_RAD * 180) / Math.PI
const blockerPocket: PocketModel = {
  angle: -Math.PI / 2,
  halfAngle: BLOCKER_HALF_ANGLE_RAD,
  innerRadius: BLOCKER_ICON_LIP_RAD,
  outerRadius: BLOCKER_ICON_LIP_RAD_OUTER,
}
/** The checker between the lips: the board's own clipped square grid
 * (maze-markings' blockerCheckerboard) at the icon's finer cell, so
 * the button's fill is the board's fill, miniature for miniature —
 * not a few scattered diamonds. */
const BLOCKER_ICON_CELL = 4
const blockerCheckPath = blockerCheckerboard(BLOCKER_ICON_CENTRE, blockerPocket, BLOCKER_ICON_CELL)
  .map((cell) => `M ${cell.map(pt).join(' L ')} Z`)
  .join(' ')

/** The Ramp's rising surface: eight steps from the floor up to the cliff. */
const rampPoints = Array.from({ length: 9 }, (_, k) => {
  const p = polar(32, 90, 56 - (10 * k) / 8, 240 + (22 * k) / 8)
  return `${f(p.x)},${f(p.y)}`
}).join(' ')

const icons: Record<AddablePartKind, string> = {
  // The Entry Gate: the rim's gap, and nothing else — the gap IS the
  // gate (a passage through the wall). No lips (they belong to the
  // Blocker's pocket) and no Spout: the stem-and-dot above the gap read
  // as clutter, not as the gate.
  gate: svg(
    [
      `<path class="wall wall-outer" d="${arcPath(32, 80, 56, 240, 257)}"/>`,
      `<path class="wall wall-outer" d="${arcPath(32, 80, 56, 283, 300)}"/>`,
    ].join(''),
  ),
  // The Blocker: two near-parallel lips (the rim Pocket's true taper),
  // and the board's own checkerboard filling the wedge between them.
  blocker: svg(
    [
      `<path class="pocket-lip" d="${lipLine(BLOCKER_ICON_CENTRE.x, BLOCKER_ICON_CENTRE.y, BLOCKER_ICON_LIP_RAD, BLOCKER_ICON_LIP_RAD_OUTER, 270 - blockerHalfAngleDeg)}"/>`,
      `<path class="pocket-lip" d="${lipLine(BLOCKER_ICON_CENTRE.x, BLOCKER_ICON_CENTRE.y, BLOCKER_ICON_LIP_RAD, BLOCKER_ICON_LIP_RAD_OUTER, 270 + blockerHalfAngleDeg)}"/>`,
      `<path class="blocker-check" d="${blockerCheckPath}"/>`,
    ].join(''),
  ),
  // The Trap: the filled annular sector, half-alpha like the scene's.
  trap: svg(`<path class="trap" d="${sectorCell(32, 74, 30, 60, 240, 300)}"/>`),
  // The Jump: fixed floor either side of the dashed Chasm, the Ramp
  // rising inward to the cliff — drawn a half-turn from the board's
  // own orientation, which reads better at button size.
  jump: svg(
    [
      '<g transform="rotate(180 32 24)">',
      `<path class="fixed-floor floor-outer" d="${arcPath(32, 90, 56, 240, 262)}"/>`,
      `<path class="fixed-floor floor-outer" d="${arcPath(32, 90, 56, 278, 300)}"/>`,
      `<path class="chasm" d="${arcPath(32, 90, 56, 262, 278)}"/>`,
      `<polyline class="ramp" points="${rampPoints}"/>`,
      '</g>',
    ].join(''),
  ),
}

/** The miniature for one addable part kind. */
export const partIconSvg = (kind: AddablePartKind): string => icons[kind]
