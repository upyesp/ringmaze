import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { APP_TITLE } from '../src/title'

const read = (path: string): string =>
  readFileSync(new URL(path, import.meta.url), 'utf8')

describe('APP_TITLE', () => {
  it('is "Ring Maze" as the spec requires', () => {
    expect(APP_TITLE).toBe('Ring Maze')
  })

  it('is the document title', () => {
    expect(read('../index.html')).toContain(`<title>${APP_TITLE}</title>`)
  })

  it('is the page heading', () => {
    expect(read('../index.html')).toContain(`<h1>${APP_TITLE}</h1>`)
  })
})
