import {
  arcMinusBands,
  jumpBand,
  jumpBands,
  jumpSurfaceRadius,
  ringAtRadius,
  wallArcs,
  wallArcsMinusBands,
  type AngularSpan,
  type MazeModel,
  type RingId,
  type RingModel,
} from '../content/maze'
import { blockerCheckerboard, isBlocker, spoutTailEnd } from './maze-markings'

/**
 * Vector previews for the gallery's Maze cards (spec: "Gallery — ten
 * cards with a preview rendered from the Maze model (walls, Gates,
 * Pockets, Traps, Timer badge)"; "the gallery previews are rendered from
 * the model, never from screenshots, so they always match the Maze").
 *
 * The output is a self-contained SVG string drawn from the same model the
 * play scene draws — the preview shows the Maze as generated, both Rings
 * at angle zero. Pure and deterministic: identical input, identical
 * markup; numbers are fixed-precision so builds cannot introduce float
 * noise.
 */

/** Fixed decimals: stable markup, no float noise in diffs or tests. */
const fix = (value: number): string => value.toFixed(2)

const point = (cx: number, cy: number, radius: number, angle: number): { x: number; y: number } => ({
  x: cx + radius * Math.cos(angle),
  y: cy + radius * Math.sin(angle),
})

/** A clockwise arc between two angles at a radius (SVG y-axis is down, like the stage). */
const arcPath = (cx: number, cy: number, radius: number, start: number, end: number): string => {
  const from = point(cx, cy, radius, start)
  const to = point(cx, cy, radius, end)
  const largeArc = end - start > Math.PI ? 1 : 0
  return `M ${fix(from.x)} ${fix(from.y)} A ${fix(radius)} ${fix(radius)} 0 ${largeArc} 1 ${fix(to.x)} ${fix(to.y)}`
}

/**
 * A wall is its arcs between consecutive openings — each Gate is the gap
 * between two arcs, and overlapping adjacent Gates merge into one gap, so
 * a wall contributes one arc per opening boundary the shared rule draws
 * (`wallArcs`, ADR 0015; the same arcs the play scene draws and the
 * physics builds).
 */
function wallPaths(maze: MazeModel, wall: { radius: number; gates: readonly { angle: number; halfAngle: number }[] }, cls: string, bands: readonly AngularSpan[] = []): string[] {
  const { x: cx, y: cy } = maze.centre
  if (wall.gates.length === 0 && bands.length === 0) {
    return [`<circle class="${cls}" cx="${fix(cx)}" cy="${fix(cy)}" r="${fix(wall.radius)}"/>`]
  }
  const spans: readonly AngularSpan[] =
    bands.length === 0
      ? wallArcs(wall.gates).map(({ start, span }) => ({ start, end: start + span }))
      : wallArcsMinusBands(wall.gates, bands)
  return spans.map(({ start, end }) => `<path class="${cls}" d="${arcPath(cx, cy, wall.radius, start, end)}"/>`)
}

/** A full-circle subpath at a radius (two half arcs); two of these with
 * `fill-rule="evenodd"` make an annulus: the Ring's Channel fill. */
const circleSubpath = (cx: number, cy: number, radius: number): string =>
  [
    `M ${fix(cx + radius)} ${fix(cy)}`,
    `A ${fix(radius)} ${fix(radius)} 0 1 1 ${fix(cx - radius)} ${fix(cy)}`,
    `A ${fix(radius)} ${fix(radius)} 0 1 1 ${fix(cx + radius)} ${fix(cy)}`,
    'Z',
  ].join(' ')

/**
 * Both Rings' Channel fills (GLOSSARY: Channel; ADR 0019): each Ring's
 * rolling space fills with that Ring's wall colour at half alpha, so the
 * gap between its two Walls reads as that Ring's floor. Static — a full
 * annulus has no angle to turn — so this sits outside the Rings' rotating
 * groups, under everything that lives in the floor (the Blocker checker,
 * Traps, Pockets' lips). The Moat belongs to no Ring and stays unfilled,
 * as do the Hub disc and everything beyond the Rim. Shared by the
 * previews and the landing demo, exactly like the walls.
 */
