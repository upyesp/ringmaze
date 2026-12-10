import { describe, expect, it } from 'vitest'
import {
  ENTRY_CORRIDOR_CLEARANCE_UNITS,
  ENTRY_GATE_ANGLE,
  MOAT_ENTRY_CORRIDOR_WINDOW,
  generateMaze,
} from '../src/content/generator'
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
import { TIERS } from '../src/content/tiers'
import { wrapToPi } from '../src/session/geometry'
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
    // mutual overlap, under the old per-renderer arc rules). The rim
    // band cuts each Gate at 79.2–88 units, and since generator v3 the
    // wall's separation keeps them apart as well — each Gate is exactly
    // one opening, and the numbers below survived the v3 re-placement
    // (only a Gate's angle re-drew; its size did not).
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

/**
 * The acceptance sweep (issue #24). Version 2's rim separation never saw
 * the forced Entry Gate (`placeWall` seeds `placed: []` per wall, and the
 * Entry Gate is pushed straight onto `rimGates`), and it separated Gates
 * by centre windows only — so two rim Gates could overlap and draw, play
 * and build as one merged opening. The sweep walks every wall of a
 * deterministic set of Mazes — the thirty curated seeds, plus a broad
 * sweep of 64 fresh seeds across all three Tiers — and pins the three
 * invariants v3 exists to keep:
 *
 * - no two Gates of one wall ever overlap (arcs, not centre windows);
 * - no Gate intrudes into the entry corridor at -π/2 — the Rim's Gates
 *   keep the Entry Gate's arc plus the kick's 12 units of clear wall on
 *   each side, and the moat wall's Gates keep the ±0.55 window the
 *   generator has always banned there;
 * - every opening still spans at least MIN_GAP_UNITS (ADR 0015's floor).
 *
 * A fourth pin is the curated set's alone: every curated Maze's rim
 * wall pieces stay at least MIN_GAP_UNITS wide — the wall-piece
 * ladder's first rung. Instrumented across the whole set, no rim ever
 * left that rung, so the fallback rungs have never been needed and the
 * curated set pins the floor it actually keeps.
 *
 * The Mazes are generated at the shipping generator version, so the
 * sweep pins the invariants for every future version too, not only v3.
 */
const BROAD_SWEEP_SEEDS = 64

/** Angular distance between two angles, in [0, π]. */
const angularDist = (a: number, b: number): number => Math.abs(wrapToPi(a - b))

/** Every overlapping pair of a wall's Gates, as a readable label. The
 * overlap check is re-implemented here rather than maze.ts's
 * `gateOpenings` reused — DELIBERATE: an independent pin of the merge
 * rule, not a copy of it (ADR 0015: the divergence between copies is
 * what hid the original bug). */
const overlappingPairs = (wall: WallModel): readonly string[] => {
  const pairs: string[] = []
  for (let i = 0; i < wall.gates.length; i++) {
    for (let j = i + 1; j < wall.gates.length; j++) {
      const a = wall.gates[i]!
      const b = wall.gates[j]!
      if (angularDist(a.angle, b.angle) < a.halfAngle + b.halfAngle - 1e-9) {
        pairs.push(`(${a.angle.toFixed(3)}±${a.halfAngle.toFixed(3)}) × (${b.angle.toFixed(3)}±${b.halfAngle.toFixed(3)})`)
      }
    }
  }
  return pairs
}

/** The sweep set: the curated thirty, then 64 broad seeds per Tier. */
const sweepMazes = (): readonly { readonly label: string; readonly maze: MazeModel }[] => {
  const mazes: { label: string; maze: MazeModel }[] = []
  for (const { curated, maze } of playedMazes()) {
    mazes.push({ label: `${curated.tier} ${curated.number} (${curated.seed})`, maze })
  }
  for (let i = 0; i < BROAD_SWEEP_SEEDS; i++) {
    for (const tier of TIERS) {
      mazes.push({ label: `${tier} sweep-${i}`, maze: generateMaze(`sweep-${i}`, tier) })
    }
  }
  return mazes
}

describe('the acceptance sweep: wall Gates never overlap and the entry corridor stays clear', () => {
  it('never lets two Gates of one wall overlap, in any swept Maze', () => {
    for (const { label, maze } of sweepMazes()) {
      for (const { name, wall } of wallsOf(maze)) {
        const pairs = overlappingPairs(wall)
        expect(pairs, `${label} ${name}: ${wall.gates.length} Gates, ${pairs.length} overlapping pair(s)`).toEqual([])
      }
    }
  })

  it('keeps every other rim Gate the Entry Gate\'s arc plus 12 units away from it', () => {
    for (const { label, maze } of sweepMazes()) {
      const rim = maze.outer.outerWall
      const entry = rim.gates.find((gate) => gate.angle === ENTRY_GATE_ANGLE)
      expect(entry, `${label} rim: an Entry Gate under the Spout`).toBeDefined()
      for (const gate of rim.gates) {
        if (gate === entry) {
          continue
        }
        const edgeToEdge = angularDist(gate.angle, entry!.angle) - gate.halfAngle - entry!.halfAngle
        expect(
          edgeToEdge * rim.radius,
          `${label} rim: Gate at ${gate.angle.toFixed(3)} sits ${edgeToEdge * rim.radius} units from the Entry Gate's arc`,
        ).toBeGreaterThanOrEqual(ENTRY_CORRIDOR_CLEARANCE_UNITS - 1e-6)
      }
    }
  })

  it('keeps every moat Gate out of the entry corridor at the initial angles', () => {
    for (const { label, maze } of sweepMazes()) {
      for (const gate of maze.outer.innerWall.gates) {
        expect(
          angularDist(gate.angle, ENTRY_GATE_ANGLE),
          `${label} moat: Gate at ${gate.angle.toFixed(3)} in the entry corridor`,
        ).toBeGreaterThan(MOAT_ENTRY_CORRIDOR_WINDOW - 1e-9)
      }
    }
  })

  it('shows every opening of every swept Maze at or above the minimum gap', () => {
    for (const { label, maze } of sweepMazes()) {
      for (const { name, wall } of wallsOf(maze)) {
        for (const units of openingUnits(wall)) {
          expect(units, `${label} ${name}: opening ${units.toFixed(2)}u`).toBeGreaterThanOrEqual(MIN_GAP_UNITS)
        }
      }
    }
  })

  it("keeps every curated Maze's rim wall pieces on the ladder's first rung", () => {
    // The rim's wall-piece ladder can fall back to 8- or 4-unit pieces
    // when a layout cannot open wider ones. Instrumented over the whole
    // sweep set, no rim ever left the first rung — the narrowest curated
    // piece measured 17.97 units (oubliette) — so the curated thirty pin
    // the floor they actually keep: a generator change that pushed a
    // curated rim onto a fallback rung fails here, and curation should
    // look again. The broad seeds stay unpinned; the ladder exists for
    // their unlucky layouts.
    for (const { curated, maze } of playedMazes()) {
      const rim = maze.outer.outerWall
      const narrowest = Math.min(...wallArcs(rim.gates).map((arc) => arc.span * rim.radius))
      expect(
        narrowest,
        `${curated.tier} ${curated.number} (${curated.seed}) narrowest rim wall piece ${narrowest.toFixed(2)}u`,
      ).toBeGreaterThanOrEqual(MIN_GAP_UNITS)
    }
  })
})
