import { describe, expect, it } from 'vitest'
import { resultBestLine } from '../src/presentation/result-lines'

/**
 * The results card's best line (ticket #91): pictorial stars — the same
 * rendering the card's own Stars row uses — then the best time. The
 * spec's example is the pin: "Best ★★★ · 4.3 s", never the numeric
 * "Best ★ 3" that had the star count rendering three ways on one
 * screen. The count is the best ever, so a worse replay keeps its ★★★
 * while that attempt's Stars row shows fewer.
 */
describe('resultBestLine', () => {
  it('draws the best Stars pictorially, then the best time (the spec’s example)', () => {
    expect(resultBestLine(3, 4300)).toBe('Best ★★★ · 4.3 s')
  })

  it('pads the count to three glyphs with hollow stars, like the Stars row', () => {
    expect(resultBestLine(2, 4300)).toBe('Best ★★☆ · 4.3 s')
    expect(resultBestLine(1, 12_340)).toBe('Best ★☆☆ · 12.3 s')
  })

  it('keeps the dash convention where no best exists yet', () => {
    expect(resultBestLine(null, null)).toBe('Best — · —')
  })
})