export function mazeChannelMarkup(maze: MazeModel): string {
  const { x: cx, y: cy } = maze.centre
  const ring = (model: RingModel, cls: string): string =>
    `<path class="channel-fill ${cls}" fill-rule="evenodd" d="${circleSubpath(cx, cy, model.outerWall.radius)} ${circleSubpath(cx, cy, model.innerWall.radius)}"/>`
  return ring(maze.outer, 'channel-outer') + ring(maze.inner, 'channel-inner')
}

/** A Trap: a filled annular sector (it turns with its Ring; previews show angle zero). */
function trapPath(maze: MazeModel, trap: { angle: number; halfAngle: number; innerRadius: number; outerRadius: number }): string {
  const { x: cx, y: cy } = maze.centre
  const start = trap.angle - trap.halfAngle
  const end = trap.angle + trap.halfAngle
  const outerStart = point(cx, cy, trap.outerRadius, start)
  const outerEnd = point(cx, cy, trap.outerRadius, end)
  const innerEnd = point(cx, cy, trap.innerRadius, end)
  const innerStart = point(cx, cy, trap.innerRadius, start)
  const largeArc = end - start > Math.PI ? 1 : 0
  const d = [
    `M ${fix(outerStart.x)} ${fix(outerStart.y)}`,
    `A ${fix(trap.outerRadius)} ${fix(trap.outerRadius)} 0 ${largeArc} 1 ${fix(outerEnd.x)} ${fix(outerEnd.y)}`,
    `L ${fix(innerEnd.x)} ${fix(innerEnd.y)}`,
    `A ${fix(trap.innerRadius)} ${fix(trap.innerRadius)} 0 ${largeArc} 0 ${fix(innerStart.x)} ${fix(innerStart.y)}`,
    'Z',
  ].join(' ')
  return `<path class="trap" d="${d}"/>`
}

function ringMarkup(maze: MazeModel, ring: RingModel, ringId: RingId): string {
  const parts: string[] = []
  parts.push(...wallPaths(maze, ring.outerWall, `wall wall-${ringId}`, jumpBands(maze.jumps, ring.outerWall.radius)))
  parts.push(...wallPaths(maze, ring.innerWall, `wall wall-${ringId}`))
  for (const paddle of ring.paddles) {
    const inner = point(maze.centre.x, maze.centre.y, paddle.innerRadius, paddle.angle)
    const outer = point(maze.centre.x, maze.centre.y, paddle.outerRadius, paddle.angle)
    parts.push(
      `<line class="paddle" x1="${fix(inner.x)}" y1="${fix(inner.y)}" x2="${fix(outer.x)}" y2="${fix(outer.y)}"/>`,
    )
  }
  for (const trap of ring.traps) {
    parts.push(trapPath(maze, trap))
  }
  return parts.join('')
}

/**
 * A Ring's parts, drawn at angle zero: the markup one Ring contributes
 * (walls, Paddles, Traps). Shared by the gallery's card previews and the
 * landing demo, which wraps each Ring's group so it can turn it — one
 * drawing rule for every vector surface (ADR 0015's spirit: the scene,
 * the previews and the demo draw the same arcs from the same model).
 */
export function mazeRingMarkup(maze: MazeModel, ring: RingModel, ringId: RingId): string {
  return ringMarkup(maze, ring, ringId)
}

/**
 * The Maze's fixed furniture, drawn at its absolute angles: the Pockets'
 * lips, the hub post at Home, the Spout and, for a Timer Tier, its badge.
 * Everything that belongs to no Ring — shared by the previews and the
 * landing demo.
 */
