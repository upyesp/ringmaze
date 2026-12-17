import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from '@playwright/test'

/**
 * Renders the marked-up UI glossary screenshots: reads every
 * docs/ui/annotations/*.json (element anchors in CSS px over the raw
 * capture) and draws numbered badges, leader lines and a legend strip
 * onto docs/ui/<name>-annotated.png.
 *
 * Run: node scripts/render-ui-annotations.mjs
 */
const ROOT = path.join('docs', 'ui')
const ANN = path.join(ROOT, 'annotations')

const ACCENT = '#fbbf24' // badge fill
const INK = '#1f2937' // badge text and outlines
const LINE = 'rgba(251, 191, 36, 0.9)' // leader lines

const escapeHtml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

const names = (await readdir(ANN)).filter((f) => f.endsWith('.json'))
if (names.length === 0) throw new Error(`no annotation files in ${ANN}`)

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 900, height: 400 }, deviceScaleFactor: 1 })

for (const file of names) {
  const spec = JSON.parse(await readFile(path.join(ANN, file), 'utf8'))
  const png = await readFile(path.join(ROOT, `${spec.name}.png`))
  const scale = spec.dsf ?? 2
  const w = spec.width * scale
  const h = spec.height * scale

  const marks = spec.marks.map((m, i) => ({ ...m, n: i + 1 }))
  const overlay = marks
    .map((m) => {
      const ax = m.x * scale
      const ay = m.y * scale
      const bx = (m.x + (m.dx ?? 0)) * scale
      const by = (m.y + (m.dy ?? 0)) * scale
      const leader =
        m.dx || m.dy
          ? `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
             <line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${LINE}" stroke-width="3" stroke-linecap="round"/>
             <circle cx="${ax}" cy="${ay}" r="6" fill="${ACCENT}" stroke="${INK}" stroke-width="2.5"/>`
          : ''
      const clipX = Math.min(Math.max(bx, 26), w - 26)
      const clipY = Math.min(Math.max(by, 26), h - 26)
      return `${leader}
        <circle cx="${clipX}" cy="${clipY}" r="21" fill="${ACCENT}" stroke="${INK}" stroke-width="3.5"/>
        <text x="${clipX}" y="${clipY}" text-anchor="middle" dominant-baseline="central" dy="1.5"
          font-family="system-ui, sans-serif" font-size="24" font-weight="700" fill="${INK}">${m.n}</text>`
    })
    .join('\n')

  const legend = marks
    .map(
      (m) => `<div class="row">
        <span class="chip">${m.n}</span>
        <span class="term">${escapeHtml(m.term)}</span>
        ${m.see ? `<span class="see">see ${escapeHtml(m.see)}</span>` : ''}
      </div>`,
    )
    .join('\n')

  await page.setContent(`<!doctype html>
    <html><head><meta charset="utf-8"><style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      body { background: #fff; font-family: system-ui, sans-serif; }
      #shot { width: ${w}px; background: #fff; }
      .img { position: relative; width: ${w}px; height: ${h}px; }
      .img img { display: block; width: ${w}px; height: ${h}px; }
      .img svg { position: absolute; inset: 0; }
      .legend { padding: 18px 24px 20px; background: #fffdf5; border-top: 2px solid ${INK}; }
      .legend h2 { font-size: 19px; color: ${INK}; margin-bottom: 10px; }
      .legend .cols { display: flex; flex-wrap: wrap; gap: 6px 28px; }
      .row { display: flex; align-items: center; gap: 9px; width: calc(50% - 14px); min-width: 300px; padding: 2px 0; }
      .chip { flex: 0 0 auto; width: 26px; height: 26px; border-radius: 50%; background: ${ACCENT};
        border: 2px solid ${INK}; color: ${INK}; font-size: 15px; font-weight: 700;
        display: inline-flex; align-items: center; justify-content: center; }
      .term { font-size: 16px; font-weight: 600; color: ${INK}; }
      .see { font-size: 13px; color: #6b7280; font-style: italic; }
    </style></head>
    <body><div id="shot">
      <div class="img"><img src="data:image/png;base64,${png.toString('base64')}">
        <svg viewBox="0 0 ${w} ${h}">${overlay}</svg></div>
      <div class="legend"><h2>${escapeHtml(spec.name)} — the labelled elements</h2>
        <div class="cols">${legend}</div></div>
    </div></body></html>`)
  await page.locator('#shot').screenshot({ path: path.join(ROOT, `${spec.name}-annotated.png`) })
  console.log(`${spec.name}-annotated.png (${marks.length} labels)`)
}

await browser.close()
