import { describe, expect, it } from 'vitest'
import { BALL_RADIUS } from '../src/content/generator'
import { playedMazes } from '../src/content/played-mazes'
import { DEMO_REEL } from '../src/content/demo-reel'
import { mazePreviewSvg } from '../src/presentation/maze-preview'
import { demoCycleMs, demoFrameAt, demoHoldAt, demoReelSvg } from '../src/presentation/demo-screen'
import { HOME_PULSE_HALOS } from '../src/presentation/home-pulse'

/** The real reel, and the demo Maze it plays: Warm-Up 4. */
const reel = DEMO_REEL
const maze = playedMazes().find(
  (candidate) => candidate.curated.tier === reel.tier && candidate.curated.number === reel.number,
)!.maze

const frameCount = reel.frames.length / 4

const countOf = (svg: string, marker: string): number => svg.split(marker).length - 1

describe('the demo playback timing', () => {
  it('one cycle is every frame at its tick, then the hold', () => {
    expect(demoCycleMs(reel)).toBeCloseTo(frameCount * reel.tickMs + 3000, 6)
  })

  it('maps elapsed time to the recorded frame, one frame per tick', () => {
    expect(demoFrameAt(reel, 0)).toBe(0)
    expect(demoFrameAt(reel, reel.tickMs - 1)).toBe(0)
    expect(demoFrameAt(reel, reel.tickMs)).toBe(1)
    expect(demoFrameAt(reel, reel.tickMs * 10)).toBe(10)
    // The whole film runs in the cycle's play span, real time — the Maze
    // at human par speed.
    expect(demoFrameAt(reel, frameCount * reel.tickMs)).toBe(frameCount - 1)
  })

  it('holds the solved Maze for a few seconds, then starts again', () => {
    const playMs = frameCount * reel.tickMs
    // Into the hold: still the last frame (the Ball sits at Home).
    expect(demoFrameAt(reel, playMs + 500)).toBe(frameCount - 1)
    expect(demoFrameAt(reel, demoCycleMs(reel) - 1)).toBe(frameCount - 1)
    // The next cycle starts the film over, and the third loop's fifth
    // frame is that frame: the film loops (a half tick past the boundary,
    // since cycles multiply the tick's own float representation).
    expect(demoFrameAt(reel, demoCycleMs(reel))).toBe(0)
    expect(demoFrameAt(reel, demoCycleMs(reel) * 3 + reel.tickMs * 5.5)).toBe(5)
  })
})

describe('the solved hold', () => {
  it('reports how far into the hold a cycle sits, null while the reel plays', () => {
    const playMs = frameCount * reel.tickMs
    expect(demoHoldAt(reel, 0)).toBeNull()
    expect(demoHoldAt(reel, playMs - 1)).toBeNull()
    // Into the hold: the hold's own clock, from zero.
    expect(demoHoldAt(reel, playMs)).toBe(0)
    expect(demoHoldAt(reel, playMs + 500)).toBe(500)
    // The next loop plays again: the reward restarts with the film.
    expect(demoHoldAt(reel, demoCycleMs(reel))).toBeNull()
    // A later loop's hold is cycle-relative, like the frame it poses
    // (a half-tick-style window: cycles multiply the tick's own float
    // representation).
    expect(demoHoldAt(reel, demoCycleMs(reel) * 2 + playMs + 250)).toBeCloseTo(250, 1)
  })

  it('ships the reward pulse halos, over the fixed furniture, Ball on top', () => {
    const svg = demoReelSvg(maze)
    expect(countOf(svg, '<circle class="demo-halo"')).toBe(HOME_PULSE_HALOS)
    // The scene's own draw order: fixed furniture, then the pulse's
    // halos, then the Ball.
    expect(svg.indexOf('class="demo-home-pulse"')).toBeGreaterThan(svg.indexOf('class="home"'))
    expect(svg.indexOf('class="demo-ball"')).toBeGreaterThan(svg.indexOf('class="demo-home-pulse"'))
  })
})

describe('the demo markup', () => {
  it('is decorative vector markup with a square viewBox, like a preview', () => {
    const svg = demoReelSvg(maze)
    expect(svg).toMatch(/^<svg class="maze-demo" /)
    expect(svg).toMatch(/viewBox="-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+"/)
    expect(svg).toContain('aria-hidden="true"')
    expect(svg).not.toContain('<image')
  })

  it('wraps each Ring in its own group, over the fixed furniture, Ball on top', () => {
    const svg = demoReelSvg(maze)
    expect(countOf(svg, '<g class="demo-ring demo-ring-outer">')).toBe(1)
    expect(countOf(svg, '<g class="demo-ring demo-ring-inner">')).toBe(1)
    // The same Maze, the same walls: the demo draws exactly what the
    // card preview draws, groups and all.
    expect(countOf(svg, '<path class="wall wall-')).toBe(countOf(mazePreviewSvg(maze), '<path class="wall wall-'))
    expect(countOf(svg, '<line class="paddle"')).toBe(countOf(mazePreviewSvg(maze), '<line class="paddle"'))
    // One Ball, the Ball's real radius, drawn last so it rides the walls.
    expect(countOf(svg, '<circle class="demo-ball"')).toBe(1)
    expect(svg).toContain(`<circle class="demo-ball" cx="${maze.centre.x.toFixed(2)}" cy="${maze.centre.y.toFixed(2)}" r="${BALL_RADIUS}"/>`)
    expect(svg.indexOf('<circle class="demo-ball"')).toBeGreaterThan(svg.indexOf('class="spout"'))
  })

  it('leaves the turnable groups empty of the fixed furniture', () => {
    const svg = demoReelSvg(maze)
    const outer = svg.slice(svg.indexOf('<g class="demo-ring demo-ring-outer">'), svg.indexOf('</g>'))
    expect(outer).not.toContain('pocket-lip')
    expect(outer).not.toContain('class="home"')
    expect(outer).not.toContain('class="spout"')
  })
})
