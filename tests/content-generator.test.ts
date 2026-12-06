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
    expect(GENERATOR_VERSION).toBe(1)
    for (const tier of TIERS) {
      expect(generateMaze('bramble', tier).generatorVersion).toBe(GENERATOR_VERSION)
    }
  })

  it('regenerates the same Maze when the version is named explicitly', () => {
    const implicit = generateMaze('bramble', 'warm-up')
    const explicit = generateMaze('bramble', 'warm-up', 1)
    expect(jsonOf(explicit)).toBe(jsonOf(implicit))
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
