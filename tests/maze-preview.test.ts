import { describe, expect, it } from 'vitest'
import type { MazeModel } from '../src/content/maze'
import { playedMazes } from '../src/content/played-mazes'
import { spoutTailEnd } from '../src/presentation/maze-markings'
import { mazePreviewSvg } from '../src/presentation/maze-preview'

const mazes = playedMazes()
const warmUp = mazes[0]!

/** The four walls' total Gate count: each Gate makes one arc gap. */
const gateCount = (maze: MazeModel): number =>
  [maze.outer.outerWall, maze.outer.innerWall, maze.inner.outerWall, maze.inner.innerWall].reduce(
    (total, wall) => total + wall.gates.length,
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
      expect(countOf(svg, '<path class="wall"')).toBe(gateCount(played.maze))
      expect(countOf(svg, '<line class="paddle"')).toBe(played.maze.outer.paddles.length + played.maze.inner.paddles.length)
    }
  })

  it('renders the fixed Pockets (two lips each, absolute angles)', () => {
    const svg = mazePreviewSvg(warmUp.maze)
    expect(countOf(svg, '<line class="pocket-lip"')).toBe(warmUp.maze.pockets.length * 2)
  })

  it('draws Traps exactly where the Maze has them, across the whole played set', () => {
    for (const played of mazes) {
      const traps = played.maze.outer.traps.length + played.maze.inner.traps.length
      const drawn = countOf(mazePreviewSvg(played.maze), '<path class="trap"')
      if (played.curated.tier === 'warm-up') {
        expect(drawn, `${played.curated.tier} ${played.curated.seed}`).toBe(0)
      } else {
        expect(drawn, `${played.curated.tier} ${played.curated.seed}`).toBe(traps)
        expect(traps, `${played.curated.tier} ${played.curated.seed} has Traps to draw`).toBeGreaterThan(0)
      }
    }
  })

  it('draws Home at the centre and the Spout above the rim', () => {
    const svg = mazePreviewSvg(warmUp.maze)
    expect(svg).toContain('<circle class="home"')
    expect(svg).toContain('<circle class="spout"')
  })

  it("aims the Spout's tail where the scene does: the rim Pocket the entry drop comes to rest at", () => {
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
        expect(badge, `${played.curated.tier} ${played.curated.seed}`).toBe(1)
      } else {
        expect(badge, `${played.curated.tier} ${played.curated.seed}`).toBe(0)
      }
    }
  })

  it('renders the same Maze identically every time', () => {
    expect(mazePreviewSvg(warmUp.maze)).toBe(mazePreviewSvg(warmUp.maze))
  })
})
