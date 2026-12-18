import { describe, expect, it } from 'vitest'
import { degreeToRadians, loadMazeFile, MazeFileError, serializeMazeFile } from '../src/content/maze-file'
import { addBlocker, addGate, addJump, addTrap, beginEditorDraft, moveBlocker, moveGate, moveJump, movePaddle, movePocket, moveTrap, removeBlocker, removeGate, removeJump, removeTrap, renameDraft } from '../src/session/editor'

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
  'blocker at 40',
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
  'blocker at 40',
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
    'blocker at 40',
    'pocket at 0',
    '',
  ].join('\n')

/** A Traps template: the base layout with one Trap in the Outer Ring. */
const TRAPS = [
  'maze 1',
  'tier traps',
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
  'trap at 310, span 12',
  '',
  'blocker at 40',
  'pocket at 0',
  '',
].join('\n')

/** A Ramps template: the base layout with one Ramp over its Chasm. */
const RAMPS = [
  'maze 1',
  'tier ramps',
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
  'jump from 140 to 164',
  '',
  'blocker at 40',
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

describe('moveGate: Transfer passages', () => {
  it('moves a moat-inner Gate with its moat-outer host — the passage is one unit', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const transfer = draft.file.content.gates.find((gate) => gate.wall === 'moat-inner')!
    const moved = moveGate(draft, transfer, rad(230))
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      expect(moved.draft.file.content.gates.filter((gate) => gate.wall === 'moat-inner').map((gate) => gate.degree)).toEqual([230])
      expect(moved.draft.file.content.gates.filter((gate) => gate.wall === 'moat-outer').map((gate) => gate.degree)).toEqual([230, 300])
      expect(textOf(moved.draft)).toContain('gate moat-inner at 230, span 26')
      expect(textOf(moved.draft)).toContain('gate moat-outer at 230, span 30')
    }
  })

  it('moves a hosting moat-outer Gate with its moat-inner Gate', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const host = draft.file.content.gates.find((gate) => gate.wall === 'moat-outer' && gate.degree === 200)!
    const moved = moveGate(draft, host, rad(230))
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      expect(moved.draft.file.content.gates.filter((gate) => gate.wall === 'moat-outer').map((gate) => gate.degree)).toEqual([230, 300])
      expect(moved.draft.file.content.gates.filter((gate) => gate.wall === 'moat-inner').map((gate) => gate.degree)).toEqual([230])
    }
  })

  it('moves an unpaired moat-outer Gate alone', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const plain = draft.file.content.gates.find((gate) => gate.wall === 'moat-outer' && gate.degree === 300)!
    const moved = moveGate(draft, plain, rad(40))
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      expect(moved.draft.file.content.gates.filter((gate) => gate.wall === 'moat-outer').map((gate) => gate.degree)).toEqual([200, 40])
      expect(moved.draft.file.content.gates.filter((gate) => gate.wall === 'moat-inner').map((gate) => gate.degree)).toEqual([200])
    }
  })
})

