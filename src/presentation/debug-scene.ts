import Phaser from 'phaser'
import type { MazeModel, RingId } from '../content/maze'
import { polarPoint } from '../session/geometry'
import type { GameSession } from '../session/game-session'
import type { SessionSnapshot } from '../session/snapshot'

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

/**
 * Debug scene: draws the hand-made Maze (arc walls with Gates, Paddles,
 * fixed Pockets, Traps, Home and the Spout) and the Ball, reflecting the
 * Session's snapshot. It holds no rules: it forwards pointer events to the
 * Session in stage coordinates and redraws from the snapshot every frame.
 */
export class DebugScene extends Phaser.Scene {
  readonly #session: GameSession
  #graphics: Phaser.GameObjects.Graphics | undefined

  constructor(session: GameSession) {
    super('debug')
    this.#session = session
  }

  create(): void {
    this.#graphics = this.add.graphics()

    this.input.on(
      Phaser.Input.Events.POINTER_DOWN,
      (pointer: Phaser.Input.Pointer) => {
        this.#session.pointerDown(this.#sample(pointer))
      },
    )
    this.input.on(
      Phaser.Input.Events.POINTER_MOVE,
      (pointer: Phaser.Input.Pointer) => {
        this.#session.pointerMove(this.#sample(pointer))
      },
    )
    this.input.on(
      Phaser.Input.Events.POINTER_UP,
      (pointer: Phaser.Input.Pointer) => {
        this.#session.pointerUp(this.#sample(pointer))
      },
    )
  }

  override update(_time: number, deltaMs: number): void {
    this.#session.tick(deltaMs)
    this.#draw(this.#session.snapshot)
  }

  /** Phaser input coordinates are already stage coordinates (game size). */
  #sample(pointer: Phaser.Input.Pointer): { x: number; y: number; timestampMs: number } {
    const event = pointer.event as PointerEvent | undefined
    return { x: pointer.x, y: pointer.y, timestampMs: event?.timeStamp ?? 0 }
  }

  #draw(snapshot: SessionSnapshot): void {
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

    this.#drawSpout(maze)
    this.#drawBall(snapshot)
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

  #drawSpout(maze: MazeModel): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    const rimTop = maze.centre.y - maze.outer.outerWall.radius
    g.lineStyle(4, COLOR_SPOUT, 1)
    g.beginPath()
    g.moveTo(maze.spout.x, maze.spout.y)
    g.lineTo(maze.spout.x, rimTop + 6)
    g.strokePath()
    g.fillStyle(COLOR_SPOUT, 1)
    g.fillCircle(maze.spout.x, maze.spout.y, 12)
  }
}
