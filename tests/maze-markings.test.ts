import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, type MazeModel, type PocketModel, type Vec2 } from '../src/content/maze'
import { POCKET_ANGLE_DROP_ZONE } from '../src/content/generator'
import { playedMazes } from '../src/content/played-mazes'
import { polarPoint, wrapToPi } from '../src/session/geometry'
import { spoutTailEnd } from '../src/presentation/maze-markings'

/**
 * How the Maze's fixed parts are marked, headlessly: the play scene and
 * the Gallery's previews draw from the same module, so what is pinned
 * here is what a player reads. The Spout's tail ends on the Rim at the
 * Pocket the entry drop comes to rest at, without crossing a wall on
 * the way.
 */
const handMade = createHandmadeMaze()
const mazes: readonly MazeModel[] = [handMade, ...playedMazes().map((played) => played.maze)]

/** A point's polar place about a centre. */
const polarOf = (centre: Vec2, point: Vec2): { radius: number; angle: number } => ({
  radius: Math.hypot(point.x - centre.x, point.y - centre.y),
  angle: Math.atan2(point.y - centre.y, point.x - centre.x),
})

describe("the Spout's tail", () => {
  /** The rim Pocket clockwise of the Spout, as the tail should find it. */
  const dropPocket = (maze: MazeModel): PocketModel | undefined => {
    const spoutPolar = polarOf(maze.centre, maze.spout).angle
    const rim = maze.outer.outerWall.radius
    return maze.pockets
      .filter((pocket) => pocket.outerRadius >= rim)
      .map((pocket) => ({ pocket, turn: wrapToPi(pocket.angle - spoutPolar) }))
      .filter(({ turn }) => turn > 0)
      .sort((a, b) => a.turn - b.turn)[0]?.pocket
  }

  it('ends on the Rim, at the rim Pocket clockwise of the Spout — the drop zone', () => {
    for (const maze of mazes) {
      const end = spoutTailEnd(maze)
      const { radius, angle } = polarOf(maze.centre, end)
      expect(radius, 'on the Rim').toBeCloseTo(maze.outer.outerWall.radius, 9)
      expect(wrapToPi(angle - dropPocket(maze)!.angle), 'at the rim Pocket').toBeCloseTo(0, 9)
      // Every shipped Maze's drop zone is the generator's fixed angle.
      expect(wrapToPi(angle - POCKET_ANGLE_DROP_ZONE)).toBeCloseTo(0, 9)
    }
  })

  it('passes over a rim Pocket counter-clockwise of the Spout, where the entry drop never lands', () => {
    const clock = playedMazes().filter((played) => played.curated.tier === 'against-the-clock')
    expect(clock.length).toBe(10)
    for (const { maze } of clock) {
      const spoutPolar = polarOf(maze.centre, maze.spout).angle
      const rim = maze.outer.outerWall.radius
      const counterClockwise = maze.pockets.filter(
        (pocket) => pocket.outerRadius >= rim && wrapToPi(pocket.angle - spoutPolar) < 0,
      )
      expect(counterClockwise, 'the mirror Pocket is there to be passed over').toHaveLength(1)
      const endAngle = polarOf(maze.centre, spoutTailEnd(maze)).angle
      expect(Math.abs(wrapToPi(endAngle - counterClockwise[0]!.angle))).toBeGreaterThan(0.5)
    }
  })

  it('points down and clockwise from the Spout — the way the cup launches the Ball', () => {
    for (const maze of mazes) {
      const end = spoutTailEnd(maze)
      expect(end.x - maze.spout.x, "clockwise (to the right at 12 o'clock)").toBeGreaterThan(0)
      expect(end.y - maze.spout.y, 'down, toward the Maze').toBeGreaterThan(0)
    }
  })

  it('stays outside the Rim until it lands, so it never crosses a Wall', () => {
    for (const maze of mazes) {
      const end = spoutTailEnd(maze)
      const rim = maze.outer.outerWall.radius
      for (let step = 0; step <= 200; step++) {
        const t = step / 200
        const point = { x: maze.spout.x + (end.x - maze.spout.x) * t, y: maze.spout.y + (end.y - maze.spout.y) * t }
        expect(polarOf(maze.centre, point).radius).toBeGreaterThanOrEqual(rim - 1e-9)
      }
    }
  })

  it('hangs straight down from the Spout when no rim Pocket lies clockwise of it', () => {
    const rim = handMade.outer.outerWall.radius
    const expectHanging = (maze: MazeModel, what: string): void => {
      const end = spoutTailEnd(maze)
      expect(end.x, what).toBeCloseTo(maze.spout.x, 9)
      expect(end.y, what).toBeCloseTo(maze.centre.y - rim, 9)
    }
    expectHanging({ ...handMade, pockets: handMade.pockets.filter((pocket) => pocket.outerRadius < rim) }, 'only the hub Pocket')
    expectHanging(
      { ...handMade, pockets: [{ ...handMade.pockets[0]!, angle: -Math.PI / 2 - 0.355 }] },
      'only the mirror rim Pocket',
    )
    expectHanging({ ...handMade, pockets: [] }, 'no Pockets at all')
  })

  it("reaches the rim Pocket of the hand-made Maze, a third of a radian clockwise of 12 o'clock", () => {
    const end = spoutTailEnd(handMade)
    const expected = polarPoint(handMade.centre, handMade.outer.outerWall.radius, -Math.PI / 2 + 0.355)
    expect(end.x).toBeCloseTo(expected.x, 9)
    expect(end.y).toBeCloseTo(expected.y, 9)
  })
})