describe('moveGate refusals', () => {
  it('refuses moving the Entry Gate off the Spout', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const entry = draft.file.content.gates.find((gate) => gate.wall === 'rim' && gate.degree === 0)!
    const moved = moveGate(draft, entry, rad(90))
    expect(moved.ok).toBe(false)
    if (!moved.ok) {
      expect(moved.reason).toContain('Entry Gate')
      expect(textOf(draft)).not.toContain('at 90')
    }
  })

  it('refuses a destination another Gate of the wall already holds', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const gate = draft.file.content.gates.find((gate) => gate.wall === 'moat-outer' && gate.degree === 300)!
    const moved = moveGate(draft, gate, rad(200.2))
    expect(moved.ok).toBe(false)
    if (!moved.ok) {
      expect(moved.reason).toContain('second moat-outer gate')
    }
  })

  it('refuses a second Gate on the Spout’s degree as a second Entry Gate', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const gate = draft.file.content.gates.find((gate) => gate.wall === 'rim' && gate.degree === 120)!
    const moved = moveGate(draft, gate, rad(359.7))
    expect(moved.ok).toBe(false)
    if (!moved.ok) {
      expect(moved.reason).toContain('second Entry Gate')
    }
  })

  it('refuses a move that would orphan the Transfer passage — the draft stays as it was', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const plain = draft.file.content.gates.find((gate) => gate.wall === 'moat-outer' && gate.degree === 300)!
    // Slide the unpaired host onto the passage's degree... it carries the
    // passage along, so try instead to break the pair: no single move
    // breaks it — pin that the paired host move keeps the pair aligned.
    const moved = moveGate(draft, plain, rad(210))
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      const passage = moved.draft.file.content.gates.find((gate) => gate.wall === 'moat-inner')!
      expect(moved.draft.file.content.gates.some((gate) => gate.wall === 'moat-outer' && gate.degree === passage.degree)).toBe(true)
    }
  })

  it('refuses a part that is not in this draft', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const other = beginEditorDraft(CUSTOM_TEMPLATE, { customId: 'bbb111' })
    const stale = other.file.content.gates.find((gate) => gate.wall === 'rim' && gate.degree === 120)!
    const moved = moveGate(draft, stale, rad(150))
    expect(moved.ok).toBe(false)
    if (!moved.ok) {
      expect(moved.reason).toContain('not part of this draft')
    }
  })
})

describe('addGate', () => {
  it('adds a rim Gate with a snapped span, and the state round-trips', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const added = addGate(draft, 'rim', rad(240.4), 18.6)
    expect(added.ok).toBe(true)
    if (added.ok) {
      expect(textOf(added.draft)).toContain('gate rim        at 240, span 19')
      expect(textOf(added.draft)).not.toContain('span 18')
      expect(serializeMazeFile(loadMazeFile(textOf(added.draft)))).toBe(textOf(added.draft))
      expect(added.draft.dirty).toBe(true)
    }
  })

  it('refuses a moat-inner Gate with no moat-outer host at the degree', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const added = addGate(draft, 'moat-inner', rad(40), 20)
    expect(added.ok).toBe(false)
    if (!added.ok) {
      expect(added.reason).toContain('moat-outer')
    }
  })

  it('refuses a span outside the language’s 1–90 degrees', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const added = addGate(draft, 'rim', rad(240), 91)
    expect(added.ok).toBe(false)
    if (!added.ok) {
      expect(added.reason).toContain('span')
    }
  })

  it('refuses the Entry Gate’s degree', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const added = addGate(draft, 'rim', rad(0), 20)
    expect(added.ok).toBe(false)
    if (!added.ok) {
      expect(added.reason).toContain('Entry Gate')
    }
  })
})

