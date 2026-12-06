import Phaser from 'phaser'
import type { MazeModel, RingId } from '../content/maze'
import type { GameSession } from '../session/game-session'
import type { SessionSnapshot } from '../session/snapshot'

const TAU = Math.PI * 2

/** Palette carried over from the placeholder shell. */
const COLOR_WALL = 0x3a4d55
const COLOR_ACCENT = 0x2dd4bf
const COLOR_GUIDE = 0x1d2b30
const COLOR_SPOUT = 0x2dd4bf

/**
 * Debug scene: draws the hand-made Maze (arc walls with Gates, the Spout
 * above the rim) and reflects the Session's snapshot. It holds no rules:
 * it forwards pointer events to the Session in stage coordinates and
 * redraws from the snapshot every frame.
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

  override update(): void {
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
    this.#drawRing(maze, 'outer', snapshot.rings.outer.angle, snapshot.activeRing)
    this.#drawRing(maze, 'inner', snapshot.rings.inner.angle, snapshot.activeRing)

    // Home at the centre.
    g.fillStyle(COLOR_ACCENT, 1)
    g.fillCircle(maze.centre.x, maze.centre.y, 10)

    this.#drawSpout(maze)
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
