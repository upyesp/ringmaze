import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, type MazeModel, type PocketModel, type Vec2 } from '../src/content/maze'
import { POCKET_ANGLE_DROP_ZONE } from '../src/content/generator'
import { playedMazes } from '../src/content/played-mazes'
import { polarPoint, wrapToPi } from '../src/session/geometry'
import {
  COVE_CHECKER_CELL,
  coveCheckerboard,
  isCove,
  spoutTailEnd,
  type MarkingPolygon,
} from '../src/presentation/maze-markings'

/**
 * How the Maze's fixed parts are marked, headlessly: the play scene and
 * the Gallery's previews draw from the same module, so what is pinned
 * here is what a player reads — the Coves are checked between their lips
 * and the Pocket is not; the Spout's tail keeps its length and takes the
 * bearing of the Cove the entry drop comes to rest at.
 */
const handMade = createHandmadeMaze()
const mazes: readonly MazeModel[] = [handMade, ...playedMazes().map((played) => played.maze)]

/** A point's polar place about a centre. */
const polarOf = (centre: Vec2, point: Vec2): { radius: number; angle: number } => ({
  radius: Math.hypot(point.x - centre.x, point.y - centre.y),
  angle: Math.atan2(point.y - centre.y, point.x - centre.x),
})

const covesOf = (maze: MazeModel): PocketModel[] => maze.pockets.filter((pocket) => isCove(maze, pocket))
const pocketOf = (maze: MazeModel): PocketModel => maze.pockets.find((pocket) => !isCove(maze, pocket))!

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