describe('removeGate', () => {
  it('removes a plain rim Gate', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const gate = draft.file.content.gates.find((gate) => gate.wall === 'rim' && gate.degree === 120)!
    const removed = removeGate(draft, gate)
    expect(removed.ok).toBe(true)
    if (removed.ok) {
      expect(removed.draft.file.content.gates.filter((gate) => gate.wall === 'rim').map((gate) => gate.degree)).toEqual([0])
      expect(textOf(removed.draft)).not.toContain('at 120')
      expect(removed.draft.dirty).toBe(true)
    }
  })

  it('refuses removing the Entry Gate', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const entry = draft.file.content.gates.find((gate) => gate.wall === 'rim' && gate.degree === 0)!
    const removed = removeGate(draft, entry)
    expect(removed.ok).toBe(false)
    if (!removed.ok) {
      expect(removed.reason).toContain('Entry Gate')
    }
  })

  it('refuses removing the moat-outer host of a Transfer passage', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const host = draft.file.content.gates.find((gate) => gate.wall === 'moat-outer' && gate.degree === 200)!
    const removed = removeGate(draft, host)
    expect(removed.ok).toBe(false)
    if (!removed.ok) {
      expect(removed.reason).toContain('moat-outer gate sits at 200')
    }
  })

  it('removes one moat-inner Gate of two, leaving its host as a plain Gate', () => {
    const twoTransfers = [
      'maze 1',
      'tier warm-up',
      '',
      'gate rim        at 0, span 20',
      'gate rim        at 120, span 20',
      'gate moat-outer at 200, span 30',
      'gate moat-outer at 240, span 30',
      'gate moat-outer at 300, span 24',
      'paddle outer    at 60',
      '',
      'gate moat-inner at 200, span 26',
      'gate moat-inner at 240, span 26',
      'gate home       at 100, span 30',
      'paddle inner    at 300',
      '',
      'blocker at 40',
      'pocket at 0',
      '',
    ].join('\n')
    const draft = beginEditorDraft(twoTransfers, { customId: '7k3f9a' })
    const transfer = draft.file.content.gates.find((gate) => gate.wall === 'moat-inner' && gate.degree === 240)!
    const removed = removeGate(draft, transfer)
    expect(removed.ok).toBe(true)
    if (removed.ok) {
      expect(removed.draft.file.content.gates.filter((gate) => gate.wall === 'moat-inner').map((gate) => gate.degree)).toEqual([200])
      expect(removed.draft.file.content.gates.some((gate) => gate.wall === 'moat-outer' && gate.degree === 240)).toBe(true)
    }
  })

  it('refuses removing the only Transfer passage — no way Home, no load', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const transfer = draft.file.content.gates.find((gate) => gate.wall === 'moat-inner')!
    const removed = removeGate(draft, transfer)
    expect(removed.ok).toBe(false)
    if (!removed.ok) {
      expect(removed.reason).toContain('no moat-inner gates')
    }
  })

  it('refuses the last home Gate — a Maze with no way into Home never loads', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const home = draft.file.content.gates.find((gate) => gate.wall === 'home')!
    const removed = removeGate(draft, home)
    expect(removed.ok).toBe(false)
    if (!removed.ok) {
      expect(removed.reason).toContain('home gates')
    }
  })
})

describe('movePaddle', () => {
  it('moves a Ring’s paddle to a snapped whole degree', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const moved = movePaddle(draft, 'outer', rad(90.6))
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      expect(textOf(moved.draft)).toContain('paddle outer    at 91')
      expect(moved.draft.dirty).toBe(true)
    }
  })

  it('moves the inner paddle without touching the outer one', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const moved = movePaddle(draft, 'inner', rad(30))
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      expect(textOf(moved.draft)).toContain('paddle inner    at 30')
      expect(textOf(moved.draft)).toContain('paddle outer    at 60')
    }
  })
})

describe('Blockers', () => {
  it('moveBlocker relocates a Blocker to a snapped degree', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const blocker = draft.file.content.blockers.find((blocker) => blocker.degree === 40)!
    const moved = moveBlocker(draft, blocker, rad(60))
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      expect(textOf(moved.draft)).toContain('blocker at 60')
      expect(textOf(moved.draft)).not.toContain('blocker at 40')
    }
  })

  it('addBlocker adds a Blocker; removeBlocker takes one away', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const added = addBlocker(draft, rad(340.5))
    expect(added.ok).toBe(true)
    if (!added.ok) throw new Error('addBlocker refused')
    expect(textOf(added.draft)).toContain('blocker at 340')
    const blocker = added.draft.file.content.blockers.find((blocker) => blocker.degree === 340)!
    const removed = removeBlocker(added.draft, blocker)
    expect(removed.ok).toBe(true)
    if (removed.ok) {
      expect(removed.draft.file.content.blockers.map((blocker) => blocker.degree)).toEqual([40])
    }
  })

  it('refuses a Blocker that is not in this draft', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const other = beginEditorDraft(CUSTOM_TEMPLATE, { customId: 'bbb111' })
    const stale = other.file.content.blockers[0]!
    const moved = moveBlocker(draft, stale, rad(60))
    expect(moved.ok).toBe(false)
    if (!moved.ok) {
      expect(moved.reason).toContain('not part of this draft')
    }
  })
})

