import { describe, expect, it } from 'vitest'
import { rootShareUrl, shareDiagnostics, shareOrCopy, type ShareOutcome, type SharePayload, type SharePort } from '../src/presentation/share'

/**
 * The day solve's Share mechanics (ADR 0025 "The Share", ticket #81),
 * behind the injected port exactly as the clipboard fallback is (ADR
 * 0022's pattern, clipboard.ts): the device share sheet is the path
 * where the context offers it; where it does not, the payload's text
 * and URL are copied as one string through the clipboard port, and the
 * outcome is always reported — never silent. The player dismissing the
 * sheet is its own feedback, so an abort reports 'cancelled' without a
 * copy riding in behind it. The browser's globals are behind the port —
 * these tests drive fakes of it and never touch navigator.
 */

const payload: SharePayload = { text: 'Ring Maze — Puzzle of the Day #166 (15 June): ⭐⭐⭐ in 6.2s. Can you beat it?', url: 'https://upyesp.github.io/ringmaze/' }

const port = (
  share: ((payload: SharePayload) => Promise<void>) | null,
  copy: (text: string) => Promise<'copied' | 'failed'>,
): SharePort => ({ share, copy })

const outcomeOf = (outcome: ShareOutcome): ShareOutcome => outcome

describe('shareOrCopy', () => {
  it('hands the whole payload to the device share sheet when it exists', async () => {
    const handed: SharePayload[] = []
    const outcome = await shareOrCopy(
      payload,
      port(async (p) => {
        handed.push(p)
      }, async () => 'failed'),
    )
    expect(outcome).toBe('shared')
    expect(handed).toEqual([payload])
  })

  it('falls back to the clipboard when there is no sheet, copying text and url as one string', async () => {
    const copied: string[] = []
    const outcome = await shareOrCopy(
      payload,
      port(null, async (text) => {
        copied.push(text)
        return 'copied'
      }),
    )
    expect(outcome).toBe('copied')
    expect(copied).toEqual([`${payload.text} ${payload.url}`])
  })

  it('reports the copy that failed — a silent failure would lie about a share that never travelled', async () => {
    const outcome = await shareOrCopy(payload, port(null, async () => 'failed'))
    expect(outcome).toBe('failed')
  })

  it('treats a dismissed share sheet as the player’s own cancel, not a failure and not a copy', async () => {
    const copied: string[] = []
    const outcome = await shareOrCopy(
      payload,
      port(async () => {
        throw new DOMException('aborted', 'AbortError')
      }, async (text) => {
        copied.push(text)
        return 'copied'
      }),
    )
    expect(outcomeOf(outcome)).toBe('cancelled')
    expect(copied).toEqual([])
  })

  it('falls back to the clipboard when the sheet exists but refuses the share', async () => {
    const copied: string[] = []
    const outcome = await shareOrCopy(
      payload,
      port(async () => {
        throw new Error('NotAllowedError')
      }, async (text) => {
        copied.push(text)
        return 'copied'
      }),
    )
    expect(outcome).toBe('copied')
    expect(copied).toEqual([`${payload.text} ${payload.url}`])
  })
})

describe('shareDiagnostics', () => {
  it('records the sheet taking the payload: available, no error', async () => {
    shareDiagnostics.last = null
    await shareOrCopy(payload, port(async () => undefined, async () => 'failed'))
    expect(shareDiagnostics.last).toEqual({ sheetAvailable: true, sheetError: null })
  })

  it('records a missing sheet: the clipboard was the only path', async () => {
    shareDiagnostics.last = null
    await shareOrCopy(payload, port(null, async () => 'copied'))
    expect(shareDiagnostics.last).toEqual({ sheetAvailable: false, sheetError: null })
  })

  it('records the refused sheet by its own name', async () => {
    shareDiagnostics.last = null
    await shareOrCopy(
      payload,
      port(async () => {
        throw new DOMException('denied', 'NotAllowedError')
      }, async () => 'copied'),
    )
    expect(shareDiagnostics.last).toEqual({ sheetAvailable: true, sheetError: 'NotAllowedError' })
  })

  it('a dismissal is no error: the sheet took the tap and the player sent it back', async () => {
    shareDiagnostics.last = null
    const outcome = await shareOrCopy(
      payload,
      port(async () => {
        throw new DOMException('no', 'AbortError')
      }, async () => 'copied'),
    )
    expect(outcome).toBe('cancelled')
    expect(shareDiagnostics.last).toEqual({ sheetAvailable: true, sheetError: null })
  })
})

describe('rootShareUrl', () => {
  it('answers the plain root address: the directory of the app’s own address', () => {
    expect(rootShareUrl('https://upyesp.github.io/ringmaze/index.html')).toBe('https://upyesp.github.io/ringmaze/')
  })

  it('keeps a sub-path deploy’s root (the Pages base is relative, vite base "./")', () => {
    expect(rootShareUrl('https://upyesp.github.io/ringmaze/deeper/page.html')).toBe('https://upyesp.github.io/ringmaze/deeper/')
  })

  it('answers the site root when the app is served from one', () => {
    expect(rootShareUrl('https://ringmaze.example/')).toBe('https://ringmaze.example/')
  })

  it('carries no query and no fragment: never a parameter, per ADR 0025', () => {
    expect(rootShareUrl('https://ringmaze.example/?utm_source=x&puzzle=366#results')).toBe('https://ringmaze.example/')
  })
})
