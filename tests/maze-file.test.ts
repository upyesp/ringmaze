import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  MAZE_FILE_VERSION,
  MazeFileError,
  degreeToRadians,
  halfAngleToSpan,
  loadMazeFile,
  loadTierMazeFile,
  parseMazeFileContent,
  radiansToDegrees,
  serializeMazeFile,
  spanToHalfAngle,
  toMazeFileContent,
} from '../src/content/maze-file'
import { playedMazes, PLAYED_MAZES } from '../src/content/played-mazes'
import { buildPlayedSet } from '../src/content/played-set'
import { TIERS } from '../src/content/tiers'

/**
 * The Maze-file language (ADR 0020, spec: docs/maze-language.md).
 *
 * A Maze file is the definitive definition of its Maze, and the
 * transcription CLI writes those files from the generator, so the two
 * laws that keep them honest are:
 *
 * 1. Serialization is a fixed point of parsing: writing a shipped file's
 *    Maze reproduces the file byte for byte, so re-running the CLI
 *    rewrites nothing and no placement can hide from the round trip.
 * 2. The parser is strict but friendly: every rejection names the line,
 *    quotes what was there, and says what would be right.
 *
 * The language's specification quotes one whole file as its example, so
 * a third law keeps the documentation true: the quoted block is the
 * shipped file, character for character.
 */