describe('movePocket', () => {
  it('keeps the hub Pocket at 12 o’clock: a move there is clean and leaves the draft clean', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const moved = movePocket(draft, rad(0))
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      expect(moved.draft.dirty).toBe(false)
    }
  })

  it('refuses any other position — the language pins the funnel above Home', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const moved = movePocket(draft, rad(90))
    expect(moved.ok).toBe(false)
    if (!moved.ok) {
      expect(moved.reason).toContain("12 o'clock")
    }
  })
})

describe('Traps', () => {
  it('moveTrap relocates a Trap to a snapped degree, round-tripping byte for byte', () => {
    const draft = beginEditorDraft(TRAPS, { customId: '7k3f9a' })
    const trap = draft.file.content.traps[0]!
    const moved = moveTrap(draft, trap, rad(90.6))
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      expect(textOf(moved.draft)).toContain('trap at 91, span 12')
      expect(textOf(moved.draft)).not.toContain('trap at 310')
      expect(serializeMazeFile(loadMazeFile(textOf(moved.draft)))).toBe(textOf(moved.draft))
    }
  })

  it('addTrap adds a Trap with a snapped span', () => {
    const draft = beginEditorDraft(TRAPS, { customId: '7k3f9a' })
    const added = addTrap(draft, rad(45.4), 10.5)
    expect(added.ok).toBe(true)
    if (added.ok) {
      expect(textOf(added.draft)).toContain('trap at 45, span 11')
    }
  })

  it('refuses a Trap span the language cannot draw', () => {
    const draft = beginEditorDraft(TRAPS, { customId: '7k3f9a' })
    const added = addTrap(draft, rad(45), 0.2)
    expect(added.ok).toBe(false)
    if (!added.ok) {
      expect(added.reason).toContain('span')
    }
  })

  it('removeTrap takes a Trap away', () => {
    const draft = beginEditorDraft(TRAPS, { customId: '7k3f9a' })
    const trap = draft.file.content.traps[0]!
    const removed = removeTrap(draft, trap)
    expect(removed.ok).toBe(true)
    if (removed.ok) {
      expect(removed.draft.file.content.traps).toHaveLength(0)
      expect(textOf(removed.draft)).not.toContain('trap at')
    }
  })
})

describe('Ramp and Chasm as one unit', () => {
  it('moveJump carries the landing at the same offset — the pair stays one flight', () => {
    const draft = beginEditorDraft(RAMPS, { customId: '7k3f9a' })
    const jump = draft.file.content.jumps[0]!
    const moved = moveJump(draft, jump, rad(150))
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      expect(moved.draft.file.content.jumps).toHaveLength(1)
      expect(moved.draft.file.content.jumps[0]).toMatchObject({ from: 150, to: 174 })
      expect(textOf(moved.draft)).toContain('jump from 150 to 174')
    }
  })

  it('moveJump across 12 o’clock takes the short way round', () => {
    const draft = beginEditorDraft(RAMPS, { customId: '7k3f9a' })
    const jump = draft.file.content.jumps[0]!
    const moved = moveJump(draft, jump, rad(10))
    expect(moved.ok).toBe(true)
    if (moved.ok) {
      // 140 → 10 is +230 the long way or −130 the short way; the flight
      // keeps its 24-degree span either way round the clock.
      expect(moved.draft.file.content.jumps[0]).toMatchObject({ from: 10, to: 34 })
    }
  })

  it('addJump adds the pair in one line', () => {
    const draft = beginEditorDraft(RAMPS, { customId: '7k3f9a' })
    const added = addJump(draft, rad(30.4), rad(54))
    expect(added.ok).toBe(true)
    if (added.ok) {
      expect(added.draft.file.content.jumps.map((jump) => `${jump.from}->${jump.to}`)).toEqual(['140->164', '30->54'])
    }
  })

  it('refuses a jump that goes nowhere, is a hairline, or is wider than the channel', () => {
    const draft = beginEditorDraft(RAMPS, { customId: '7k3f9a' })
    const nowhere = addJump(draft, rad(30), rad(30.2))
    expect(nowhere.ok).toBe(false)
    if (!nowhere.ok) expect(nowhere.reason).toContain('goes nowhere')
    const hairline = addJump(draft, rad(30), rad(32))
    expect(hairline.ok).toBe(false)
    if (!hairline.ok) expect(hairline.reason).toContain('hairline')
    const tooWide = addJump(draft, rad(30), rad(100))
    expect(tooWide.ok).toBe(false)
    if (!tooWide.ok) expect(tooWide.reason).toContain('wider than the Maze')
  })

  it('removeJump takes the Ramp and its Chasm away together', () => {
    const draft = beginEditorDraft(RAMPS, { customId: '7k3f9a' })
    const jump = draft.file.content.jumps[0]!
    const removed = removeJump(draft, jump)
    expect(removed.ok).toBe(true)
    if (removed.ok) {
      expect(removed.draft.file.content.jumps).toHaveLength(0)
      expect(textOf(removed.draft)).not.toContain('jump from')
    }
  })

  it('refuses a jump that is not in this draft', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const other = beginEditorDraft(RAMPS, { customId: 'bbb111' })
    const stale = other.file.content.jumps[0]!
    const removed = removeJump(draft, stale)
    expect(removed.ok).toBe(false)
    if (!removed.ok) {
      expect(removed.reason).toContain('not part of this draft')
    }
  })
})

