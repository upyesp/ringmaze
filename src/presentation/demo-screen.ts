import { BALL_RADIUS } from '../content/generator'
import type { MazeModel } from '../content/maze'
import { type DemoReel } from '../content/demo-reel'
import { mazeChannelMarkup, mazeBlockerMarkup, mazeFixedMarkup, mazeRingMarkup, mazeViewBoxReach } from './maze-preview'
import { HOME_PULSE_HALOS, homeBreathedRadius, homeHalosAt } from './home-pulse'
import { onReducedMotionChange, prefersReducedMotion } from './motion'

/**
 * The landing demo (GLOSSARY: Demo): the looping play-through under the
 * Gallery's tagline, so the home screen shows how the game is played
 * before the first Maze is opened. It plays the demo reel — Warm-Up 4,
 * recorded from its checked-in Route through the headless Session — at
 * one frame per recorded tick, which is the reference player's own pace:
 * the Maze at human par speed, neither fast nor slow.
 *
 * The surface is vector markup drawn from the Maze model by the same
 * pieces the gallery previews draw (`maze-preview.ts`), wrapped so each
 * Ring is a group the playback can turn, and styled with the theme's
 * named CSS variables — a theme change restyles the demo live, exactly
 * as it restyles the previews and the scene.
 *
 * It is not an Attempt: it records nothing, unlocks nothing and takes no
 * input. When it reaches Home it holds the solved Maze for a few seconds,
 * then starts again. Reduced motion (the preference the motion module
 * owns) freezes it on its first frame; a hidden Gallery pauses it, so
 * nothing animates off-screen.
 */

/** The solved Maze's hold at the end of each loop: a few seconds' rest. */
const END_HOLD_MS = 3000

/** The whole loop's length: every frame at its tick, then the hold. */
export function demoCycleMs(reel: DemoReel): number {
  return (reel.frames.length / 4) * reel.tickMs + END_HOLD_MS
}

/**
 * The frame a cycle-relative time shows: the recording's frame at the
 * matching tick, clamped to the last during the hold. Pure, so the
 * playback's maths is testable without a DOM. `elapsedMs` is never
 * negative (the loop only accumulates forward), so one modulo is the
 * whole wrap-around; the double-modulo trick for negative inputs would
 * cost low bits and shift tick boundaries.
 */
export function demoFrameAt(reel: DemoReel, elapsedMs: number): number {
  const cycle = demoCycleMs(reel)
  const t = elapsedMs % cycle
  const last = reel.frames.length / 4 - 1
  return Math.min(Math.floor(t / reel.tickMs), last)
}

/**
 * How far into the solved hold the cycle at `elapsedMs` sits, or null
 * while the reel is still playing: the reward pulse runs on this clock
 * (home-pulse.ts), starting when the film reaches Home and restarting
 * each loop, exactly as a solve restarts the scene's own pulse. Pure,
 * like {@link demoFrameAt}, so the hold's maths is testable without a
 * DOM.
 */
export function demoHoldAt(reel: DemoReel, elapsedMs: number): number | null {
  const t = elapsedMs % demoCycleMs(reel)
  const playMs = (reel.frames.length / 4) * reel.tickMs
  return t >= playMs ? t - playMs : null
}

/**
 * The demo's SVG: the Maze drawn at angle zero (the reel supplies the
 * motion), each Ring in its own group for the playback to turn, and the
 * Ball drawn over everything. Decorative, like the previews.
 */
export function demoReelSvg(maze: MazeModel): string {
  const { x: cx, y: cy } = maze.centre
  const reach = mazeViewBoxReach(maze)
  const parts: string[] = []

  // The Rings' Channel fills under everything (ADR 0019), then the
  // Blockers' checker, then the two turnable Rings.
  parts.push(mazeChannelMarkup(maze))
  parts.push(mazeBlockerMarkup(maze))
  parts.push(`<g class="demo-ring demo-ring-outer">${mazeRingMarkup(maze, maze.outer, 'outer')}</g>`)
  parts.push(`<g class="demo-ring demo-ring-inner">${mazeRingMarkup(maze, maze.inner, 'inner')}</g>`)
  parts.push(mazeFixedMarkup(maze))

  // The reward pulse's halos (GLOSSARY: Home, maths in home-pulse.ts):
  // over the fixed furniture and under the Ball, the scene's own order.
  // Hidden until the loop drives them through the solved hold.
  const halos = Array.from({ length: HOME_PULSE_HALOS }, (_, i) =>
    `<circle class="demo-halo" data-halo="${i}" cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="0"/>`,
  ).join('')
  parts.push(`<g class="demo-home-pulse" visibility="hidden">${halos}</g>`)

  // The Ball, drawn last like the scene draws it: its first pose is the
  // reel's first frame, applied by mountDemo before anything paints.
  parts.push(`<circle class="demo-ball" cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${BALL_RADIUS}"/>`)

  return [
    `<svg class="maze-demo" viewBox="${(cx - reach).toFixed(2)} ${(cy - reach).toFixed(2)} ${(reach * 2).toFixed(2)} ${(reach * 2).toFixed(2)}" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">`,
    ...parts,
    '</svg>',
  ].join('')
}

