import type { MazeModel, PocketModel, Vec2 } from '../content/maze'
import { polarPoint, wrapToPi } from '../session/geometry'

/**
 * How the Maze's fixed parts are marked, shared by the play scene and
 * the Gallery's previews: the Blockers' checker and the Spout's tail.
 *
 * Pure geometry — no Phaser, no DOM — so what the player reads from it
 * is pinned headlessly in tests/maze-markings.test.ts, and the two
 * renderers only draw what this module works out.
 */

/** A filled polygon, in the Maze's own coordinates: at least a triangle. */
export type MarkingPolygon = readonly [Vec2, ...Vec2[]]

/** A side of a boundary: not negative where a point is on the kept side. */
type Side = (point: Vec2) => number

/** Where an edge a→b crosses a boundary, given the side values at its ends. */
type Crossing = (a: Vec2, b: Vec2, sideA: number) => Vec2

/** Close enough to the same point, or to nothing, at the Maze's scale. */
const EPSILON = 1e-7

/** A Blocker is the Pocket whose lips reach the Rim, where the Ball comes to
 * rest; the Pocket down at the Hub, whose chute leads on to Home, does
 * not. (The model keeps both kinds in `pockets`.) */
export function isBlocker(maze: MazeModel, pocket: PocketModel): boolean {
  return pocket.outerRadius >= maze.outer.outerWall.radius
}

/** The checker's cell: an axis-aligned square, this many pixels a side. */
export const BLOCKER_CHECKER_CELL = 8

/**
 * The filled cells that checker a Blocker: alternating squares of
 * BLOCKER_CHECKER_CELL, clipped to the wedge between the Blocker's two lips
 * and its root and tip arcs.
 *
 * The grid is phased so the wedge's root — the middle of its inner edge
 * — is the centre of a filled cell. On a cell corner instead, the apex
 * would read as two ears.
 *
 * The cell size follows the surface: the board draws BLOCKER_CHECKER_CELL,
 * the editor's Blocker button passes its own finer cell for the same
 * checker at a miniature's scale.
 */
export function blockerCheckerboard(centre: Vec2, blocker: PocketModel, cell: number = BLOCKER_CHECKER_CELL): readonly MarkingPolygon[] {
  const root = polarPoint(centre, blocker.innerRadius, blocker.angle)
  const boundaries = [
    radialLine(centre, blocker.angle - blocker.halfAngle, 1),
    radialLine(centre, blocker.angle + blocker.halfAngle, -1),
    circle(centre, blocker.outerRadius, true),
    circle(centre, blocker.innerRadius, false),
  ]
  // Cell (i, j) is the square centred on the root offset by (i, j) cells.
  const { minX, minY, maxX, maxY } = wedgeBounds(centre, blocker)
  const first = (far: number, from: number): number => Math.floor((far - from) / cell) - 1
  const last = (far: number, from: number): number => Math.ceil((far - from) / cell) + 1
  const cells: MarkingPolygon[] = []
  for (let i = first(minX, root.x); i <= last(maxX, root.x); i++) {
    for (let j = first(minY, root.y); j <= last(maxY, root.y); j++) {
      // Alternating cells, with the root's own cell filled.
      if (Math.abs(i + j) % 2 !== 0) {
        continue
      }
      const x0 = root.x + (i - 0.5) * cell
      const y0 = root.y + (j - 0.5) * cell
      let kept: Vec2[] = [
        { x: x0, y: y0 },
        { x: x0 + cell, y: y0 },
        { x: x0 + cell, y: y0 + cell },
        { x: x0, y: y0 + cell },
      ]
      for (const { side, cross } of boundaries) {
        if (kept.length < 3) {
          break
        }
        kept = clip(kept, side, cross)
      }
      if (isPolygon(kept) && Math.abs(area(kept)) > EPSILON) {
        cells.push(kept)
      }
    }
  }
  return cells
}

/** How far the Spout's tail reaches past the Rim's centre line: through
 * the 5-wide Rim wall, so the tail and the Rim read as joined. */
export const SPOUT_TAIL_REACH = 6

/**
 * Where the Spout's tail ends: as far from the Spout as it always
 * reached, on the bearing of the Blocker the entry drop comes to rest at.
 *
 * Its length is what it was when it hung straight down — the Spout's
 * height above the Rim, plus its reach into the Rim wall — so only the
 * tail's bearing tells the Blocker from the Spout. The Spout's cup launches
 * the Ball toward increasing angle (clockwise on screen), and the first
 * fixed thing that way round is the Blocker's counter-clockwise lip, which
 * catches the Ball and holds it there: that is the Blocker the tail points
 * at. A Blocker on the counter-clockwise side, which some Tiers add as an
 * alternate drop point the entry drop never reaches, is passed over. With
 * no Blocker clockwise of the Spout the tail hangs straight down, as it
 * always did.
 */