/** Every shipped file's raw text, exactly as the game bundles it. */
const TEXTS = import.meta.glob('../src/content/mazes/**/*.maze', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

/** A shipped Maze's file text. */
const textOf = (tier: string, number: number): string => {
  const path = `../src/content/mazes/${tier}/${String(number).padStart(2, '0')}.maze`
  const text = TEXTS[path]
  if (text === undefined) {
    throw new Error(`no shipped Maze file at ${path}`)
  }
  return text
}

/** The loader's error for a file's text; fails when the text is accepted. */
const errorOf = (text: string): MazeFileError => {
  try {
    loadMazeFile(text)
  } catch (error) {
    expect(error, 'the loader rejects it with a MazeFileError').toBeInstanceOf(MazeFileError)
    return error as MazeFileError
  }
  throw new Error('expected the loader to reject this file')
}

/** A minimal well-formed file, for checking one rule at a time. */
const valid = (overrides: Partial<Record<'rim' | 'moatOuter' | 'moatInner' | 'home', string>> = {}): string =>
  [
    'maze 1',
    'tier warm-up',
    '',
    '# --- Outer Ring ---',
    overrides.rim ?? 'gate rim        at 0, span 20',
    'gate rim        at 90, span 20',
    overrides.moatOuter ?? 'gate moat-outer at 140, span 26',
    'paddle outer    at 30',
    '',
    '# --- Inner Ring ---',
    overrides.moatInner ?? 'gate moat-inner at 140, span 21',
    overrides.home ?? 'gate home       at 210, span 26',
    'paddle inner    at 220',
    '',
    '# --- Fixed parts (never turn) ---',
    'blocker at 20',
    'pocket at 0',
  ].join('\n')

/** Write a Maze model back to its file text (the CLI's own writer). */
const rewrite = (tier: string, number: number): string => {
  const text = textOf(tier, number)
  const file = loadMazeFile(text)
  return serializeMazeFile({ meta: file.meta, content: toMazeFileContent(file.maze) })
}

describe('the shipped Maze files', () => {
  it('ships all sixty, ten per Tier (ADR 0020: a file per Maze)', () => {
    expect(PLAYED_MAZES).toHaveLength(60)
    for (const tier of TIERS) {
      expect(
        PLAYED_MAZES.filter((curated) => curated.tier === tier),
        tier,
      ).toHaveLength(10)
    }
    // The shipped inventory: the story sixty (ADR 0020) plus the Day
    // collection's 366 (ADR 0025 — one file per ordinal day, identity
    // and mechanics pinned exhaustively in content-day.test.ts).
    expect(Object.keys(TEXTS)).toHaveLength(60 + 366)
  })

  it('is a fixed point of parse-then-write: every file rewrites byte for byte', () => {
    for (const { curated } of playedMazes()) {
      expect(rewrite(curated.tier, curated.number), `${curated.tier} ${curated.number}`).toBe(
        textOf(curated.tier, curated.number),
      )
    }
  })

  it('keeps every Trap through the round trip (a Trap is content, not decoration)', () => {
    // Traps were briefly dropped by the writer while the parser read
    // them: a file lost its hazard silently, and the solver ran a
    // different Maze. Every Tier above Warm-Up carries Traps.
    let trapsSeen = 0
    for (const { curated, maze } of playedMazes()) {
      const traps = maze.outer.traps.length
      const writtenAgain = loadMazeFile(rewrite(curated.tier, curated.number)).maze.outer.traps.length
      expect(writtenAgain, `${curated.tier} ${curated.number}`).toBe(traps)
      trapsSeen += traps
    }
    expect(trapsSeen, 'the shipped set carries Traps').toBeGreaterThan(60)
  })

  it('names its own Tier and number, and the loader believes the file', () => {
    for (const { curated } of playedMazes()) {
      const file = loadMazeFile(textOf(curated.tier, curated.number))
      expect(file.meta.tier).toBe(curated.tier)
      expect(file.meta.number).toBe(curated.number)
      expect(file.maze.contentVersion).toBe(MAZE_FILE_VERSION)
    }
  })

  it('refuses to assemble a played set from an incomplete file collection', () => {
    const few = { './mazes/warm-up/01.maze': textOf('warm-up', 1) }
    expect(() => buildPlayedSet(few)).toThrow(/expected 60 Maze files, found 1/)
  })

  it('refuses a custom-marked file loudly: the played set stays curated-only (ADR 0022)', () => {
    const custom = valid().replace('tier warm-up', 'tier warm-up\ncustom 7k3f9a')
    const texts = { './mazes/custom.maze': custom }
    const refuse = (): unknown => buildPlayedSet(texts)
    expect(refuse).toThrow(/custom 7k3f9a/)
    expect(refuse).toThrow(/curated/)
  })
})

describe('round-tripping a model through its file', () => {
  it('re-reads an angle and a span as the same whole degrees it wrote', () => {
    for (let degree = 0; degree < 360; degree++) {
      expect(radiansToDegrees(degreeToRadians(degree)), `${degree} degrees`).toBe(degree)
    }
    for (let span = 1; span <= 90; span++) {
      expect(halfAngleToSpan(spanToHalfAngle(span)), `${span} degrees`).toBe(span)
    }
  })

  it('accepts clock-face hours as aliases for degrees', () => {
    const text = valid({ rim: "gate rim        at 3 o'clock, span 20" })
    const gate = parseMazeFileContent(text).content.gates.find((entry) => entry.wall === 'rim')!
    expect(gate.degree).toBe(90)
  })
})

describe('the loader is strict but friendly', () => {
  it('quotes an unknown word and suggests the near miss, with its line', () => {
    const error = errorOf(valid().replace('blocker at 20', 'bloker at 20'))
    expect(error.line).toBe(16)
    expect(error.message).toMatch(/^Line 16: /)
    expect(error.message).toContain('bloker')
    expect(error.message).toContain('did you mean "blocker"')
  })

  it('rejects the retired "cove" keyword outright: files say "blocker" only', () => {
    const error = errorOf(valid().replace('blocker at 20', 'cove at 20'))
    expect(error.line).toBe(16)
    expect(error.message).toMatch(/^Line 16: /)
    expect(error.message).toContain('I don\'t understand "cove at 20"')
    // The same text with the current keyword parses exactly one blocker.
    expect(parseMazeFileContent(valid()).content.blockers).toEqual([{ degree: 20, line: 16 }])
  })

  it('rejects a decimal position and explains whole degrees', () => {
    const error = errorOf(valid({ rim: 'gate rim        at 12.5, span 20' }))
    expect(error.message).toContain('"12.5" is not a whole number')
    expect(error.message).toContain("whole degrees clockwise from 12 o'clock")
  })

  it('rejects a position past one turn', () => {
    expect(errorOf(valid({ rim: 'gate rim        at 400, span 20' })).message).toContain(
      '400 is past one full turn',
    )
  })

  it('rejects a clock hour outside 1 to 12', () => {
    expect(errorOf(valid({ rim: "gate rim        at 13 o'clock, span 20" })).message).toContain(
      'clock hours run 1 to 12',
    )
  })

  it("asks for the Entry Gate when the rim has none at 12 o'clock", () => {
    const error = errorOf(valid({ rim: 'gate rim        at 6, span 20' }))
    expect(error.message).toContain('one Entry Gate under the Spout')
    // The hint points at the rim gate nearest 12 o'clock.
    expect(error.line).toBe(5)
  })

  it('rejects a second Entry Gate and a repeated Gate on one wall', () => {
    const text = valid().replace('gate rim        at 90, span 20', 'gate rim        at 0, span 18')
    expect(errorOf(text).message).toMatch(/a second (Entry Gate|rim gate)/)
  })

  it('requires a Transfer to pierce both moat walls on one radial line', () => {
    const error = errorOf(valid({ moatInner: 'gate moat-inner at 150, span 21' }))
    expect(error.message).toContain('no moat-outer gate sits at 150')
  })

  it('requires one paddle per Ring', () => {
    const text = valid().replace('paddle inner    at 220\n', '')
    expect(errorOf(text).message).toContain('no paddle inner line')
  })

  it("requires exactly one pocket, at 12 o'clock", () => {
    expect(errorOf(valid().replace('pocket at 0', '')).message).toContain('no pocket line')
    expect(errorOf(valid().replace('pocket at 0', 'pocket at 30')).message).toContain(
      "the hub funnel sits above Home at 12 o'clock",
    )
  })

  it("keeps a jump's chasm between 3 and 60 degrees", () => {
    const withJump = (line: string): string => `${valid()}\n${line}`
    expect(errorOf(withJump('jump from 140 to 140')).message).toContain('goes nowhere')
    expect(errorOf(withJump('jump from 140 to 141')).message).toContain('is a hairline')
    expect(errorOf(withJump('jump from 0 to 90')).message).toContain('within 60 degrees')
  })

  it('refuses a file whose flags contradict its Tier, instead of lying', () => {
    expect(errorOf(valid().replace('tier warm-up', 'tier against-the-clock')).message).toContain(
      'the against-the-clock Tier carries a Timer',
    )
    expect(errorOf(valid().replace('tier warm-up', 'tier warm-up\ntimer on')).message).toContain(
      'the warm-up Tier has no Timer',
    )
    expect(errorOf(valid().replace('tier warm-up', 'tier warm-up\ngravity centre')).message).toContain(
      'only the Black Hole Tier pulls toward the centre',
    )
  })

  it('quotes one shipped file in the language specification', () => {
    const spec = readFileSync('docs/maze-language.md', 'utf8')
    const block = spec.match(/## An example[\s\S]*?```\n([\s\S]*?)```/)
    expect(block, 'the spec has an example block').not.toBeNull()
    expect(block![1]!).toBe(textOf('warm-up', 1))
  })

  it('quotes a custom Maze example that parses and round-trips (ADR 0022)', () => {
    const spec = readFileSync('docs/maze-language.md', 'utf8')
    const block = spec.match(/## Custom Mazes[\s\S]*?```\n([\s\S]*?)```/)
    expect(block, 'the spec has a custom example block').not.toBeNull()
    const text = block![1]!
    const file = loadMazeFile(text)
    expect(file.meta.customId).toBe('7k3f9a')
    expect(file.meta.name).toBe('My Gentle Warm-Up')
    expect(serializeMazeFile(file)).toBe(text)
  })

  it('rejects a Tier it does not know, suggesting the near miss', () => {
    const error = errorOf(valid().replace('tier warm-up', 'tier warmups'))
    expect(error.message).toContain('warmups')
    expect(error.message).toContain('did you mean "warm-up"')
  })
})

describe('the Day collection in the language (ADR 0025)', () => {
  /** A minimal well-formed Day file: the Warm-Up body, a collection line instead of a Tier. */
  const validDay = (overrides: Partial<Record<'rim' | 'moatOuter' | 'moatInner' | 'home', string>> = {}): string =>
    valid(overrides).replace('tier warm-up', 'collection day')

  it('declares itself a Day Maze in-file, and the loader believes the file', () => {
    const file = loadMazeFile(validDay())
    expect(file.meta.collection).toBe('day')
    expect(file.meta.tier).toBeUndefined()
    expect(file.meta.number).toBe(1)
    expect(file.meta.provenance).toEqual([])
  })

  it('builds the Day mechanics: no Timer, gravity down the screen', () => {
    const file = loadMazeFile(validDay())
    expect(file.maze.hasTimer).toBe(false)
    expect(file.maze.gravityMode).toBeUndefined()
  })

  it('keeps Tier files and Day files mutually exclusive, whichever line comes second', () => {
    const tierThenDay = valid().replace('tier warm-up', 'tier warm-up\ncollection day')
    expect(errorOf(tierThenDay).message).toContain('never both')
    expect(errorOf(tierThenDay).line).toBe(3)
    const dayThenTier = validDay().replace('collection day', 'collection day\ntier warm-up')
    expect(errorOf(dayThenTier).message).toContain('never both')
    expect(errorOf(dayThenTier).line).toBe(3)
  })

  it('rejects a collection word it does not know, suggesting the near miss', () => {
    expect(errorOf(validDay().replace('collection day', 'collection')).message).toContain(
      'a collection line names the collection',
    )
    expect(errorOf(validDay().replace('collection day', 'collection da')).message).toContain(
      'did you mean "day"',
    )
    expect(errorOf(validDay().replace('collection day', 'collection week')).message).toContain(
      'is not a collection',
    )
  })

  it('rejects a second collection line', () => {
    expect(errorOf(validDay().replace('collection day', 'collection day\ncollection day')).message).toContain(
      'a second collection line',
    )
  })

  it('refuses a Day Maze that claims player authorship: no custom or name line', () => {
    const dayWithCustom = validDay().replace('collection day', 'collection day\ncustom 7k3f9a')
    expect(errorOf(dayWithCustom).message).toContain('a Day Maze is not player-authored')
    const customThenDay = valid().replace('tier warm-up', 'custom 7k3f9a\ncollection day')
    expect(errorOf(customThenDay).message).toContain('a Day Maze is not player-authored')
    const dayWithName = validDay().replace('collection day', 'collection day\nname The Fifteenth')
    expect(errorOf(dayWithName).message).toContain('a Day Maze carries no name line')
    const nameThenDay = valid().replace('tier warm-up', 'name The Fifteenth\ncollection day')
    expect(errorOf(nameThenDay).message).toContain('a Day Maze carries no name line')
  })

  it('refuses flags the Day collection does not carry', () => {
    expect(errorOf(validDay().replace('collection day', 'collection day\ntimer on')).message).toContain(
      'the Day collection has no Timer',
    )
    expect(errorOf(validDay().replace('collection day', 'collection day\ngravity centre')).message).toContain(
      'only the Black Hole Tier pulls toward the centre',
    )
  })

  it('asks for a collection when the file declares neither a Tier nor a Day', () => {
    const error = errorOf(validDay().replace('collection day\n', ''))
    expect(error.line).toBe(0)
    expect(error.message).toContain('never says its collection')
    expect(error.message).toContain('collection day')
  })

  it('round-trips a hand-written Day file byte for byte: every part kind a Day Maze carries', () => {
    const text = [
      '# Day 15 · transcribed from seed "daily-015" (generator v4)',
      '',
      'maze 15',
      'collection day',
      '',
      '# --- Outer Ring ---',
      'gate rim        at 0, span 23',
      'gate rim        at 93, span 21',
      'gate rim        at 314, span 23',
      'gate moat-outer at 152, span 27',
      'gate moat-outer at 96, span 29',
      'paddle outer    at 129',
      '',
      '# --- Inner Ring ---',
      'gate moat-inner at 96, span 23',
      'gate home       at 234, span 34',
      'paddle inner    at 265',
      '',
      '# --- Fixed parts (never turn) ---',
      'blocker at 20',
      'pocket at 0',
    ].join('\n') + '\n'
    const file = loadMazeFile(text)
    expect(file.meta.collection).toBe('day')
    expect(file.meta.number).toBe(15)
    expect(file.maze.hasTimer).toBe(false)
    expect(serializeMazeFile(file)).toBe(text)
  })

  it('refuses to load Day text through the Tier loader: a Day Maze is never a Template and never Custom', () => {
    const file = loadTierMazeFile(valid())
    expect(file.meta.tier).toBe('warm-up')
    const tierErrorOf = (text: string): MazeFileError => {
      try {
        loadTierMazeFile(text)
      } catch (error) {
        expect(error, 'the Tier loader rejects it with a MazeFileError').toBeInstanceOf(MazeFileError)
        return error as MazeFileError
      }
      throw new Error('expected the Tier loader to reject this file')
    }
    const error = tierErrorOf(validDay())
    expect(error.line).toBe(0)
    expect(error.message).toContain('Day collection')
    expect(error.message).toContain('never a Template')
  })
})

describe('custom Mazes in the language (ADR 0022)', () => {
  /** A well-formed file with one extra line after the tier (the custom header form). */
  const withHeader = (line: string): string => valid().replace('tier warm-up', `tier warm-up\n${line}`)

  it('parses a custom line into the meta, and played files carry neither new line', () => {
    expect(loadMazeFile(withHeader('custom 7k3f9a')).meta.customId).toBe('7k3f9a')
    for (const { curated } of playedMazes()) {
      const meta = loadMazeFile(textOf(curated.tier, curated.number)).meta
      expect(meta.customId, `${curated.tier} ${curated.number}`).toBeUndefined()
      expect(meta.name, `${curated.tier} ${curated.number}`).toBeUndefined()
    }
  })

  it('carries the name line verbatim; a trailing comment is not part of the name', () => {
    expect(loadMazeFile(withHeader('name My Crueller')).meta.name).toBe('My Crueller')
    expect(loadMazeFile(withHeader('name My Crueller # second draft')).meta.name).toBe('My Crueller')
    expect(loadMazeFile(valid()).meta.name).toBeUndefined()
  })

  it('validates the custom id: lowercase letters and digits, six to sixteen of them', () => {
    expect(errorOf(withHeader('custom')).message).toContain('carries the Maze\'s id')
    expect(errorOf(withHeader('custom 7K3F9A')).message).toMatch(/not a valid custom id.*lowercase/)
    expect(errorOf(withHeader('custom 7k3f!a')).message).toMatch(/not a valid custom id.*lowercase/)
    expect(errorOf(withHeader('custom abc')).message).toMatch(/not a valid custom id.*lowercase/)
    expect(errorOf(withHeader(`custom ${'a7'.repeat(9)}`)).message).toMatch(/not a valid custom id.*lowercase/)
    expect(errorOf(withHeader('custom 7k3f9a\ncustom 8j2e8b')).message).toContain('a second custom line')
  })

  it('rejects an empty, oversized or repeated name', () => {
    expect(errorOf(withHeader('name')).message).toContain('carries the Maze\'s name')
    expect(errorOf(withHeader(`name ${'x'.repeat(61)}`)).message).toContain('60 characters')
    expect(errorOf(withHeader('name A\nname B')).message).toContain('a second name line')
  })

  it('round-trips a hand-written custom file byte for byte: every part kind, both new lines', () => {
    const text = [
      '# my first custom maze — a crueler Black Hole',
      '',
      'maze 1',
      'tier black-hole',
      'custom 7k3f9a',
      'name My Crueller',
      'gravity centre',
      '',
      '# --- Outer Ring ---',
      'gate rim        at 0, span 20',
      'gate rim        at 90, span 20',
      'gate moat-outer at 140, span 26',
      'gate moat-outer at 300, span 24',
      'paddle outer    at 30',
      'trap at 157, span 22',
      'trap at 210, span 18',
      '',
      '# --- Inner Ring ---',
      'gate moat-inner at 140, span 21',
      'gate moat-inner at 300, span 21',
      'gate home       at 210, span 26',
      'paddle inner    at 220',
      '',
      '# --- Fixed parts (never turn) ---',
      'blocker at 20',
      'blocker at 340',
      'pocket at 0',
      'jump from 100 to 120',
    ].join('\n') + '\n'
    const file = loadMazeFile(text)
    expect(file.meta.customId).toBe('7k3f9a')
    expect(file.meta.name).toBe('My Crueller')
    expect(file.maze.hasTimer).toBe(false)
    expect(serializeMazeFile(file)).toBe(text)
  })
})
