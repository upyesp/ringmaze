import { describe, expect, it } from 'vitest'
import { createHandmadeMaze, type MazeModel, type PocketModel, type Vec2 } from '../src/content/maze'
import { POCKET_ANGLE_DROP_ZONE } from '../src/content/generator'
import { playedMazes } from '../src/content/played-mazes'
import type { Tier } from '../src/content/tiers'
import { polarPoint, wrapToPi } from '../src/session/geometry'
import {
  BLOCKER_CHECKER_CELL,
  SPOUT_TAIL_REACH,
  blockerCheckerboard,
  isBlocker,
  spoutTailEnd,
  type MarkingPolygon,
} from '../src/presentation/maze-markings'

/**
 * How the Maze's fixed parts are marked, headlessly: the play scene and
 * the Gallery's previews draw from the same module, so what is pinned
 * here is what a player reads — the Blockers are checked between their lips
 * and the Pocket is not; the Spout's tail keeps its length and takes the
 * bearing of the Blocker the entry drop comes to rest at.
 */
const handMade = createHandmadeMaze()
const mazes: readonly MazeModel[] = [handMade, ...playedMazes().map((played) => played.maze)]

/** A point's polar place about a centre. */
const polarOf = (centre: Vec2, point: Vec2): { radius: number; angle: number } => ({
  radius: Math.hypot(point.x - centre.x, point.y - centre.y),
  angle: Math.atan2(point.y - centre.y, point.x - centre.x),
})

const blockersOf = (maze: MazeModel): PocketModel[] => maze.pockets.filter((pocket) => isBlocker(maze, pocket))
const pocketOf = (maze: MazeModel): PocketModel => maze.pockets.find((pocket) => !isBlocker(maze, pocket))!

describe("the Spout's tail", () => {
  /** The Blocker clockwise of the Spout, as the tail should find it. */
  const dropBlocker = (maze: MazeModel): PocketModel => {
    const spoutPolar = polarOf(maze.centre, maze.spout).angle
    return blockersOf(maze)
      .map((blocker) => ({ blocker, turn: wrapToPi(blocker.angle - spoutPolar) }))
      .filter(({ turn }) => turn > 0)
      .sort((a, b) => a.turn - b.turn)[0]!.blocker
  }
  /** Where a Blocker's centre line meets the Rim: what the tail is aimed at. */
  const blockerOnRim = (maze: MazeModel, blocker: PocketModel): Vec2 =>
    polarPoint(maze.centre, maze.outer.outerWall.radius, blocker.angle)
  const bearing = (from: Vec2, to: Vec2): number => Math.atan2(to.y - from.y, to.x - from.x)

  it("keeps the length it had hanging straight down: the Spout's height above the Rim, plus its reach into the Rim wall", () => {
    for (const maze of mazes) {
      const end = spoutTailEnd(maze)
      const length = Math.hypot(end.x - maze.spout.x, end.y - maze.spout.y)
      expect(length, 'as long as the straight-down tail was').toBeCloseTo(
        maze.centre.y - maze.outer.outerWall.radius + SPOUT_TAIL_REACH - maze.spout.y,
        9,
      )
    }
  })

  it('takes the bearing of the Blocker clockwise of the Spout — the drop zone', () => {
    for (const maze of mazes) {
      const end = spoutTailEnd(maze)
      expect(wrapToPi(bearing(maze.spout, end) - bearing(maze.spout, blockerOnRim(maze, dropBlocker(maze))))).toBeCloseTo(0, 9)
      // Every shipped Maze's drop zone is the generator's fixed angle at
      // whole-degree precision: the files carry degrees (ADR 0020), so
      // 20.34° ships as `blocker at 20` — a third of a degree, 1.3 units at
      // the Rim, and the tail above aims at the Blocker itself either way.
      expect(Math.abs(wrapToPi(dropBlocker(maze).angle - POCKET_ANGLE_DROP_ZONE))).toBeLessThanOrEqual(
        Math.PI / 360,
      )
    }
  })

  it('aims away from the mirror Blocker counter-clockwise of the Spout, where the entry drop never lands', () => {
    const clock = playedMazes().filter((played) => played.curated.tier === 'against-the-clock')
    expect(clock.length).toBe(10)
    for (const { maze } of clock) {
      const spoutPolar = polarOf(maze.centre, maze.spout).angle
      const mirror = blockersOf(maze).filter((blocker) => wrapToPi(blocker.angle - spoutPolar) < 0)
      expect(mirror, 'the mirror Blocker is there to be aimed away from').toHaveLength(1)
      const tail = bearing(maze.spout, spoutTailEnd(maze))
      expect(Math.abs(wrapToPi(tail - bearing(maze.spout, blockerOnRim(maze, mirror[0]!))))).toBeGreaterThan(1)
    }
  })

  it('points down and clockwise from the Spout — the way the cup launches the Ball', () => {
    for (const maze of mazes) {
      const end = spoutTailEnd(maze)
      expect(end.x - maze.spout.x, "clockwise (to the right at 12 o'clock)").toBeGreaterThan(0)
      expect(end.y - maze.spout.y, 'down, toward the Maze').toBeGreaterThan(0)
    }
  })

  it('hangs straight down, into the Rim, when no Blocker lies clockwise of the Spout — the tail as it always was', () => {
    const rim = handMade.outer.outerWall.radius
    const expectHanging = (maze: MazeModel, what: string): void => {
      const end = spoutTailEnd(maze)
      expect(end.x, what).toBeCloseTo(maze.spout.x, 9)
      expect(end.y, what).toBeCloseTo(maze.centre.y - rim + SPOUT_TAIL_REACH, 9)
    }
    expectHanging({ ...handMade, pockets: [pocketOf(handMade)] }, 'only the Pocket')
    expectHanging(
      { ...handMade, pockets: [{ ...blockersOf(handMade)[0]!, angle: -Math.PI / 2 - 0.355 }] },
      'only the mirror Blocker',
    )
    expectHanging({ ...handMade, pockets: [] }, 'no Pockets at all')
  })

  it("keeps its 30 and takes the Blocker's bearing on the hand-made Maze, whose Blocker is a third of a radian clockwise of 12 o'clock", () => {
    const { centre, spout } = handMade
    const toward = polarPoint(centre, handMade.outer.outerWall.radius, -Math.PI / 2 + 0.355)
    const distance = Math.hypot(toward.x - spout.x, toward.y - spout.y)
    const end = spoutTailEnd(handMade)
    expect(end.x).toBeCloseTo(spout.x + ((toward.x - spout.x) / distance) * 30, 9)
    expect(end.y).toBeCloseTo(spout.y + ((toward.y - spout.y) / distance) * 30, 9)
  })
})

