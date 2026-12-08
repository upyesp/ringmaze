import type { MazeModel, RingModel } from '../content/maze'
import { coveCheckerboard, isCove, spoutTailEnd } from './maze-markings'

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

const TAU = Math.PI * 2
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
 * A wall is its arcs between consecutive Gates — each Gate is the gap
 * between two arcs, so a wall with G Gates contributes G arcs (the same
 * segmentation the play scene draws).
 */
function wallPaths(maze: MazeModel, wall: { radius: number; gates: readonly { angle: number; halfAngle: number }[] }): string[] {
  const { x: cx, y: cy } = maze.centre
  if (wall.gates.length === 0) {
    return [`<circle class="wall" cx="${fix(cx)}" cy="${fix(cy)}" r="${fix(wall.radius)}"/>`]
  }
  const gates = [...wall.gates].sort((a, b) => a.angle - b.angle)
  const paths: string[] = []
  for (let i = 0; i < gates.length; i++) {
    const current = gates[i]!
    const next = gates[(i + 1) % gates.length]!
    let end = next.angle - next.halfAngle
    let start = current.angle + current.halfAngle
    if (end <= start) {
      end += TAU
    }
    paths.push(`<path class="wall" d="${arcPath(cx, cy, wall.radius, start, end)}"/>`)
  }
  return paths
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

function ringMarkup(maze: MazeModel, ring: RingModel): string {
  const parts: string[] = []
  parts.push(...wallPaths(maze, ring.outerWall))
  parts.push(...wallPaths(maze, ring.innerWall))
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
 * its viewBox.
 */
export function mazePreviewSvg(maze: MazeModel): string {
  const { x: cx, y: cy } = maze.centre
  const spoutReach = Math.hypot(maze.spout.x - cx, maze.spout.y - cy)
  const reach = Math.max(maze.outer.outerWall.radius, spoutReach) + 14
  const parts: string[] = []

  // The Coves' checker goes under everything: the walls drawn next cover
  // its root and tip edges, the lips after them its sides.
  for (const pocket of maze.pockets) {
    if (isCove(maze, pocket)) {
      for (const cell of coveCheckerboard(maze.centre, pocket)) {
        const points = cell.map((point) => `${fix(point.x)},${fix(point.y)}`).join(' ')
        parts.push(`<polygon class="cove-check" points="${points}"/>`)
      }
    }
  }

  parts.push(ringMarkup(maze, maze.outer))
  parts.push(ringMarkup(maze, maze.inner))

  // Pockets are fixed, absolute-angle lips — two per Pocket.
  for (const pocket of maze.pockets) {
    for (const side of [-1, 1] as const) {
      const root = point(cx, cy, pocket.innerRadius, pocket.angle + side * pocket.halfAngle)
      const tip = point(cx, cy, pocket.outerRadius, pocket.angle + side * pocket.halfAngle)
      parts.push(
        `<line class="pocket-lip" x1="${fix(root.x)}" y1="${fix(root.y)}" x2="${fix(tip.x)}" y2="${fix(tip.y)}"/>`,
      )
    }
  }

  // Home: the fixed hub post at the centre.
  parts.push(`<circle class="home" cx="${fix(cx)}" cy="${fix(cy)}" r="${fix(maze.homeRadius)}"/>`)

  // The Spout above the rim, its tail on the bearing of the Cove the
  // entry drop comes to rest at.
  const tail = spoutTailEnd(maze)
  parts.push(
    `<line class="spout-stem" x1="${fix(maze.spout.x)}" y1="${fix(maze.spout.y)}" x2="${fix(tail.x)}" y2="${fix(tail.y)}"/>`,
  )
  parts.push(`<circle class="spout" cx="${fix(maze.spout.x)}" cy="${fix(maze.spout.y)}" r="10"/>`)

  if (maze.hasTimer) {
    parts.push(timerBadge(cx - reach + 16, cy - reach + 16, 11))
  }

  return [
    `<svg class="maze-preview" viewBox="${fix(cx - reach)} ${fix(cy - reach)} ${fix(reach * 2)} ${fix(reach * 2)}" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">`,
    ...parts,
    '</svg>',
  ].join('')
}
