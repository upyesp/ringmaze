import { describe, expect, it } from 'vitest'
import { generateMaze, GENERATOR_VERSION } from '../src/content/generator'
import { TIERS } from '../src/content/tiers'

const jsonOf = (maze: unknown): string => JSON.stringify(maze)

describe('the generator', () => {
  it('produces a byte-identical Maze for the same seed, Tier and version', () => {
    for (const tier of TIERS) {
      for (const seed of ['bramble', 'quiet-harbour', 'seven of wands']) {
        const first = generateMaze(seed, tier)
        const second = generateMaze(seed, tier)
        expect(jsonOf(first)).toBe(jsonOf(second))
      }
    }
  })

  it('keeps generating independent of call order', () => {
    const a = generateMaze('aldford', 'traps')
    generateMaze('aldford', 'warm-up')
    const b = generateMaze('aldford', 'traps')
    expect(jsonOf(a)).toBe(jsonOf(b))
  })

  it('varies the Maze with the seed', () => {
    const shapes = new Set(
      ['one', 'two', 'three', 'four', 'five'].map((seed) =>
        jsonOf(generateMaze(seed, 'warm-up')),
      ),
    )
    expect(shapes.size).toBe(5)
  })

  it('marks every Maze with the generator version that made it', () => {
    expect(GENERATOR_VERSION).toBe(4)
    for (const tier of TIERS) {
      expect(generateMaze('bramble', tier).generatorVersion).toBe(GENERATOR_VERSION)
    }
  })

  it('regenerates the same Maze when the version is named explicitly', () => {
    const implicit = generateMaze('bramble', 'warm-up')
    const explicit = generateMaze('bramble', 'warm-up', GENERATOR_VERSION)
    expect(jsonOf(explicit)).toBe(jsonOf(implicit))
  })

  it('still serves version 1, unchanged, at its own name', () => {
    // Version 1 is frozen (ADR 0002): its Mazes are what players scored
    // on before the fixed gap sizes. Its output never changes, and it
    // says so on its face.
    expect(generateMaze('bramble', 'warm-up', 1).generatorVersion).toBe(1)
  })

  it('still serves version 2, unchanged, at its own name', () => {
    // Version 2 is frozen the same way (ADR 0002): the fixed gap sizes
    // before the rim learned to keep clear of the Entry Gate.
    expect(generateMaze('bramble', 'warm-up', 2).generatorVersion).toBe(2)
  })

  it('refuses versions it has never heard of', () => {
    expect(() => generateMaze('bramble', 'warm-up', 99)).toThrow(/version/)
  })

  it('freezes the Maze it emits', () => {
    const maze = generateMaze('bramble', 'warm-up')
    expect(Object.isFrozen(maze)).toBe(true)
    expect(Object.isFrozen(maze.outer.outerWall.gates)).toBe(true)
  })
})

import { TIER_RULES } from '../src/content/tiers'
import { POCKET_ANGLE_DROP_ZONE } from '../src/content/generator'
import { wrapToPi } from '../src/session/geometry'

