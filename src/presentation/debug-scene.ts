import Phaser from 'phaser'
import type { MazeModel, RingId } from '../content/maze'
import { polarPoint } from '../session/geometry'
import { HINTS_PER_ATTEMPT, SPOUT_HIT_RADIUS } from '../session/game-session'
import type { RingMazeApp } from '../session/app'
import type { GameSession } from '../session/game-session'
import type { SessionSnapshot } from '../session/snapshot'
import { STAGE_WIDTH } from '../session/stage'

const TAU = Math.PI * 2

/** Palette carried over from the placeholder shell, plus the physics cues. */
const COLOR_WALL = 0x3a4d55
const COLOR_ACCENT = 0x2dd4bf
const COLOR_GUIDE = 0x1d2b30
const COLOR_SPOUT = 0x2dd4bf
const COLOR_PADDLE = 0x7dd3fc
const COLOR_POCKET = 0xfbbf24
const COLOR_TRAP = 0xef4444
const COLOR_BALL = 0xf8fafc
const COLOR_HOME = 0x22c55e
/** The Spout's pulse: period and amplitude of the breathing radius. */
const SPOUT_PULSE_PERIOD_MS = 1100
const SPOUT_PULSE_AMPLITUDE = 3

/** HUD and results text colours, matching the shell palette. */
const CSS_HUD = '#9fb3ba'
const CSS_ACCENT = '#2dd4bf'
const CSS_FAIL = '#ef4444'
/** The results Stars' reveal: one Star appears every so many ms. */
const STAR_REVEAL_MS = 350
const STAR_COLOR_EARNED = '#fbbf24'

/** The HUD's back button (spec: "HUD — Solve Time, back button"), in
 * stage units. Top-left corner: outside the rim, so it can never be
 * mistaken for play-area input; the hit rect is generous for a thumb. */
const BACK_RECT = { x: 0, y: 0, width: 150, height: 64 }
/** The results summary's three buttons (spec: "Results — Next, Replay
 * and Gallery"), one row under the summary text. Next sits first: the
 * common path after a solve. Gallery hides while no next Maze exists. */
const NEXT_RECT = { x: 40, y: 726, width: 150, height: 64 }
const REPLAY_RECT = { x: 206, y: 726, width: 150, height: 64 }
const GALLERY_RECT = { x: 372, y: 726, width: 150, height: 64 }
/**
 * Debug scene: draws the open Attempt's Maze (arc walls with Gates, Paddles,
 * fixed Pockets, Traps, Home and the Spout) and the Ball, reflecting the
 * Session's snapshot. It holds no rules: it forwards pointer events to the
 * Session in stage coordinates and redraws from the snapshot every frame;
 * the gallery's screens and the results' navigation are the app's — this
 * scene only calls it (back → Gallery, Next → the following Maze).
 */
export class DebugScene extends Phaser.Scene {
  readonly #app: RingMazeApp
  #graphics: Phaser.GameObjects.Graphics | undefined
  #solveTimeText: Phaser.GameObjects.Text | undefined
  #timerText: Phaser.GameObjects.Text | undefined
  #starPaceText: Phaser.GameObjects.Text | undefined
  #backText: Phaser.GameObjects.Text | undefined
  #resultStarsText: Phaser.GameObjects.Text | undefined
  #resultTitleText: Phaser.GameObjects.Text | undefined
  #resultDetailText: Phaser.GameObjects.Text | undefined
  #resultBestText: Phaser.GameObjects.Text | undefined
  #nextText: Phaser.GameObjects.Text | undefined
  #replayText: Phaser.GameObjects.Text | undefined
  #galleryText: Phaser.GameObjects.Text | undefined
  #failText: Phaser.GameObjects.Text | undefined
  /** The scene time (ms) the Attempt was seen solving: the Stars
   * animation's start. Null while no solve is on screen. */
  #solvedAtMs: number | null = null
  /** The Attempt this scene last drew: a new one resets the animation
   * clock (Next and Replay open fresh Attempts). */
  #drawnSession: GameSession | null = null
  /** True between a pointer-down on a HUD button and its pointer-up: the
   * events in between are the button's, not the Maze's. */
  #buttonPointerActive = false

  constructor(app: RingMazeApp) {
    super('debug')
    this.#app = app
  }

