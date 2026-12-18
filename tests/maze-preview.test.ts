import { describe, expect, it } from 'vitest'
import {
  jumpBands,
  wallArcsMinusBands,
  type MazeModel,
} from '../src/content/maze'
import { playedMazes } from '../src/content/played-mazes'
import { blockerCheckerboard, isBlocker, spoutTailEnd } from '../src/presentation/maze-markings'
import { mazePreviewSvg } from '../src/presentation/maze-preview'

const mazes = playedMazes()
const warmUp = mazes[0]!

/** The four walls' total arc-piece count: each opening makes one arc gap
 * (overlapping adjacent Gates merge into one — ADR 0015), and a wall
 * carrying Jump bands is cut over them (ADR 0017) — the shared rule the
 * preview draws and the physics builds. */
const openingCount = (maze: MazeModel): number =>
  [maze.outer.outerWall, maze.outer.innerWall, maze.inner.outerWall, maze.inner.innerWall].reduce(
    (total, wall) => total + wallArcsMinusBands(wall.gates, jumpBands(maze.jumps, wall.radius)).length,
    0,
  )

const countOf = (svg: string, marker: string): number => svg.split(marker).length - 1

describe('the Maze preview', () => {
  it('is scalable vector markup with a square viewBox around the Maze', () => {
    const svg = mazePreviewSvg(warmUp.maze)
    expect(svg).toMatch(/^<svg /)
    expect(svg).toMatch(/viewBox="-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+"/)
    // Decorative: the card's text carries the information.
    expect(svg).toContain('aria-hidden="true"')
    // Never a screenshot: no raster images, ever.
    expect(svg).not.toContain('<image')
  })

  it('renders the walls with their Gates as arc gaps, straight from the model', () => {
    for (const played of mazes) {
      const svg = mazePreviewSvg(played.maze)
      expect(countOf(svg, '<path class="wall wall-')).toBe(openingCount(played.maze))
      // Each Ring's walls wear that Ring's class (ADR 0019), and both
      // Rings contribute walls.
      expect(countOf(svg, '<path class="wall wall-outer"')).toBeGreaterThan(0)
      expect(countOf(svg, '<path class="wall wall-inner"')).toBeGreaterThan(0)
      expect(countOf(svg, '<line class="paddle"')).toBe(played.maze.outer.paddles.length + played.maze.inner.paddles.length)
    }
  })

  it('renders the fixed Pockets (two lips each, absolute angles)', () => {
    const svg = mazePreviewSvg(warmUp.maze)
    expect(countOf(svg, '<line class="pocket-lip"')).toBe(warmUp.maze.pockets.length * 2)
  })

  it('checks each Blocker with the cells the scene fills, and not the Pocket', () => {
    for (const played of mazes) {
      const svg = mazePreviewSvg(played.maze)
      const blockers = played.maze.pockets.filter((pocket) => isBlocker(played.maze, pocket))
      const pocket = played.maze.pockets.filter((pocket) => !isBlocker(played.maze, pocket))
      expect(blockers.length, `${played.curated.tier} ${played.curated.number}: its Blockers`).toBeGreaterThan(0)
      expect(pocket, `${played.curated.tier} ${played.curated.number}: the Pocket is no Blocker`).toHaveLength(1)
      const cells = blockers.flatMap((blocker) => blockerCheckerboard(played.maze.centre, blocker))
      expect(countOf(svg, '<polygon class="blocker-check"')).toBe(cells.length)
      for (const cell of cells) {
        expect(svg).toContain(
          `<polygon class="blocker-check" points="${cell.map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ')}"/>`,
        )
      }
      // Under the walls, whose strokes cover the checker's root and tip edges.
      expect(svg.indexOf('<polygon class="blocker-check"')).toBeLessThan(svg.indexOf('class="wall wall-outer"'))
    }
  })

  it('fills each Ring\'s Channel with its own wall colour, under the floor\'s furniture (ADR 0019)', () => {
    for (const played of mazes) {
      const svg = mazePreviewSvg(played.maze)
      // One annulus per Ring, in that Ring's colour class.
      expect(countOf(svg, '<path class="channel-fill channel-outer"')).toBe(1)
      expect(countOf(svg, '<path class="channel-fill channel-inner"')).toBe(1)
      // Floor under its furniture: the fills precede the Blocker checker,
      // the Traps and the walls.
      expect(svg.indexOf('class="channel-fill')).toBeLessThan(svg.indexOf('<polygon class="blocker-check"'))
      expect(svg.indexOf('class="channel-fill')).toBeLessThan(svg.indexOf('class="wall wall-outer"'))
    }
  })

  it('draws Traps exactly where the Maze has them, across the whole played set', () => {
    for (const played of mazes) {
      const traps = played.maze.outer.traps.length + played.maze.inner.traps.length
      const drawn = countOf(mazePreviewSvg(played.maze), '<path class="trap"')
      if (played.curated.tier === 'warm-up') {
        expect(drawn, `${played.curated.tier} ${played.curated.number}`).toBe(0)
      } else {
        expect(drawn, `${played.curated.tier} ${played.curated.number}`).toBe(traps)
        expect(traps, `${played.curated.tier} ${played.curated.number} has Traps to draw`).toBeGreaterThan(0)
      }
    }
  })

  it('draws Home at the centre and the Spout above the rim', () => {
    const svg = mazePreviewSvg(warmUp.maze)
    expect(svg).toContain('<circle class="home"')
    expect(svg).toContain('<circle class="spout"')
  })

  it("draws the Spout's tail to the end the scene draws it to", () => {
    for (const played of mazes) {
      const svg = mazePreviewSvg(played.maze)
      const tail = spoutTailEnd(played.maze)
      expect(svg).toContain(
        `<line class="spout-stem" x1="${played.maze.spout.x.toFixed(2)}" y1="${played.maze.spout.y.toFixed(2)}" ` +
          `x2="${tail.x.toFixed(2)}" y2="${tail.y.toFixed(2)}"/>`,
      )
    }
  })

  it('carries the Timer badge exactly for Timed Mazes, across the whole played set', () => {
    for (const played of mazes) {
      const badge = countOf(mazePreviewSvg(played.maze), 'class="timer-badge"')
      if (played.curated.tier === 'against-the-clock') {
        expect(badge, `${played.curated.tier} ${played.curated.number}`).toBe(1)
      } else {
        expect(badge, `${played.curated.tier} ${played.curated.number}`).toBe(0)
      }
    }
  })

  it('renders the same Maze identically every time', () => {
    expect(mazePreviewSvg(warmUp.maze)).toBe(mazePreviewSvg(warmUp.maze))
  })
})