describe('the generated Mazes', () => {
  it('keep the spike\'s fixed frame: radii, centre, Spout and hub', () => {
    const maze = generateMaze('bramble', 'warm-up')
    expect(maze.centre).toEqual({ x: 281.25, y: 340 })
    expect(maze.spout).toEqual({ x: 281.25, y: 96 })
    expect(maze.inner.innerWall.radius).toBe(70)
    expect(maze.inner.outerWall.radius).toBe(130)
    expect(maze.outer.innerWall.radius).toBe(150)
    expect(maze.outer.outerWall.radius).toBe(220)
    expect(maze.homeRadius).toBe(20)
    // The Pockets the physics depends on: rim Pocket where the entry
    // drop lands, hub Pocket at 12 o'clock around Home.
    expect(maze.pockets[0]).toEqual({
      angle: -Math.PI / 2 + 0.355,
      halfAngle: 0.09,
      innerRadius: 150,
      outerRadius: 220,
    })
    expect(maze.pockets[1]).toEqual({
      angle: -Math.PI / 2,
      halfAngle: 0.35,
      innerRadius: 20,
      outerRadius: 88,
    })
    expect(POCKET_ANGLE_DROP_ZONE).toBe(-Math.PI / 2 + 0.355)
  })

  it('always start with an Entry Gate under the Spout', () => {
    for (const tier of TIERS) {
      for (const seed of ['bramble', 'quiet-harbour', 'fourteen']) {
        const maze = generateMaze(seed, tier)
        expect(maze.outer.outerWall.gates.some((gate) => gate.angle === -Math.PI / 2)).toBe(true)
      }
    }
  })

  it('keep their Gate and Pocket counts inside the Tier\'s ranges', () => {
    for (const tier of TIERS) {
      const rules = TIER_RULES[tier]
      for (const seed of ['bramble', 'quiet-harbour', 'fourteen', 'loden', 'mistral']) {
        const maze = generateMaze(seed, tier)
        const inRange = (n: number, r: { min: number; max: number }): boolean =>
          n >= r.min && n <= r.max
        expect(inRange(maze.outer.outerWall.gates.length, rules.rimGates), `${tier}/${seed} rim`).toBe(true)
        expect(inRange(maze.outer.innerWall.gates.length, rules.moatGates), `${tier}/${seed} moat`).toBe(true)
        expect(inRange(maze.inner.outerWall.gates.length, rules.transferGates), `${tier}/${seed} transfer`).toBe(true)
        expect(inRange(maze.inner.innerWall.gates.length, rules.homeGates), `${tier}/${seed} home`).toBe(true)
        expect(inRange(maze.pockets.length, rules.pockets), `${tier}/${seed} pockets`).toBe(true)
        expect(inRange(maze.outer.traps.length, rules.traps), `${tier}/${seed} traps`).toBe(true)
        expect(maze.inner.traps.length).toBe(0)
      }
    }
  })

  it('carry the Tier\'s mechanics: no Traps or Timer until the Tier adds them', () => {
    expect(generateMaze('bramble', 'warm-up').hasTimer).toBe(false)
    expect(generateMaze('bramble', 'traps').hasTimer).toBe(false)
    expect(generateMaze('bramble', 'against-the-clock').hasTimer).toBe(true)
    expect(generateMaze('quiet-harbour', 'warm-up').outer.traps.length).toBe(0)
    expect(generateMaze('quiet-harbour', 'traps').outer.traps.length).toBeGreaterThanOrEqual(1)
    expect(generateMaze('quiet-harbour', 'against-the-clock').outer.traps.length).toBeGreaterThanOrEqual(2)
  })

  it('place Transfer Gates exactly on moat-wall Gates, always narrower', () => {
    for (const tier of TIERS) {
      for (const seed of ['bramble', 'quiet-harbour', 'fourteen']) {
        const maze = generateMaze(seed, tier)
        const moat = maze.outer.innerWall.gates
        for (const transfer of maze.inner.outerWall.gates) {
          const host = moat.find((gate) => gate.angle === transfer.angle)
          expect(host, `${tier}/${seed} transfer rides a moat Gate`).toBeDefined()
          expect(transfer.halfAngle).toBeLessThan(host!.halfAngle)
        }
        expect(maze.inner.outerWall.gates.length).toBeGreaterThan(0)
      }
    }
  })

  it('never open a moat-wall Gate into the rim Pocket at the initial angles (no straight drop)', () => {
    for (const tier of TIERS) {
      for (const seed of ['bramble', 'quiet-harbour', 'fourteen', 'loden', 'mistral']) {
        const maze = generateMaze(seed, tier)
        for (const gate of maze.outer.innerWall.gates) {
          const distance = Math.abs(wrapToPi(gate.angle - POCKET_ANGLE_DROP_ZONE))
          // Gate half-angles reach at most 0.28 rad; the ban window
          // keeps every opening clear of the Pocketed Ball.
          expect(distance, `${tier}/${seed}`).toBeGreaterThan(0.5)
        }
        for (const gate of maze.outer.innerWall.gates) {
          expect(Math.abs(wrapToPi(gate.angle + Math.PI / 2)), `${tier}/${seed} entry corridor`).toBeGreaterThan(0.5)
        }
      }
    }
  })

  it('keep Traps clear of the entry corridor and the Pocket zone', () => {
    for (const tier of ['traps', 'against-the-clock'] as const) {
      for (const seed of ['bramble', 'quiet-harbour', 'fourteen', 'loden', 'mistral', 'spindle']) {
        const maze = generateMaze(seed, tier)
        for (const trap of maze.outer.traps) {
          expect(Math.abs(wrapToPi(trap.angle + Math.PI / 2)), `${tier}/${seed}`).toBeGreaterThan(1.0)
          expect(Math.abs(wrapToPi(trap.angle - POCKET_ANGLE_DROP_ZONE)), `${tier}/${seed}`).toBeGreaterThan(1.8)
          expect(trap.innerRadius).toBeGreaterThan(maze.outer.innerWall.radius)
          expect(trap.outerRadius).toBeLessThan(maze.outer.outerWall.radius)
        }
      }
    }
  })

  it('add the third Pocket exactly when the Tier asks for three', () => {
    // The extra Pocket is mirrored on the side the entry drop never lands.
    const maze = generateMaze('mirror', 'against-the-clock')
    expect(maze.pockets.length).toBe(3)
    expect(maze.pockets[2]!.angle).toBeCloseTo(-Math.PI / 2 - 0.355, 10)
    expect(generateMaze('mirror', 'warm-up').pockets.length).toBe(2)
  })
})