describe("a Blocker's checker", () => {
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

  it('tells the Blockers — the Pockets whose lips reach the Rim — from the one Pocket at the Hub, across the whole played set', () => {
    for (const maze of mazes) {
      const blockers = blockersOf(maze)
      expect(blockers.length, 'Blockers').toBeGreaterThan(0)
      for (const blocker of blockers) {
        expect(blocker.outerRadius, 'a Blocker reaches the Rim').toBe(maze.outer.outerWall.radius)
      }
      expect(maze.pockets.filter((pocket) => !isBlocker(maze, pocket)), 'the Pocket at the Hub').toHaveLength(1)
      expect(pocketOf(maze).outerRadius, 'the Pocket does not reach the Rim').toBeLessThan(maze.outer.outerWall.radius)
    }
    // A Maze's Pockets less the one at the Hub are all Blockers: the warm-up
    // Mazes have the one, Against the Clock adds the mirror (Traps may),
    // Dense may add the fourth Pocket's Blocker, and Ramps and Black Hole
    // hold the two.
    expect(blockersOf(handMade)).toHaveLength(1)
    const blockerBounds: Record<Tier, { min: number; max: number }> = {
      'warm-up': { min: 1, max: 1 },
      traps: { min: 1, max: 2 },
      'against-the-clock': { min: 2, max: 2 },
      dense: { min: 2, max: 3 },
      ramps: { min: 2, max: 2 },
      'black-hole': { min: 2, max: 2 },
    }
    for (const played of playedMazes()) {
      const blockers = blockersOf(played.maze).length
      const { min, max } = blockerBounds[played.curated.tier]
      expect(blockers, `${played.curated.tier}`).toBeGreaterThanOrEqual(min)
      expect(blockers, `${played.curated.tier}`).toBeLessThanOrEqual(max)
    }
  })

  it('fills only what lies in the wedge: between the root and the tip, between the lips', () => {
    for (const maze of mazes) {
      for (const blocker of blockersOf(maze)) {
        for (const cell of blockerCheckerboard(maze.centre, blocker)) {
          for (const point of cell) {
            const { radius, angle } = polarOf(maze.centre, point)
            expect(radius).toBeGreaterThanOrEqual(blocker.innerRadius - 1e-6)
            expect(radius).toBeLessThanOrEqual(blocker.outerRadius + 1e-6)
            expect(Math.abs(wrapToPi(angle - blocker.angle))).toBeLessThanOrEqual(blocker.halfAngle + 1e-6)
          }
        }
      }
    }
  })

  it('cuts each cell exactly on a boundary: every vertex is a cell corner, on an arc, or on a lip', () => {
    for (const maze of mazes) {
      for (const blocker of blockersOf(maze)) {
        const root = polarPoint(maze.centre, blocker.innerRadius, blocker.angle)
        // Cell corners sit half a cell off the root, on either axis.
        const onGrid = (value: number, from: number): boolean => {
          const offset = (value - from) / BLOCKER_CHECKER_CELL - 0.5
          return Math.abs(offset - Math.round(offset)) < 1e-6
        }
        for (const cell of blockerCheckerboard(maze.centre, blocker)) {
          for (const point of cell) {
            const { radius, angle } = polarOf(maze.centre, point)
            const onArc = Math.abs(radius - blocker.innerRadius) < 1e-6 || Math.abs(radius - blocker.outerRadius) < 1e-6
            const onLip = Math.abs(Math.abs(wrapToPi(angle - blocker.angle)) - blocker.halfAngle) < 1e-6
            const corner = onGrid(point.x, root.x) && onGrid(point.y, root.y)
            expect(onArc || onLip || corner, `vertex (${point.x}, ${point.y})`).toBe(true)
          }
        }
      }
    }
  })

  it('alternates: no two filled cells overlap, and together they cover about half the wedge', () => {
    for (const maze of mazes) {
      for (const blocker of blockersOf(maze)) {
        const cells = blockerCheckerboard(maze.centre, blocker)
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
        const wedge = blocker.halfAngle * (blocker.outerRadius ** 2 - blocker.innerRadius ** 2)
        const filled = cells.reduce((sum, cell) => sum + Math.abs(twiceArea(cell)) / 2, 0)
        expect(filled / wedge).toBeGreaterThan(0.4)
        expect(filled / wedge).toBeLessThan(0.6)
      }
    }
  })

  it('phases the grid so the root — the middle of the wedge’s inner edge — is the centre of one filled cell, never a corner', () => {
    for (const maze of mazes) {
      for (const blocker of blockersOf(maze)) {
        const root = polarPoint(maze.centre, blocker.innerRadius, blocker.angle)
        // Within half a pixel: the arc a cell is clipped along is drawn as its chord.
        const touching = blockerCheckerboard(maze.centre, blocker).filter((cell) => outlineDistance(root, cell) < 0.5)
        expect(touching, 'filled cells meeting the root').toHaveLength(1)
      }
    }
  })

  it('draws cells BLOCKER_CHECKER_CELL square before the wedge clips them: none larger, some whole', () => {
    for (const maze of mazes) {
      for (const blocker of blockersOf(maze)) {
        const cells = blockerCheckerboard(maze.centre, blocker)
        let whole = 0
        for (const cell of cells) {
          expect(extent(cell, 'x')).toBeLessThanOrEqual(BLOCKER_CHECKER_CELL + 1e-6)
          expect(extent(cell, 'y')).toBeLessThanOrEqual(BLOCKER_CHECKER_CELL + 1e-6)
          if (cell.length === 4 && Math.abs(extent(cell, 'x') - BLOCKER_CHECKER_CELL) < 1e-6 && Math.abs(extent(cell, 'y') - BLOCKER_CHECKER_CELL) < 1e-6) {
            whole++
          }
        }
        expect(whole, 'cells wholly inside the wedge').toBeGreaterThan(0)
      }
    }
  })

  it('scales the grid to a caller’s cell: a finer cell yields more, smaller cells — the editor button’s miniature checker', () => {
    for (const blocker of blockersOf(handMade)) {
      const fine = 4
      const fineCells = blockerCheckerboard(handMade.centre, blocker, fine)
      expect(fineCells.length).toBeGreaterThan(blockerCheckerboard(handMade.centre, blocker).length)
      for (const cell of fineCells) {
        expect(extent(cell, 'x')).toBeLessThanOrEqual(fine + 1e-6)
        expect(extent(cell, 'y')).toBeLessThanOrEqual(fine + 1e-6)
      }
    }
  })

  it('checks the hand-made Maze’s Blocker with 28 cells', () => {
    expect(blockerCheckerboard(handMade.centre, blockersOf(handMade)[0]!)).toHaveLength(28)
  })
})
