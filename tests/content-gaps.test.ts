import { describe, expect, it } from 'vitest'
import {
  GAP_SIZE_MAX_UNITS,
  GAP_SIZE_MIN_UNITS,
  MIN_GAP_UNITS,
  RIM_GAP_SIZE_MAX_UNITS,
  RIM_GAP_SIZE_MIN_UNITS,
  createHandmadeMaze,
  gateOpenings,
  wallArcs,
  type MazeModel,
  type WallModel,
} from '../src/content/maze'
import { playedMazes } from '../src/content/played-mazes'

/**
 * The gap sizes (ADR 0015, amended 2026-12-10). Each wall's Gates are
 * cut at a small fixed band, so gaps no longer grow with their ring:
 * the home wall carries the reference size (36.4–44.8 units), the rim
 * Gates the entry drop's clean-crossing floor (79.2–88 units), and the moat
 * wall and its Transfer Gates version 1's coupled ranges (one passage
 * whose per-Gate variance the aligned drop needs). Beneath them all,
 * MIN_GAP_UNITS stays the floor: every opening — a Gate or several
 * overlapping Gates merged — must span at least 16.68 units at its
 * wall's radius, so no gap is ever so small a player struggles to see
 * it. The floor's size comes from Traps 6: its rim's only visible
 * opening once measured 4.1688 units (a rendering hairline), and
 * 4 × that, rounded up, is the minimum.
 */

const wallsOf = (maze: MazeModel): readonly { readonly name: string; readonly wall: WallModel }[] => [
  { name: 'rim', wall: maze.outer.outerWall },
  { name: 'moat wall', wall: maze.outer.innerWall },
  { name: 'Transfer wall', wall: maze.inner.outerWall },
  { name: 'home wall', wall: maze.inner.innerWall },
]

const openingUnits = (wall: WallModel): readonly number[] =>
  gateOpenings(wall.gates).map((opening) => opening.span * wall.radius)

const gateUnits = (wall: WallModel): readonly number[] =>
  wall.gates.map((gate) => gate.halfAngle * 2 * wall.radius)

describe('the fixed gap sizes (ADR 0015, amended)', () => {
  it('cuts every rim Gate of every played Maze inside the rim band', () => {
    for (const { curated, maze } of playedMazes()) {
      for (const units of gateUnits(maze.outer.outerWall)) {
        expect(
          units,
          `${curated.tier} ${curated.number} (${curated.seed}) rim Gate ${units.toFixed(2)}u`,
        ).toBeGreaterThanOrEqual(RIM_GAP_SIZE_MIN_UNITS)
        expect(units, `${curated.tier} ${curated.number} (${curated.seed}) rim Gate`).toBeLessThanOrEqual(
          RIM_GAP_SIZE_MAX_UNITS,
        )
      }
    }
  })

  it('cuts every home Gate of every played Maze inside the reference band', () => {
    for (const { curated, maze } of playedMazes()) {
      for (const units of gateUnits(maze.inner.innerWall)) {
        expect(
          units,
          `${curated.tier} ${curated.number} (${curated.seed}) home Gate ${units.toFixed(2)}u`,
        ).toBeGreaterThanOrEqual(GAP_SIZE_MIN_UNITS)
        expect(units, `${curated.tier} ${curated.number} (${curated.seed}) home Gate`).toBeLessThanOrEqual(
          GAP_SIZE_MAX_UNITS,
        )
      }
    }
  })

  it('keeps the moat-and-Transfer passage in version 1\'s coupled ranges', () => {
    for (const { curated, maze } of playedMazes()) {
      const moat = maze.outer.innerWall.gates
      for (const gate of moat) {
        const units = gate.halfAngle * 2 * maze.outer.innerWall.radius
        expect(
          units,
          `${curated.tier} ${curated.number} (${curated.seed}) moat Gate ${units.toFixed(2)}u`,
        ).toBeGreaterThanOrEqual(66)
        expect(units, `${curated.tier} ${curated.number} (${curated.seed}) moat Gate`).toBeLessThanOrEqual(78)
      }
      for (const gate of maze.inner.outerWall.gates) {
        const units = gate.halfAngle * 2 * maze.inner.outerWall.radius
        expect(
          units,
          `${curated.tier} ${curated.number} (${curated.seed}) Transfer Gate ${units.toFixed(2)}u`,
        ).toBeGreaterThanOrEqual(46.8)
        expect(units, `${curated.tier} ${curated.number} (${curated.seed}) Transfer Gate`).toBeLessThanOrEqual(57.2)
        const host = moat.find((candidate) => candidate.angle === gate.angle)
        expect(host, `${curated.tier} ${curated.number} (${curated.seed}) Transfer rides a moat Gate`).toBeDefined()
        expect(gate.halfAngle, `${curated.tier} ${curated.number} (${curated.seed}) Transfer narrower than host`).toBeLessThan(
          host!.halfAngle,
        )
      }
    }
  })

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

  it("renders sassafras's rim as its four Gates, each at the rim band", () => {
    // The Maze the hairline came from — Traps 6 before the amendment,
    // Traps 7 after it (the curated list renumbered): sassafras.
    const played = playedMazes().find((p) => p.curated.tier === 'traps' && p.curated.seed === 'sassafras')!
    const rim = played.maze.outer.outerWall
    const openings = gateOpenings(rim.gates)
      .map((opening) => opening.span * 220)
      .sort((a, b) => a - b)
    // The rim band put an end to the hairline for good: this rim once
    // drew as a closed circle with a 4.17-unit crack (its Gates'
    // mutual overlap, under the old per-renderer arc rules). Version 2
    // cuts each Gate at 79.2–88 units, and none of them overlap — each
    // Gate is exactly one opening.
    expect(rim.gates.length).toBe(4)
    expect(openings.map((units) => units.toFixed(1))).toEqual(['80.2', '81.2', '84.5', '86.4'])
    for (const units of openings) {
      expect(units).toBeGreaterThanOrEqual(RIM_GAP_SIZE_MIN_UNITS)
      expect(units).toBeLessThanOrEqual(RIM_GAP_SIZE_MAX_UNITS)
    }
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