export function spoutTailEnd(maze: MazeModel): Vec2 {
  const { centre, spout } = maze
  const rim = maze.outer.outerWall.radius
  const length = centre.y - rim + SPOUT_TAIL_REACH - spout.y
  const spoutPolar = Math.atan2(spout.y - centre.y, spout.x - centre.x)
  let clockwise = 0
  let found = false
  for (const pocket of maze.pockets) {
    if (!isBlocker(maze, pocket)) {
      continue
    }
    const turn = wrapToPi(pocket.angle - spoutPolar)
    if (turn > 0 && (!found || turn < clockwise)) {
      clockwise = turn
      found = true
    }
  }
  if (!found) {
    return { x: spout.x, y: spout.y + length }
  }
  const toward = polarPoint(centre, rim, spoutPolar + clockwise)
  const dx = toward.x - spout.x
  const dy = toward.y - spout.y
  const distance = Math.hypot(dx, dy)
  return { x: spout.x + (dx / distance) * length, y: spout.y + (dy / distance) * length }
}

/** The radial line at `angle`: `turn` is +1 on its clockwise side (the
 * side of the wedge that opens toward increasing angle), −1 on the other. */
function radialLine(centre: Vec2, angle: number, turn: 1 | -1): { side: Side; cross: Crossing } {
  const ux = Math.cos(angle)
  const uy = Math.sin(angle)
  const side: Side = (point) => turn * (ux * (point.y - centre.y) - uy * (point.x - centre.x))
  const cross: Crossing = (a, b, sideA) => {
    const t = sideA / (sideA - side(b))
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
  }
  return { side, cross }
}

/** The circle of `radius` about the centre: kept within it, or kept outside it. */
function circle(centre: Vec2, radius: number, within: boolean): { side: Side; cross: Crossing } {
  const distance = (point: Vec2): number => Math.hypot(point.x - centre.x, point.y - centre.y)
  const side: Side = (point) => (within ? radius - distance(point) : distance(point) - radius)
  const cross: Crossing = (a, b, sideA) => {
    // |a + t (b − a)|² = radius²: its roots are entering the disc and leaving it.
    const dx = b.x - a.x
    const dy = b.y - a.y
    const fx = a.x - centre.x
    const fy = a.y - centre.y
    const qa = dx * dx + dy * dy
    const qb = 2 * (fx * dx + fy * dy)
    const qc = fx * fx + fy * fy - radius * radius
    const root = Math.sqrt(Math.max(0, qb * qb - 4 * qa * qc))
    // An edge that starts kept enters the disc when the disc is what is
    // thrown away, and leaves it when the disc is what is kept.
    const entering = within ? sideA < 0 : sideA >= 0
    const t = entering ? (-qb - root) / (2 * qa) : (-qb + root) / (2 * qa)
    return { x: a.x + dx * t, y: a.y + dy * t }
  }
  return { side, cross }
}

/** Sutherland–Hodgman: the part of the polygon on the kept side of a boundary. */
function clip(polygon: readonly Vec2[], side: Side, cross: Crossing): Vec2[] {
  const kept: Vec2[] = []
  const push = (point: Vec2): void => {
    const last = kept[kept.length - 1]
    if (last === undefined || Math.hypot(point.x - last.x, point.y - last.y) > EPSILON) {
      kept.push(point)
    }
  }
  for (let k = 0; k < polygon.length; k++) {
    const a = polygon[k]!
    const b = polygon[(k + 1) % polygon.length]!
    const sideA = side(a)
    const sideB = side(b)
    if (sideA >= 0) {
      push(a)
    }
    if ((sideA >= 0) !== (sideB >= 0)) {
      push(cross(a, b, sideA))
    }
  }
  const first = kept[0]
  const last = kept[kept.length - 1]
  if (kept.length > 1 && first !== undefined && last !== undefined && Math.hypot(first.x - last.x, first.y - last.y) <= EPSILON) {
    kept.pop()
  }
  return kept
}

/** Three points or more make a polygon; what is left of a cell after the
 * wedge clips it can be a sliver of a point or an edge, which is nothing. */
function isPolygon(points: readonly Vec2[]): points is MarkingPolygon {
  return points.length >= 3
}

/** Twice the signed area, by the shoelace formula. */
function area(polygon: readonly Vec2[]): number {
  let sum = 0
  for (let k = 0; k < polygon.length; k++) {
    const a = polygon[k]!
    const b = polygon[(k + 1) % polygon.length]!
    sum += a.x * b.y - b.x * a.y
  }
  return sum / 2
}

/** The box around a wedge: its four corners, and whichever of its arcs
 * bulge past them toward an axis of the circle. */
function wedgeBounds(centre: Vec2, blocker: PocketModel): { minX: number; minY: number; maxX: number; maxY: number } {
  const start = blocker.angle - blocker.halfAngle
  const end = blocker.angle + blocker.halfAngle
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const embrace = (point: Vec2): void => {
    minX = Math.min(minX, point.x)
    minY = Math.min(minY, point.y)
    maxX = Math.max(maxX, point.x)
    maxY = Math.max(maxY, point.y)
  }
  const radii = [blocker.innerRadius, blocker.outerRadius]
  for (const angle of [start, end]) {
    for (const radius of radii) {
      embrace(polarPoint(centre, radius, angle))
    }
  }
  for (let quarter = -3; quarter <= 3; quarter++) {
    const axis = quarter * (Math.PI / 2)
    if (axis >= start && axis <= end) {
      for (const radius of radii) {
        embrace(polarPoint(centre, radius, axis))
      }
    }
  }
  return { minX, minY, maxX, maxY }
}
