/**
 * The results card's text lines, composed from the snapshot (ticket #91):
 * pure string building — no Phaser, no snapshot rules — so the exact copy
 * a solved Results shows is pinned headlessly (tests/result-lines.test.ts)
 * while the scene draws what these return.
 */

/**
 * The best line: the never-regressing bests in the card's notation —
 * pictorial stars (the Stars row's own rendering: ★ per earned star, ☆
 * to the three), then the best time: `Best ★★★ · 4.3 s`, never the
 * numeric `Best ★ 3` that had the star count rendering three ways on one
 * screen (ticket #91). The dash convention stands where no best exists
 * yet, as the best time always has.
 */
export function resultBestLine(bestStars: number | null, bestSolveTimeMs: number | null): string {
  const stars = bestStars === null ? '—' : '★'.repeat(bestStars) + '☆'.repeat(Math.max(0, 3 - bestStars))
  const time = bestSolveTimeMs === null ? '—' : `${(bestSolveTimeMs / 1000).toFixed(1)} s`
  return `Best ${stars} · ${time}`
}
