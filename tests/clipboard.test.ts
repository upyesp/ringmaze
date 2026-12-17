import { describe, expect, it } from 'vitest'
import { copyText, type ClipboardPort } from '../src/presentation/clipboard'

/**
 * The clipboard port (spec #41 story 37, ADR 0022 "Sharing"): Share
 * copies the raw Maze file text through the async Clipboard API, with
 * the legacy fallback for browsers that refuse it. The browser's
 * globals are behind the injected port — a system boundary, so these
 * tests drive fakes of it (the tdd skill's mocking rule) and pin the
 * order: async first, fallback second, failure reported either way.
 */

const port = (writeText: ((text: string) => Promise<void>) | null, legacyCopy: ((text: string) => boolean) | null): ClipboardPort => ({
  writeText,
  legacyCopy,
})

describe('copyText', () => {
  it('writes through the async Clipboard API and reports the copy', async () => {
    const written: string[] = []
    const outcome = await copyText('maze warm-up\n', port(
      async (text) => {
        written.push(text)
      },
      null,
    ))
    expect(outcome).toBe('copied')
    expect(written).toEqual(['maze warm-up\n'])
  })

  it('falls back to the legacy copy when the async API refuses the write', async () => {
    const legacy: string[] = []
    const outcome = await copyText('maze warm-up\n', port(
      async () => {
        throw new Error('NotAllowedError')
      },
      (text) => {
        legacy.push(text)
        return true
      },
    ))
    expect(outcome).toBe('copied')
    expect(legacy).toEqual(['maze warm-up\n'])
  })

  it('copies through the legacy path alone when there is no async API', async () => {
    const outcome = await copyText('maze warm-up\n', port(null, () => true))
    expect(outcome).toBe('copied')
  })

  it('reports a failure when both paths refuse', async () => {
    const outcome = await copyText('maze warm-up\n', port(
      async () => {
        throw new Error('NotAllowedError')
      },
      () => false,
    ))
    expect(outcome).toBe('failed')
  })

  it('reports a failure when the legacy path throws and there is no async API', async () => {
    const outcome = await copyText('maze warm-up\n', port(null, () => {
      throw new Error('no user activation')
    }))
    expect(outcome).toBe('failed')
  })

  it('reports a failure when no path exists at all', async () => {
    const outcome = await copyText('maze warm-up\n', port(null, null))
    expect(outcome).toBe('failed')
  })
})
