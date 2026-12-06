import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const SESSION_ROOT = new URL('../src/session/', import.meta.url)
const CONTENT_ROOT = new URL('../src/content/', import.meta.url)

const sources = (root: URL): string[] =>
  readdirSync(root, { recursive: true })
    .filter((name) => name.endsWith('.ts'))
    .map((name) => readFileSync(new URL(name, root), 'utf8'))

describe('the headless layers (Session + content)', () => {
  it('never import Phaser', () => {
    for (const source of [...sources(SESSION_ROOT), ...sources(CONTENT_ROOT)]) {
      expect(source).not.toMatch(/from ['"]phaser['"]/)
    }
  })

  it('never touch the DOM or browser globals', () => {
    for (const source of [...sources(SESSION_ROOT), ...sources(CONTENT_ROOT)]) {
      expect(source).not.toMatch(/\b(document|window|navigator)\s*\./)
      expect(source).not.toMatch(/\bHTMLElement\b/)
    }
  })
})
