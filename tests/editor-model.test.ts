import { describe, expect, it } from 'vitest'
import { degreeToRadians, loadMazeFile, MazeFileError, serializeMazeFile } from '../src/content/maze-file'
import { beginEditorDraft, moveGate } from '../src/session/editor'

/**
 * The editor model (spec #41 stories 7–17, ADR 0022): the Session
 * layer's Custom Maze draft — a Maze file's content under part
 * mutations with whole-degree snapping, DOM-free.
 *
 * Seam: the model's public API (begin + the per-part mutations + the
 * draft's fields), validated by the real maze-file loader — the file
 * is always the truth (ADR 0020), so every mutation re-loads the
 * serialized state and a state that would not load is never kept.
 * Catches: unsavable states, snap drift off whole degrees, Ramp/Chasm
 * and Transfer-passage atomicity breaks, rules leaking through the
 * model. Misses: the editor screen's rendering and gesture mapping
 * (T9's seam).
 */

/** A minimal well-formed Warm-Up template, with a provenance note. */
const WARM_UP = [
  '# cloned from Warm-Up 1',
  '',
  'maze 1',
  'tier warm-up',
  '',
  'gate rim        at 0, span 20',
  'gate rim        at 120, span 20',
  'gate moat-outer at 200, span 30',
  'gate moat-outer at 300, span 24',
  'paddle outer    at 60',
  '',
  'gate moat-inner at 200, span 26',
  'gate home       at 100, span 30',
  'paddle inner    at 300',
  '',
  'cove at 40',
  'pocket at 0',
  '',
].join('\n')

/** A minimal Custom Maze as a Template: a prior id and name to replace. */
const CUSTOM_TEMPLATE = [
  '# an earlier custom maze',
  '',
  'maze 2',
  'tier warm-up',
  'custom aaa000',
  'name Old Name',
  '',
  'gate rim        at 0, span 20',
  'gate rim        at 120, span 20',
  'gate moat-outer at 200, span 30',
  'paddle outer    at 60',
  '',
  'gate moat-inner at 200, span 26',
  'gate home       at 100, span 30',
  'paddle inner    at 300',
  '',
  'cove at 40',
  'pocket at 0',
  '',
].join('\n')

const withTier = (tier: string, extraHeader: string[]): string =>
  [
    'maze 1',
    `tier ${tier}`,
    ...extraHeader,
    '',
    'gate rim        at 0, span 20',
    'gate rim        at 120, span 20',
    'gate moat-outer at 200, span 30',
    'paddle outer    at 60',
    '',
    'gate moat-inner at 200, span 26',
    'gate home       at 100, span 30',
    'paddle inner    at 300',
    '',
    'cove at 40',
    'pocket at 0',
    '',
  ].join('\n')

/** A whole degree as the model receives it: the game's radians. */
const rad = (degree: number): number => degreeToRadians(degree)

/** The draft's serialized file text — the byte-faithful view of a draft. */
const textOf = (draft: ReturnType<typeof beginEditorDraft>): string => serializeMazeFile(draft.file)

describe('beginEditorDraft', () => {
  it('composes the clone: the identity replaces the template’s, its Tier, number and provenance are kept', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a', name: 'My Gentle Warm-Up' })
    expect(draft.file.meta.customId).toBe('7k3f9a')
    expect(draft.file.meta.name).toBe('My Gentle Warm-Up')
    expect(draft.file.meta.tier).toBe('warm-up')
    expect(draft.file.meta.number).toBe(1)
    expect(draft.file.meta.provenance).toContain('# cloned from Warm-Up 1')
    const text = textOf(draft)
    expect(text).toContain('custom 7k3f9a')
    expect(text).toContain('name My Gentle Warm-Up')
  })

  it('replaces a Custom Template’s own id and name', () => {
    const draft = beginEditorDraft(CUSTOM_TEMPLATE, { customId: 'bbb111', name: 'New Name' })
    expect(draft.file.meta.customId).toBe('bbb111')
    expect(draft.file.meta.name).toBe('New Name')
    const text = textOf(draft)
    expect(text).not.toContain('aaa000')
    expect(text).not.toContain('Old Name')
  })

  it('opens clean', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    expect(draft.dirty).toBe(false)
  })

  it('opens a state that round-trips through the language byte for byte', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a', name: 'My Gentle Warm-Up' })
    const text = textOf(draft)
    expect(serializeMazeFile(loadMazeFile(text))).toBe(text)
  })

  it('surfaces the Template Tier’s rules as display data', () => {
    expect(beginEditorDraft(WARM_UP, { customId: '7k3f9a' }).rules).toEqual({ timer: false, gravity: 'down' })
    expect(
      beginEditorDraft(withTier('against-the-clock', ['timer on']), { customId: '7k3f9a' }).rules,
    ).toEqual({ timer: true, gravity: 'down' })
    expect(
      beginEditorDraft(withTier('black-hole', ['gravity centre']), { customId: '7k3f9a' }).rules,
    ).toEqual({ timer: false, gravity: 'radial' })
  })

  it('freezes the draft — the rules carry no mutation path', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    expect(Object.isFrozen(draft)).toBe(true)
    expect(Object.isFrozen(draft.rules)).toBe(true)
    expect(Object.isFrozen(draft.file)).toBe(true)
    expect(Object.isFrozen(draft.file.content)).toBe(true)
    expect(Object.isFrozen(draft.file.content.gates[0])).toBe(true)
  })

  it('throws the loader’s error on a template text that does not load', () => {
    expect(() => beginEditorDraft('gate rim at 0, span 20\n', { customId: '7k3f9a' })).toThrow(MazeFileError)
  })

  it('refuses an identity whose id breaks the custom-line pattern', () => {
    expect(() => beginEditorDraft(WARM_UP, { customId: 'SHORT' })).toThrow(MazeFileError)
  })
})

describe('moveGate', () => {
  it('moves a rim Gate to a snapped whole degree (rounding to the nearest)', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const gate = draft.file.content.gates.find((gate) => gate.wall === 'rim' && gate.degree === 120)!
    const moved = moveGate(draft, gate, rad(150.6))
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      const others = moved.draft.file.content.gates.filter((gate) => gate.wall === 'rim' && gate.degree !== 0)
      expect(others.map((gate) => gate.degree)).toEqual([151])
      expect(textOf(moved.draft)).toContain('gate rim        at 151, span 20')
    }
  })

  it('snaps a drag landing just under a degree down to it', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const gate = draft.file.content.gates.find((gate) => gate.wall === 'rim' && gate.degree === 120)!
    const moved = moveGate(draft, gate, rad(150.49))
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      const others = moved.draft.file.content.gates.filter((gate) => gate.wall === 'rim' && gate.degree !== 0)
      expect(others.map((gate) => gate.degree)).toEqual([150])
    }
  })
})