export function mazeFixedMarkup(maze: MazeModel): string {
  const { x: cx, y: cy } = maze.centre
  const parts: string[] = []
  for (const pocket of maze.pockets) {
    for (const side of [-1, 1] as const) {
      const root = point(cx, cy, pocket.innerRadius, pocket.angle + side * pocket.halfAngle)
      const tip = point(cx, cy, pocket.outerRadius, pocket.angle + side * pocket.halfAngle)
      parts.push(
        `<line class="pocket-lip" x1="${fix(root.x)}" y1="${fix(root.y)}" x2="${fix(tip.x)}" y2="${fix(tip.y)}"/>`,
      )
    }
  }
  parts.push(`<circle class="home" cx="${fix(cx)}" cy="${fix(cy)}" r="${fix(maze.homeRadius)}"/>`)
  parts.push(mazeBlackHoleHubMarkup(maze))
  parts.push(mazeJumpMarkup(maze))
  const tail = spoutTailEnd(maze)
  parts.push(
    `<line class="spout-stem" x1="${fix(maze.spout.x)}" y1="${fix(maze.spout.y)}" x2="${fix(tail.x)}" y2="${fix(tail.y)}"/>`,
  )
  parts.push(`<circle class="spout" cx="${fix(maze.spout.x)}" cy="${fix(maze.spout.y)}" r="10"/>`)
  if (maze.hasTimer) {
    parts.push(timerBadge(cx - mazeViewBoxReach(maze) + 16, cy - mazeViewBoxReach(maze) + 16, 11))
  }
  return parts.join('')
}

/**
 * The Jumps' fixed furniture (GLOSSARY: Jump): the fixed floor across
 * each pair's band (the hole left open), the Chasm's dashed edge, and
 * the Ramp's rising surface — the same absolute-angle rule the physics
 * builds and the play scene draws.
 */
export function mazeJumpMarkup(maze: MazeModel): string {
  const parts: string[] = []
  const { x: cx, y: cy } = maze.centre
  for (const jump of maze.jumps ?? []) {
    const band = jumpBand(jump)
    const chasm: AngularSpan = {
      start: Math.min(jump.rampEnd, jump.chasmEnd),
      end: Math.max(jump.rampEnd, jump.chasmEnd),
    }
    for (const { start, end } of arcMinusBands(band.start, band.end - band.start, [chasm])) {
      // The fixed floor bridges its Ring's Channel, so it wears that
      // Ring's colour (ADR 0019; a Jump always sits in a Channel — the
      // fallback is belt-and-braces).
      const floorRing = ringAtRadius(maze, jump.floorRadius) ?? 'outer'
      parts.push(`<path class="fixed-floor floor-${floorRing}" d="${arcPath(cx, cy, jump.floorRadius, start, end)}"/>`)
    }
    parts.push(`<path class="chasm" d="${arcPath(cx, cy, jump.floorRadius, chasm.start, chasm.end)}"/>`)
    const points: string[] = []
    const steps = 8
    for (let k = 0; k <= steps; k++) {
      const angle = jump.rampStart + (jump.rampEnd - jump.rampStart) * (k / steps)
      const p = point(cx, cy, jumpSurfaceRadius(jump, angle), angle)
      points.push(`${fix(p.x)},${fix(p.y)}`)
    }
    parts.push(`<polyline class="ramp" points="${points.join(' ')}"/>`)
  }
  return parts.join('')
}

/** The Black Hole Maze's backdrop: the deep-space disc and its sparse,
 * deterministic starfield, drawn behind the Maze. */
export function mazeBlackHoleBackdropMarkup(maze: MazeModel): string {
  if (maze.gravityMode !== 'radial') {
    return ''
  }
  const { x: cx, y: cy } = maze.centre
  const reach = mazeViewBoxReach(maze)
  const parts = [`<circle class="bh-backdrop" cx="${fix(cx)}" cy="${fix(cy)}" r="${fix(maze.outer.outerWall.radius + 12)}"/>`]
  const stars = 34
  for (let i = 0; i < stars; i++) {
    const angle = i * 2.39996
    const radius = reach * (0.16 + 0.78 * ((i * 0.61803398875) % 1))
    parts.push(
      `<circle class="bh-star" cx="${fix(cx + radius * Math.cos(angle))}" cy="${fix(cy + radius * Math.sin(angle))}" r="${fix(i % 5 === 0 ? 1.6 : 1)}"/>`,
    )
  }
  return parts.join('')
}

/** The Black Hole Maze's hub: the dark core ringed by the accretion
 * ring, standing in for the hub post. */