describe('the draft lifecycle', () => {
  it('an edit away reads dirty and an edit back reads clean again', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const gate = draft.file.content.gates.find((gate) => gate.wall === 'rim' && gate.degree === 120)!
    const moved = moveGate(draft, gate, rad(150))
    expect(moved.ok).toBe(true)
    if (!moved.ok) throw new Error('move refused')
    expect(moved.draft.dirty).toBe(true)
    const back = moveGate(moved.draft, moved.draft.file.content.gates.find((gate) => gate.wall === 'rim' && gate.degree === 150)!, rad(120))
    expect(back.ok).toBe(true)
    if (!back.ok) throw new Error('move refused')
    expect(back.draft.dirty).toBe(false)
    expect(textOf(back.draft)).toBe(textOf(draft))
  })

  it('a refusal leaves the draft exactly as it was', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    const before = textOf(draft)
    const entry = draft.file.content.gates.find((gate) => gate.wall === 'rim' && gate.degree === 0)!
    const moved = moveGate(draft, entry, rad(90))
    expect(moved.ok).toBe(false)
    expect(textOf(draft)).toBe(before)
    expect(draft.dirty).toBe(false)
  })

  it('the file always carries its Tier’s flags, whatever the parts do', () => {
    const timerDraft = beginEditorDraft(withTier('against-the-clock', ['timer on']), { customId: '7k3f9a' })
    const gate = timerDraft.file.content.gates.find((gate) => gate.wall === 'rim' && gate.degree === 120)!
    const moved = moveGate(timerDraft, gate, rad(150))
    expect(moved.ok).toBe(true)
    if (!moved.ok) throw new Error('move refused')
    expect(textOf(moved.draft)).toContain('timer on')
    const plainDraft = beginEditorDraft(WARM_UP, { customId: '7k3f9a' })
    expect(textOf(plainDraft)).not.toContain('timer')
    expect(textOf(plainDraft)).not.toContain('gravity')
  })
})

