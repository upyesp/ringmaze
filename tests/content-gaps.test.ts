import { describe, expect, it } from 'vitest'
import {
  MIN_GAP_UNITS,
  createHandmadeMaze,
  gateOpenings,
  wallArcs,
  type MazeModel,
  type WallModel,
} from '../src/content/maze'
import { playedMazes } from '../src/content/played-mazes'

/**
 * The minimum gap (ADR 0015): every opening in every wall of every Maze
 * spans at least MIN_GAP_UNITS at its wall's radius, so no gap is ever so
 * small a player struggles to see it. The floor came from Traps 6, whose
 * rim's only visible opening measured 4.1688 units — 4 × that, rounded
 * up, is the minimum.
 */

const wallsOf = (maze: MazeModel): readonly { readonly name: string; readonly wall: WallModel }[] => [
  { name: 'rim', wall: maze.outer.outerWall },
  { name: 'moat wall', wall: maze.outer.innerWall },
  { name: 'Transfer wall', wall: maze.inner.outerWall },
  { name: 'home wall', wall: maze.inner.innerWall },
]

const openingUnits = (wall: WallModel): readonly number[] =>
  gateOpenings(wall.gates).map((opening) => opening.span * wall.radius)

describe('the minimum gap (ADR 0015)', () => {
  it('shows every opening in every played Maze at or above the minimum', () => {
    let narrowest = { where: 'nowhere', units: Infinity }
    for (const { curated, maze } of playedMazes()) {
      for (const { name, wall } of wallsOf(maze)) {
        for (const units of openingUnits(wall)) {
          if (units < narrowest.units) {
            narrowest = { where: `${curated.tier} ${curated.number} (${curated.seed}) ${name}`, units }
          }
          expect(
            units,
            `${curated.tier} ${curated.number} (${curated.seed}) ${name}: opening ${units.toFixed(2)}u`,
          ).toBeGreaterThanOrEqual(MIN_GAP_UNITS)
        }
      }
    }
    expect(narrowest.where, 'the set-wide narrowest opening').not.toBe('nowhere')
    expect(narrowest.units).toBeGreaterThanOrEqual(MIN_GAP_UNITS)
  })

  it('shows the hand-made Maze above the minimum too', () => {
    for (const { name, wall } of wallsOf(createHandmadeMaze())) {
      for (const units of openingUnits(wall)) {
        expect(units, `${name}: opening ${units.toFixed(2)}u`).toBeGreaterThanOrEqual(MIN_GAP_UNITS)
      }
    }
  })

  it("renders Traps 6's rim as its three real openings, the merged pair among them", () => {
    const played = playedMazes().find((p) => p.curated.tier === 'traps' && p.curated.number === 6)!
    const openings = gateOpenings(played.maze.outer.outerWall.gates)
      .map((opening) => opening.span * 220)
      .sort((a, b) => a - b)
    // The Entry Gate's rim neighbour overlapped it (v1 generator): the two
    // read as one wide opening — never again as the 4.17-unit hairline the
    // old drawing rule left visible.
    expect(openings[0]).toBeCloseTo(102.8, 0)
    expect(openings[1]).toBeCloseTo(112.6, 0)
    expect(openings[2]).toBeCloseTo(221.9, 0)
  })

  it('tiles every wall exactly: its arcs and openings sum to one full turn', () => {
    for (const played of playedMazes()) {
      for (const { name, wall } of wallsOf(played.maze)) {
        const arcTurn = wallArcs(wall.gates).reduce((total, arc) => total + arc.span, 0)
        const openingTurn = gateOpenings(wall.gates).reduce((total, opening) => total + opening.span, 0)
        expect(arcTurn + openingTurn, `${played.curated.seed} ${name}`).toBeCloseTo(Math.PI * 2, 6)
      }
    }
  })

  it('draws no arc piece across an opening: what is drawn is what is open', () => {
    for (const played of playedMazes()) {
      for (const { name, wall } of wallsOf(played.maze)) {
        for (const arc of wallArcs(wall.gates)) {
          const covered = gateOpenings(wall.gates).some((opening) => {
            const into = (((arc.start - opening.start) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
            return into > 1e-9 && into < opening.span - 1e-9
          })
          expect(covered, `${played.curated.tier} ${played.curated.number} (${played.curated.seed}) ${name}`).toBe(false)
        }
      }
    }
  })
})