export function mazeBlackHoleHubMarkup(maze: MazeModel): string {
  if (maze.gravityMode !== 'radial') {
    return ''
  }
  const { x: cx, y: cy } = maze.centre
  return [
    `<circle class="bh-core" cx="${fix(cx)}" cy="${fix(cy)}" r="${fix(maze.homeRadius)}"/>`,
    `<circle class="bh-ring" cx="${fix(cx)}" cy="${fix(cy)}" r="${fix(maze.homeRadius + 9)}"/>`,
  ].join('')
}

/** The Blockers' checker polygons: drawn under everything else. */
export function mazeBlockerMarkup(maze: MazeModel): string {
  const parts: string[] = []
  for (const pocket of maze.pockets) {
    if (isBlocker(maze, pocket)) {
      for (const cell of blockerCheckerboard(maze.centre, pocket)) {
        const points = cell.map((point) => `${fix(point.x)},${fix(point.y)}`).join(' ')
        parts.push(`<polygon class="blocker-check" points="${points}"/>`)
      }
    }
  }
  return parts.join('')
}

/** Half the square viewBox's side: the rim (or Spout's reach) plus margin. */
export function mazeViewBoxReach(maze: MazeModel): number {
  const { x: cx, y: cy } = maze.centre
  const spoutReach = Math.hypot(maze.spout.x - cx, maze.spout.y - cy)
  return Math.max(maze.outer.outerWall.radius, spoutReach) + 14
}

/** A small clock face: the badge of a Tier that plays against the Timer. */
function timerBadge(x: number, y: number, radius: number): string {
  const hand = (length: number, angle: number): { x: number; y: number } => ({
    x: x + length * Math.cos(angle),
    y: y + length * Math.sin(angle),
  })
  const minute = hand(radius * 0.7, -Math.PI / 3)
  const hour = hand(radius * 0.5, Math.PI / 4)
  return (
    `<g class="timer-badge">` +
    `<circle cx="${fix(x)}" cy="${fix(y)}" r="${fix(radius)}"/>` +
    `<line x1="${fix(x)}" y1="${fix(y)}" x2="${fix(minute.x)}" y2="${fix(minute.y)}"/>` +
    `<line x1="${fix(x)}" y1="${fix(y)}" x2="${fix(hour.x)}" y2="${fix(hour.y)}"/>` +
    `</g>`
  )
}

/**
 * The Maze's preview: self-contained SVG markup, decorative (the card's
 * text carries the Stars, time and name), scalable to any card size via
 * its viewBox. Composed from the shared pieces ({@link mazeBlockerMarkup},
 * {@link mazeRingMarkup}, {@link mazeFixedMarkup}) so the previews, the
 * landing demo and the scene can never drift apart.
 */
/**
 * The Maze's markup without the svg wrapper — the same pieces, in the
 * same order, that {@link mazePreviewSvg} draws. The editor screen
 * (ticket #50) composes this with its own marker layer, so what the
 * author edits is drawn exactly as the card previews draw it — one
 * rendering source, never a copy that drifts.
 */
export function mazeSvgMarkup(maze: MazeModel): string {
  const parts: string[] = []

  // The Blockers' checker goes under everything: the walls drawn next cover
  // its root and tip edges, the lips after them its sides. Under even the
  // checker sit the Rings' Channel fills (ADR 0019) — floor under its
  // furniture — and under those a Black Hole Maze's backdrop.
  parts.push(mazeBlackHoleBackdropMarkup(maze))
  parts.push(mazeChannelMarkup(maze))
  parts.push(mazeBlockerMarkup(maze))

  parts.push(ringMarkup(maze, maze.outer, 'outer'))
  parts.push(ringMarkup(maze, maze.inner, 'inner'))

  // Pockets, Home and the Spout: fixed, absolute-angle furniture.
  parts.push(mazeFixedMarkup(maze))

  return parts.join('')
}

export function mazePreviewSvg(maze: MazeModel): string {
  const { x: cx, y: cy } = maze.centre
  const reach = mazeViewBoxReach(maze)
  return [
    `<svg class="maze-preview" viewBox="${fix(cx - reach)} ${fix(cy - reach)} ${fix(reach * 2)} ${fix(reach * 2)}" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">`,
    mazeSvgMarkup(maze),
    '</svg>',
  ].join('')
}