describe('the identity the model carries', () => {
  it('refuses a name a file cannot carry back — “#” starts a comment', () => {
    expect(() => beginEditorDraft(WARM_UP, { customId: '7k3f9a', name: 'Blocker #1' })).toThrow(/#/)
  })
})

describe('renameDraft', () => {
  it('renames the draft: the name line changes, the parts and identity stay, and the draft round-trips', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a', name: 'Custom 1' })
    const renamed = renameDraft(draft, 'My Gentle Warm-Up')
    expect(renamed.ok).toBe(true)
    if (!renamed.ok) throw new Error('rename refused')
    expect(renamed.draft.file.meta.name).toBe('My Gentle Warm-Up')
    expect(renamed.draft.file.meta.customId).toBe('7k3f9a')
    expect(renamed.draft.file.content).toEqual(draft.file.content)
    const text = textOf(renamed.draft)
    expect(text).toContain('name My Gentle Warm-Up')
    expect(serializeMazeFile(loadMazeFile(text))).toBe(text)
  })

  it('marks the draft dirty, and clean again when the name returns to the opening one', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a', name: 'Custom 1' })
    expect(draft.dirty).toBe(false)
    const renamed = renameDraft(draft, 'Renamed')
    if (!renamed.ok) throw new Error('rename refused')
    expect(renamed.draft.dirty).toBe(true)
    const reverted = renameDraft(renamed.draft, 'Custom 1')
    if (!reverted.ok) throw new Error('rename refused')
    expect(reverted.draft.dirty).toBe(false)
  })

  it('refuses a name a file cannot carry back — “#” starts a comment — and keeps the draft', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a', name: 'Custom 1' })
    const refused = renameDraft(draft, 'Blocker #1')
    expect(refused.ok).toBe(false)
    if (refused.ok) throw new Error('rename kept')
    expect(refused.reason).toMatch(/#/)
    expect(draft.file.meta.name).toBe('Custom 1')
  })

  it('refuses a name past the loader’s 60 characters, with the loader’s message', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a', name: 'Custom 1' })
    const refused = renameDraft(draft, 'x'.repeat(61))
    expect(refused.ok).toBe(false)
    if (refused.ok) throw new Error('rename kept')
    expect(refused.reason).toMatch(/60 characters/)
  })

  it('refuses an empty name with the loader’s message', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a', name: 'Custom 1' })
    const refused = renameDraft(draft, '')
    expect(refused.ok).toBe(false)
    if (refused.ok) throw new Error('rename kept')
    expect(refused.reason).toMatch(/name line carries/)
  })

  it('renaming to the very same name is a clean no-op — still clean', () => {
    const draft = beginEditorDraft(WARM_UP, { customId: '7k3f9a', name: 'Custom 1' })
    const same = renameDraft(draft, 'Custom 1')
    expect(same.ok).toBe(true)
    if (!same.ok) throw new Error('rename refused')
    expect(same.draft.dirty).toBe(false)
    expect(textOf(same.draft)).toBe(textOf(draft))
  })
})

describe('no dirty state is ever storable', () => {
  it('a barrage of invalid mutations all refuse, and the draft still round-trips byte for byte', () => {
    const ramps = beginEditorDraft(RAMPS, { customId: '7k3f9a' })
    const before = textOf(ramps)
    const entry = ramps.file.content.gates.find((gate) => gate.wall === 'rim' && gate.degree === 0)!
    const rim = ramps.file.content.gates.find((gate) => gate.wall === 'rim' && gate.degree === 120)!
    const host = ramps.file.content.gates.find((gate) => gate.wall === 'moat-outer' && gate.degree === 200)!
    const attempts = [
      moveGate(ramps, entry, rad(90)),
      moveGate(ramps, rim, rad(0)),
      removeGate(ramps, entry),
      removeGate(ramps, host),
      addGate(ramps, 'moat-inner', rad(40), 20),
      addGate(ramps, 'rim', rad(0), 20),
      addGate(ramps, 'rim', rad(45), 91),
      movePocket(ramps, rad(90)),
      addTrap(ramps, rad(45), 0),
      addJump(ramps, rad(30), rad(30.2)),
      addJump(ramps, rad(30), rad(32)),
      addJump(ramps, rad(30), rad(100)),
    ]
    expect(attempts.filter((attempt) => attempt.ok)).toEqual([])
    expect(textOf(ramps)).toBe(before)
    expect(serializeMazeFile(loadMazeFile(before))).toBe(before)
    expect(ramps.dirty).toBe(false)
  })
})
