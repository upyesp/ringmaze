import { describe, expect, it } from 'vitest'
import { partIconSvg } from '../src/presentation/editor-part-icons'

/**
 * The editor's part-control miniatures (editor-part-icons.ts): each
 * addable kind gets a static drawing wearing the same named classes as
 * the maze preview — the icon a button shows is what the part looks
 * like on the board, in the theme's colours.
 */
describe('the part-control miniatures', () => {
  it('the gate shows the bare rim gap — no Spout, no lips', () => {
    const svg = partIconSvg('gate')
    expect(svg).toContain('class="wall wall-outer"')
    expect(svg).not.toContain('spout')
    expect(svg).not.toContain('pocket-lip')
  })

  it('the blocker shows lips and the checker between them', () => {
    const svg = partIconSvg('blocker')
    expect(svg).toContain('class="pocket-lip"')
    expect(svg).toContain('class="blocker-check"')
  })

  it('the trap shows the filled annular sector', () => {
    const svg = partIconSvg('trap')
    expect(svg).toContain('class="trap"')
  })

  it('the ramp shows floor either side of the dashed chasm and the rising ramp, drawn a half-turn', () => {
    const svg = partIconSvg('jump')
    expect(svg).toContain('class="fixed-floor floor-outer"')
    expect(svg).toContain('class="chasm"')
    expect(svg).toContain('class="ramp"')
    expect(svg).toContain('transform="rotate(180 32 24)"')
  })

  it('every icon is a self-contained, hidden svg sized for its button', () => {
    for (const kind of ['gate', 'blocker', 'trap', 'jump'] as const) {
      const svg = partIconSvg(kind)
      expect(svg.startsWith('<svg '), kind).toBe(true)
      expect(svg.endsWith('</svg>'), kind).toBe(true)
      expect(svg, kind).toContain('aria-hidden="true"')
      expect(svg, kind).toContain('viewBox="0 0 64 48"')
    }
  })
})