  create(): void {
    this.#graphics = this.add.graphics()
    const textStyle = { fontFamily: 'system-ui, sans-serif', fontSize: '28px', color: CSS_HUD }
    this.#solveTimeText = this.add
      .text(STAGE_WIDTH - 16, 16, '', { ...textStyle, color: CSS_ACCENT })
      .setOrigin(1, 0)
    this.#timerText = this.add
      .text(STAGE_WIDTH - 16, 96, '', { ...textStyle, color: CSS_FAIL })
      .setOrigin(1, 0)
    this.#starPaceText = this.add
      .text(STAGE_WIDTH - 16, 56, '', { ...textStyle, color: STAR_COLOR_EARNED })
      .setOrigin(1, 0)
    this.#backText = this.add.text(BACK_RECT.x + 16, BACK_RECT.y + 14, '← Back', textStyle)
    this.#resultStarsText = this.add
      .text(STAGE_WIDTH / 2, 548, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '56px',
        color: STAR_COLOR_EARNED,
      })
      .setOrigin(0.5)
    this.#resultTitleText = this.add
      .text(STAGE_WIDTH / 2, 620, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '48px',
        color: CSS_ACCENT,
      })
      .setOrigin(0.5)
    this.#resultDetailText = this.add
      .text(STAGE_WIDTH / 2, 676, '', textStyle)
      .setOrigin(0.5)
    this.#resultBestText = this.add
      .text(STAGE_WIDTH / 2, 706, '', { ...textStyle, color: CSS_ACCENT })
      .setOrigin(0.5)
    this.#replayText = this.add
      .text(REPLAY_RECT.x + REPLAY_RECT.width / 2, REPLAY_RECT.y + 14, 'Replay', textStyle)
      .setOrigin(0.5, 0)
    this.#nextText = this.add
      .text(NEXT_RECT.x + NEXT_RECT.width / 2, NEXT_RECT.y + 14, 'Next', textStyle)
      .setOrigin(0.5, 0)
    this.#galleryText = this.add
      .text(GALLERY_RECT.x + GALLERY_RECT.width / 2, GALLERY_RECT.y + 14, 'Gallery', textStyle)
      .setOrigin(0.5, 0)
    this.#failText = this.add
      .text(STAGE_WIDTH / 2, 640, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '44px',
        color: CSS_FAIL,
      })
      .setOrigin(0.5)

    this.input.on(
      Phaser.Input.Events.POINTER_DOWN,
      (pointer: Phaser.Input.Pointer) => {
        const session = this.#app.session
        if (session === null) {
          return
        }
        const sample = this.#sample(pointer)
        const button = this.#buttonAt(sample.x, sample.y)
        if (button !== null) {
          // The HUD button owns this gesture: navigate (or replay) on the
          // press and keep the Maze from reading the drag.
          this.#buttonPointerActive = true
          if (button === 'back' || button === 'gallery') {
            this.#app.toGallery()
          } else if (button === 'next') {
            this.#app.next()
          } else {
            session.restart()
          }
          return
        }
        session.pointerDown(sample)
      },
    )
    this.input.on(
      Phaser.Input.Events.POINTER_MOVE,
      (pointer: Phaser.Input.Pointer) => {
        if (this.#buttonPointerActive || this.#app.session === null) {
          return
        }
        this.#app.session!.pointerMove(this.#sample(pointer))
      },
    )
    this.input.on(
      Phaser.Input.Events.POINTER_UP,
      (pointer: Phaser.Input.Pointer) => {
        const wasButton = this.#buttonPointerActive
        this.#buttonPointerActive = false
        const session = this.#app.session
        if (wasButton || session === null) {
          return
        }
        session.pointerUp(this.#sample(pointer))
      },
    )
  }

  /** A live button at the point, if any: 'back', or one of the results' three. */
  #buttonAt(x: number, y: number): 'back' | 'next' | 'replay' | 'gallery' | null {
    const inRect = (rect: { x: number; y: number; width: number; height: number }): boolean =>
      x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height
    if (inRect(BACK_RECT)) {
      return 'back'
    }
    const snapshot = this.#app.session?.snapshot
    if (snapshot?.phase !== 'results' || snapshot.result !== 'solved') {
      return null
    }
    if (inRect(NEXT_RECT) && this.#app.nextIndex() !== null) {
      return 'next'
    }
    if (inRect(REPLAY_RECT)) {
      return 'replay'
    }
    if (inRect(GALLERY_RECT)) {
      return 'gallery'
    }
    return null
  }

  override update(time: number, deltaMs: number): void {
    const session = this.#app.session
    if (session !== this.#drawnSession) {
      // A fresh Attempt (opened, Next-ed or replayed): its solve, if any,
      // animates from zero.
      this.#drawnSession = session
      this.#solvedAtMs = null
    }
    if (session === null) {
      // The Gallery is showing (the DOM screen covers the canvas).
      this.#graphics?.clear()
      return
    }
    session.tick(deltaMs)
    const snapshot = session.snapshot
    // The Stars animation starts the moment a solve appears on screen.
    if (snapshot.phase === 'results' && snapshot.result === 'solved') {
      this.#solvedAtMs ??= time
    } else {
      this.#solvedAtMs = null
    }
    this.#draw(snapshot, time)
  }

  /** Phaser input coordinates are already stage coordinates (game size). */
  #sample(pointer: Phaser.Input.Pointer): { x: number; y: number; timestampMs: number } {
    const event = pointer.event as PointerEvent | undefined
    return { x: pointer.x, y: pointer.y, timestampMs: event?.timeStamp ?? 0 }
  }

  #draw(snapshot: SessionSnapshot, timeMs: number): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    const maze = snapshot.maze
    g.clear()

    this.#drawHitAreaGuides(maze)
    this.#drawTraps(snapshot)
    this.#drawPockets(maze)
    this.#drawRing(maze, 'outer', snapshot.rings.outer.angle, snapshot.activeRing)
    this.#drawRing(maze, 'inner', snapshot.rings.inner.angle, snapshot.activeRing)

    // Home at the centre: the fixed hub post the Ball rests on.
    g.fillStyle(COLOR_HOME, 1)
    g.fillCircle(maze.centre.x, maze.centre.y, maze.homeRadius)

    this.#drawSpout(snapshot, timeMs)
    this.#drawBall(snapshot)
    this.#drawHud(snapshot, timeMs)
  }

  /**
   * Minimal HUD and results (spec: "HUD — Solve Time, live star-pace,
   * back button", "Results — animated Stars, Solve Time and Rotation
   * against Pars, Hints used, best markers, Replay"), read from the
   * snapshot, no rules here. The fail animation is the red pulse; the
   * restart itself is the Session's, one simulated second after the Trap.
   */
  #drawHud(snapshot: SessionSnapshot, timeMs: number): void {
    this.#drawButton(this.#backText, BACK_RECT)
    this.#solveTimeText?.setText(`Solve ${(snapshot.solveTimeMs / 1000).toFixed(1)} s`)
    // The Timer countdown, only for Mazes whose Maze data hasTimer
    // (snapshot.timerRemainingMs is null otherwise, so the text stays
    // hidden for Warm-Up and Traps). It shows the full duration before
    // the release — time before release is uncounted — then counts down
    // with the Attempt's fixed ticks; the scene reads the snapshot, the
    // Session owns the clock (spec: "HUD — Timer countdown when the Maze
    // has one").
    const timerRemainingMs = snapshot.timerRemainingMs
    this.#timerText?.setVisible(timerRemainingMs !== null)
    if (timerRemainingMs !== null) {
      this.#timerText?.setText(`Timer ${(Math.max(0, timerRemainingMs) / 1000).toFixed(1)} s`)
    }
    // The live star-pace: what the Attempt would earn right now. Hidden
    // once a failed Attempt has ended (nothing left to earn).
    const paceVisible = snapshot.starPace !== null && !(snapshot.phase === 'results' && snapshot.result === 'failed')
    this.#starPaceText?.setVisible(paceVisible)
    if (paceVisible) {
      this.#starPaceText?.setText(`★ pace ${snapshot.starPace}`)
    }

    const solved = snapshot.phase === 'results' && snapshot.result === 'solved'
    const failed = snapshot.phase === 'results' && snapshot.result === 'failed'
    this.#resultStarsText?.setVisible(solved)
    this.#resultTitleText?.setVisible(solved)
    this.#resultDetailText?.setVisible(solved)
    this.#resultBestText?.setVisible(solved)
    this.#replayText?.setVisible(solved)
    this.#galleryText?.setVisible(solved)
    this.#nextText?.setVisible(solved && this.#app.nextIndex() !== null)
    this.#failText?.setVisible(failed)
    if (solved) {
      this.#drawButton(this.#replayText, REPLAY_RECT)
      this.#drawButton(this.#galleryText, GALLERY_RECT)
      if (this.#app.nextIndex() !== null) {
        this.#drawButton(this.#nextText, NEXT_RECT)
      }
      // The Stars, revealed one by one (a replay of the reveal resets the
      // animation clock, so a fresh solve always animates from zero).
      const stars = snapshot.stars ?? 0
      const shown = this.#solvedAtMs === null ? 0 : Math.min(stars, Math.floor((timeMs - this.#solvedAtMs) / STAR_REVEAL_MS) + 1)
      this.#resultStarsText?.setText(
        '★'.repeat(shown) + '☆'.repeat(Math.max(0, 3 - shown)),
      )
      this.#resultTitleText?.setText('Solved!')
      const degrees = Math.round((snapshot.rotation * 180) / Math.PI)
      const pars = snapshot.pars
      const parDegrees = pars === null ? '?' : Math.round((pars.rotationPar * 180) / Math.PI)
      const parSeconds = pars === null ? '?' : (pars.solveTimeParMs / 1000).toFixed(1)
      const hintsUsed = HINTS_PER_ATTEMPT - snapshot.hintsRemaining
      this.#resultDetailText?.setText(
        `Solve ${(snapshot.solveTimeMs / 1000).toFixed(1)} / ${parSeconds} s — Rotation ${degrees}° / ${parDegrees}° — Hints ${hintsUsed}`,
      )
      // Best markers, from the snapshot's never-regressing bests.
      const bestTime = snapshot.bestSolveTimeMs === null ? '—' : `${(snapshot.bestSolveTimeMs / 1000).toFixed(1)} s`
      this.#resultBestText?.setText(`Best ★ ${snapshot.bestStars ?? '—'} · ${bestTime}`)
    }
    if (failed) {
      // The fail animation: a red pulse for the second the Session gives
      // before the same Maze restarts from the Spout.
      const pulse = 0.55 + 0.45 * Math.sin((timeMs / 160) * Math.PI * 2)
      this.#failText?.setText('Swallowed!').setAlpha(pulse)
    }
  }

  /** A thin box around a HUD button's hit rect, plus its label. */
  #drawButton(label: Phaser.GameObjects.Text | undefined, rect: typeof BACK_RECT): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    g.lineStyle(2, COLOR_ACCENT, 0.7)
    g.strokeRect(rect.x + 8, rect.y + 8, rect.width - 16, rect.height - 16)
    label?.setAlpha(1)
  }

  /** Pockets are fixed: two radial lips at absolute angles, outside any Ring. */
  #drawPockets(maze: MazeModel): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    g.lineStyle(4, COLOR_POCKET, 1)
    for (const pocket of maze.pockets) {
      for (const side of [-1, 1] as const) {
        const angle = pocket.angle + side * pocket.halfAngle
        const inner = polarPoint(maze.centre, pocket.innerRadius, angle)
        const outer = polarPoint(maze.centre, pocket.outerRadius, angle)
        g.beginPath()
        g.moveTo(inner.x, inner.y)
        g.lineTo(outer.x, outer.y)
        g.strokePath()
      }
    }
  }

  /** Traps are annular sectors fixed to a Ring: they turn with it. */
  #drawTraps(snapshot: SessionSnapshot): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    const maze = snapshot.maze
    for (const ring of ['outer', 'inner'] as const) {
      const ringAngle = snapshot.rings[ring].angle
      for (const trap of maze[ring].traps) {
        const start = trap.angle - trap.halfAngle + ringAngle
        const end = trap.angle + trap.halfAngle + ringAngle
        g.fillStyle(COLOR_TRAP, 0.35)
        g.beginPath()
        g.arc(maze.centre.x, maze.centre.y, trap.outerRadius, start, end)
        g.arc(maze.centre.x, maze.centre.y, trap.innerRadius, end, start, true)
        g.closePath()
        g.fillPath()
        g.lineStyle(2, COLOR_TRAP, 0.9)
        g.beginPath()
        g.arc(maze.centre.x, maze.centre.y, (trap.innerRadius + trap.outerRadius) / 2, start, end)
        g.strokePath()
      }
    }
  }

  /** The Ball, coloured by its state, drawn last so it sits on top. */
  #drawBall(snapshot: SessionSnapshot): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    const ball = snapshot.ball
    const color = ball.state === 'home' ? COLOR_HOME : ball.state === 'trapped' ? COLOR_TRAP : COLOR_BALL
    g.fillStyle(color, ball.state === 'trapped' ? 0.4 : 1)
    g.fillCircle(ball.x, ball.y, ball.radius)
    g.lineStyle(1.5, 0x0b1317, 0.9)
    g.strokeCircle(ball.x, ball.y, ball.radius)
  }

  /** Faint circles marking the hit-area thresholds in stage units. */
  #drawHitAreaGuides(maze: MazeModel): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    g.lineStyle(1, COLOR_GUIDE, 1)
    g.strokeCircle(maze.centre.x, maze.centre.y, maze.inner.outerWall.radius)
    g.strokeCircle(maze.centre.x, maze.centre.y, maze.outer.outerWall.radius)
    // The Spout's generous tap target (spec: "a generous tap target around
    // the Spout and Ball"), drawn so it can be checked by hand.
    g.lineStyle(1, COLOR_GUIDE, 1)
    g.strokeCircle(maze.spout.x, maze.spout.y, SPOUT_HIT_RADIUS)
  }

  #drawRing(maze: MazeModel, ring: RingId, angle: number, activeRing: RingId | null): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    const ringModel = maze[ring]
    const color = activeRing === ring ? COLOR_ACCENT : COLOR_WALL
    this.#drawWall(maze.centre, ringModel.outerWall, angle, 5, color)
    this.#drawWall(maze.centre, ringModel.innerWall, angle, 5, color)
    for (const paddle of ringModel.paddles) {
      const inner = polarPoint(maze.centre, paddle.innerRadius, paddle.angle + angle)
      const outer = polarPoint(maze.centre, paddle.outerRadius, paddle.angle + angle)
      g.lineStyle(5, COLOR_PADDLE, 0.9)
      g.beginPath()
      g.moveTo(inner.x, inner.y)
      g.lineTo(outer.x, outer.y)
      g.strokePath()
    }
  }

  /** A wall is a full circle with its Gates cut out as arc gaps. */
  #drawWall(
    centre: { x: number; y: number },
    wall: { radius: number; gates: readonly { angle: number; halfAngle: number }[] },
    ringAngle: number,
    lineWidth: number,
    color: number,
  ): void {
    const g = this.#graphics
    if (g === undefined || wall.gates.length === 0) {
      return
    }
    const gates = [...wall.gates].sort((a, b) => a.angle - b.angle)
    g.lineStyle(lineWidth, color, 1)
    for (let i = 0; i < gates.length; i++) {
      const current = gates[i]
      if (current === undefined) {
        continue
      }
      const next = gates[(i + 1) % gates.length] ?? current
      const start = current.angle + current.halfAngle + ringAngle
      let end = next.angle - next.halfAngle + ringAngle
      if (end <= start) {
        end += TAU
      }
      g.beginPath()
      g.arc(centre.x, centre.y, wall.radius, start, end)
      g.strokePath()
    }
  }

  /**
   * The Spout, breathing while it is ready: the Ball is waiting and an
   * Entry Gate sits beneath it (snapshot.spoutReady), so a tap will
   * release. Readiness and phase come from the snapshot; the scene owns
   * only the animation (spec: "Spout ready signal"). A ready-looking but
   * steady Spout is drawn once the Ball is running or the gate is away.
   */
  #drawSpout(snapshot: SessionSnapshot, timeMs: number): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    const { spout } = snapshot.maze
    const pulsing = snapshot.phase === 'ready' && snapshot.spoutReady
    const breathing = pulsing
      ? Math.sin((timeMs / SPOUT_PULSE_PERIOD_MS) * Math.PI * 2)
      : 0
    const radius = 12 + (pulsing ? SPOUT_PULSE_AMPLITUDE * (breathing + 1) * 0.5 : 0)
    g.lineStyle(4, COLOR_SPOUT, 1)
    g.beginPath()
    g.moveTo(spout.x, spout.y)
    g.lineTo(spout.x, snapshot.maze.centre.y - snapshot.maze.outer.outerWall.radius + 6)
    g.strokePath()
    g.fillStyle(COLOR_SPOUT, pulsing ? 0.75 + 0.25 * breathing : 0.85)
    g.fillCircle(spout.x, spout.y, radius)
    g.lineStyle(1.5, COLOR_SPOUT, 0.9)
    g.strokeCircle(spout.x, spout.y, radius)
  }
}