/** What mounting the demo returns: the way its loop stops for good. */
export interface DemoScreen {
  /** Cancel the loop and disconnect its observers. */
  stop(): void
}

/** Radians to SVG degrees. */
const degrees = (radians: number): number => (radians * 180) / Math.PI

/**
 * Mount the demo into `root`: render the markup, then run the loop —
 * requestAnimationFrame advancing a clock that only moves while frames
 * render, so a background tab or a hidden Gallery never fast-forwards
 * the film. An IntersectionObserver keeps the loop stopped whenever the
 * Gallery hides the demo (the element itself goes away with it), and the
 * reduced-motion preference freezes it on the first frame.
 */
export function mountDemo(root: HTMLElement, maze: MazeModel, reel: DemoReel): DemoScreen {
  root.innerHTML = demoReelSvg(maze)
  const svg = root.querySelector('svg.maze-demo')
  const outer = root.querySelector('.demo-ring-outer')
  const inner = root.querySelector('.demo-ring-inner')
  const ball = root.querySelector('.demo-ball')
  const pulse = root.querySelector('.demo-home-pulse')
  const haloCircles = root.querySelectorAll('.demo-halo')
  const home = root.querySelector('.home')
  if (
    svg === null ||
    outer === null ||
    inner === null ||
    ball === null ||
    pulse === null ||
    haloCircles.length !== HOME_PULSE_HALOS ||
    home === null
  ) {
    throw new Error('the demo markup is missing a part the playback drives')
  }
  // The Spout and its stem wear the demo Maze's Tier accent, the way the
  // stage and the tier sections do — from the reel's own identity.
  svg.setAttribute('data-tier', reel.tier)
  // The container ships hidden (a no-JS page shows no dead box); the
  // film is mounted, so it shows.
  root.hidden = false

  /** Apply one recorded frame: the Ball's position, both Rings' turns. */
  const pose = (frame: number): void => {
    const o = frame * 4
    ball.setAttribute('cx', String(reel.frames[o]!))
    ball.setAttribute('cy', String(reel.frames[o + 1]!))
    outer.setAttribute('transform', `rotate(${degrees(reel.frames[o + 2]!)} ${maze.centre.x} ${maze.centre.y})`)
    inner.setAttribute('transform', `rotate(${degrees(reel.frames[o + 3]!)} ${maze.centre.x} ${maze.centre.y})`)
  }

  /** The solved hold's reward — halos ripple out of the hub and the hub
   * breathes, with the pulse's one maths (home-pulse.ts), the same
   * flourish the scene draws on its canvas; the rest of the cycle shows
   * the hub at rest and no halos. */
  const reward = (holdMs: number | null): void => {
    if (holdMs === null) {
      pulse.setAttribute('visibility', 'hidden')
      home.setAttribute('r', String(maze.homeRadius))
      return
    }
    pulse.setAttribute('visibility', 'visible')
    const halos = homeHalosAt(maze.homeRadius, holdMs)
    haloCircles.forEach((circle, i) => {
      const { radius, alpha } = halos[i]!
      circle.setAttribute('r', radius.toFixed(2))
      circle.setAttribute('fill-opacity', alpha.toFixed(3))
    })
    home.setAttribute('r', homeBreathedRadius(maze.homeRadius, holdMs).toFixed(2))
  }

  let raf = 0
  let elapsed = 0
  let last: number | null = null
  let visible = true
  let reduced = prefersReducedMotion()

  const render = (now: number): void => {
    if (last !== null) {
      // Clamped, so a long gap (background tab, breakpoint) advances the
      // film by at most a few frames instead of skipping the reel.
      elapsed += Math.min(now - last, 100)
    }
    last = now
    pose(demoFrameAt(reel, elapsed))
    reward(demoHoldAt(reel, elapsed))
    raf = requestAnimationFrame(render)
  }

  const stopLoop = (): void => {
    if (raf !== 0) {
      cancelAnimationFrame(raf)
      raf = 0
    }
    last = null
  }
  const startLoop = (): void => {
    if (raf === 0 && visible && !reduced) {
      raf = requestAnimationFrame(render)
    }
  }

  // Off-screen (the Gallery hides; the page is backgrounded) the loop
  // stops; coming back, it resumes where it left off.
  const observer = new IntersectionObserver((entries) => {
    visible = entries[0]?.isIntersecting ?? true
    if (visible) {
      startLoop()
    } else {
      stopLoop()
    }
  })
  observer.observe(svg)

  // Reduced motion freezes the film on its first frame; withdrawing the
  // preference starts it again (motion.ts: the named seam, so the media
  // query lives in one place).
  const offMotion = onReducedMotionChange(() => {
    reduced = prefersReducedMotion()
    if (reduced) {
      stopLoop()
      pose(0)
      reward(null)
    } else {
      startLoop()
    }
  })

  // The first pose before the loop starts, and the static one under
  // reduced motion: the Maze as the player first sees it, hub at rest.
  pose(0)
  reward(null)
  startLoop()

  return {
    stop(): void {
      stopLoop()
      observer.disconnect()
      offMotion()
    },
  }
}