describe("a Cove's checker", () => {
  /** Twice a polygon's signed area, by the shoelace formula. */
  const twiceArea = (cell: MarkingPolygon): number =>
    cell.reduce((sum, a, k) => {
      const b = cell[(k + 1) % cell.length]!
      return sum + a.x * b.y - b.x * a.y
    }, 0)
  const extent = (cell: MarkingPolygon, axis: 'x' | 'y'): number =>
    Math.max(...cell.map((point) => point[axis])) - Math.min(...cell.map((point) => point[axis]))
  /** How far a point is from a cell's outline. */
  const outlineDistance = (point: Vec2, cell: MarkingPolygon): number => {
    let nearest = Infinity
    for (let k = 0; k < cell.length; k++) {
      const a = cell[k]!
      const b = cell[(k + 1) % cell.length]!
      const dx = b.x - a.x
      const dy = b.y - a.y
      const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)))
      nearest = Math.min(nearest, Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t)))
    }
    return nearest
  }

  it('tells the Coves — the Pockets whose lips reach the Rim — from the one Pocket at the Hub, across the whole played set', () => {
    for (const maze of mazes) {
      const coves = covesOf(maze)
      expect(coves.length, 'Coves').toBeGreaterThan(0)
      for (const cove of coves) {
        expect(cove.outerRadius, 'a Cove reaches the Rim').toBe(maze.outer.outerWall.radius)
      }
      expect(maze.pockets.filter((pocket) => !isCove(maze, pocket)), 'the Pocket at the Hub').toHaveLength(1)
      expect(pocketOf(maze).outerRadius, 'the Pocket does not reach the Rim').toBeLessThan(maze.outer.outerWall.radius)
    }
    // A Maze's Pockets less the one at the Hub are all Coves: the warm-up
    // Mazes have the one, Against the Clock adds the mirror, Traps may.
    expect(covesOf(handMade)).toHaveLength(1)
    for (const played of playedMazes()) {
      const coves = covesOf(played.maze).length
      const { min, max } = played.curated.tier === 'warm-up' ? { min: 1, max: 1 } : played.curated.tier === 'traps' ? { min: 1, max: 2 } : { min: 2, max: 2 }
      expect(coves, `${played.curated.tier}`).toBeGreaterThanOrEqual(min)
      expect(coves, `${played.curated.tier}`).toBeLessThanOrEqual(max)
    }
  })

  it('fills only what lies in the wedge: between the root and the tip, between the lips', () => {
    for (const maze of mazes) {
      for (const cove of covesOf(maze)) {
        for (const cell of coveCheckerboard(maze.centre, cove)) {
          for (const point of cell) {
            const { radius, angle } = polarOf(maze.centre, point)
            expect(radius).toBeGreaterThanOrEqual(cove.innerRadius - 1e-6)
            expect(radius).toBeLessThanOrEqual(cove.outerRadius + 1e-6)
            expect(Math.abs(wrapToPi(angle - cove.angle))).toBeLessThanOrEqual(cove.halfAngle + 1e-6)
          }
        }
      }
    }
  })

  it('cuts each cell exactly on a boundary: every vertex is a cell corner, on an arc, or on a lip', () => {
    for (const maze of mazes) {
      for (const cove of covesOf(maze)) {
        const root = polarPoint(maze.centre, cove.innerRadius, cove.angle)
        // Cell corners sit half a cell off the root, on either axis.
        const onGrid = (value: number, from: number): boolean => {
          const offset = (value - from) / COVE_CHECKER_CELL - 0.5
          return Math.abs(offset - Math.round(offset)) < 1e-6
        }
        for (const cell of coveCheckerboard(maze.centre, cove)) {
          for (const point of cell) {
            const { radius, angle } = polarOf(maze.centre, point)
            const onArc = Math.abs(radius - cove.innerRadius) < 1e-6 || Math.abs(radius - cove.outerRadius) < 1e-6
            const onLip = Math.abs(Math.abs(wrapToPi(angle - cove.angle)) - cove.halfAngle) < 1e-6
            const corner = onGrid(point.x, root.x) && onGrid(point.y, root.y)
            expect(onArc || onLip || corner, `vertex (${point.x}, ${point.y})`).toBe(true)
          }
        }
      }
    }
  })

  it('alternates: no two filled cells overlap, and together they cover about half the wedge', () => {
    for (const maze of mazes) {
      for (const cove of covesOf(maze)) {
        const cells = coveCheckerboard(maze.centre, cove)
        // Distinct cells are distinct squares before the clipping, so no two of their boxes overlap.
        const boxes = cells.map((cell) => ({
          minX: Math.min(...cell.map((p) => p.x)),
          maxX: Math.max(...cell.map((p) => p.x)),
          minY: Math.min(...cell.map((p) => p.y)),
          maxY: Math.max(...cell.map((p) => p.y)),
        }))
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i]!
            const b = boxes[j]!
            const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)
            const overlapY = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY)
            expect(overlapX > 1e-6 && overlapY > 1e-6, 'two filled cells overlap').toBe(false)
          }
        }
        const wedge = cove.halfAngle * (cove.outerRadius ** 2 - cove.innerRadius ** 2)
        const filled = cells.reduce((sum, cell) => sum + Math.abs(twiceArea(cell)) / 2, 0)
        expect(filled / wedge).toBeGreaterThan(0.4)
        expect(filled / wedge).toBeLessThan(0.6)
      }
    }
  })

  it('phases the grid so the root — the middle of the wedge’s inner edge — is the centre of one filled cell, never a corner', () => {
    for (const maze of mazes) {
      for (const cove of covesOf(maze)) {
        const root = polarPoint(maze.centre, cove.innerRadius, cove.angle)
        // Within half a pixel: the arc a cell is clipped along is drawn as its chord.
        const touching = coveCheckerboard(maze.centre, cove).filter((cell) => outlineDistance(root, cell) < 0.5)
        expect(touching, 'filled cells meeting the root').toHaveLength(1)
      }
    }
  })

  it('draws cells COVE_CHECKER_CELL square before the wedge clips them: none larger, some whole', () => {
    for (const maze of mazes) {
      for (const cove of covesOf(maze)) {
        const cells = coveCheckerboard(maze.centre, cove)
        let whole = 0
        for (const cell of cells) {
          expect(extent(cell, 'x')).toBeLessThanOrEqual(COVE_CHECKER_CELL + 1e-6)
          expect(extent(cell, 'y')).toBeLessThanOrEqual(COVE_CHECKER_CELL + 1e-6)
          if (cell.length === 4 && Math.abs(extent(cell, 'x') - COVE_CHECKER_CELL) < 1e-6 && Math.abs(extent(cell, 'y') - COVE_CHECKER_CELL) < 1e-6) {
            whole++
          }
        }
        expect(whole, 'cells wholly inside the wedge').toBeGreaterThan(0)
      }
    }
  })

  it('checks the hand-made Maze’s Cove with 28 cells', () => {
    expect(coveCheckerboard(handMade.centre, covesOf(handMade)[0]!)).toHaveLength(28)
  })
})
