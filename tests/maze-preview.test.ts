import { describe, expect, it } from 'vitest'
import type { MazeModel } from '../src/content/maze'
import { playedMazes } from '../src/content/played-mazes'
import { mazePreviewSvg } from '../src/presentation/maze-preview'

const mazes = playedMazes()
const warmUp = mazes[0]!
const trapsMaze = mazes.find((played) => played.curated.tier === 'traps')!
const clockMaze = mazes.find((played) => played.curated.tier === 'against-the-clock')!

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

  it('draws Traps exactly where the Maze has them', () => {
    expect(countOf(mazePreviewSvg(warmUp.maze), '<path class="trap"')).toBe(0)
    expect(countOf(mazePreviewSvg(trapsMaze.maze), '<path class="trap"')).toBe(
      trapsMaze.maze.outer.traps.length + trapsMaze.maze.inner.traps.length,
    )
    expect(countOf(mazePreviewSvg(clockMaze.maze), '<path class="trap"')).toBeGreaterThan(0)
  })

  it('draws Home at the centre and the Spout above the rim', () => {
    const svg = mazePreviewSvg(warmUp.maze)
    expect(svg).toContain('<circle class="home"')
    expect(svg).toContain('<circle class="spout"')
  })

  it('carries the Timer badge exactly for Timed Mazes', () => {
    expect(mazePreviewSvg(warmUp.maze)).not.toContain('class="timer-badge"')
    expect(mazePreviewSvg(clockMaze.maze)).toContain('class="timer-badge"')
  })

  it('renders the same Maze identically every time', () => {
    expect(mazePreviewSvg(warmUp.maze)).toBe(mazePreviewSvg(warmUp.maze))
  })
})
