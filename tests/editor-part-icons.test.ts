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

  it('the blocker shows near-parallel lips with the checkerboard filling the wedge between them', () => {
    const svg = partIconSvg('blocker')
    // Two lips, within ~9 units of vertical at the outer end — the
    // rim Pocket's near-parallel taper (0.2 rad a side, against the
    // old V's 40° a side).
    const lips = [...svg.matchAll(/class="pocket-lip" d="M ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+)"/g)].map((match) =>
      [Number(match[1]), Number(match[3])].map((x) => Math.abs(x - 32)),
    )
    expect(lips).toHaveLength(2)
    for (const lip of lips) {
      for (const offset of lip) {
        expect(offset).toBeLessThan(10)
      }
    }
    // The checker is the board's own clipped square grid: a dozen-odd
    // cells packed edge to edge, not a few scattered diamonds.
    expect(svg).toContain('class="blocker-check"')
    const cells = svg.match(/Z/g) ?? []
    expect(cells.length).toBeGreaterThanOrEqual(10)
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
