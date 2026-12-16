/**
 * The day solve's Share mechanics (ADR 0025 "The Share", ticket #81):
 * hand the score and the game's plain root address to the device's
 * share sheet, and where the context offers no sheet, fall back to the
 * clipboard port exactly as a Custom Maze's Share does (ADR 0022's
 * pattern, {@link copyText}) — copying the text and the URL as one
 * string, the clipboard's whole vocabulary. The outcome is always
 * reported: a silent failure would leave the player believing a share
 * travelled when it did not.
 *
 * The browser's globals sit behind {@link SharePort}: the port is a
 * system boundary, injected at composition ({@link browserSharePort})
 * and faked in tests — `navigator.share` does not exist in a test
 * context, and this module never reaches for a global to find out.
 * This module is the presentation layer's; the session layer hands
 * over the text (`RingMazeApp.dayShareText`) and stays DOM-free.
 */

import { browserClipboardPort, copyText, type CopyOutcome } from './clipboard'
import { sharePlatformFamily, type SharePlatformFamily } from './share-icons'

/**
 * The browser's real {@link ShareDeps}: the share port at call time,
 * the root address of the page the app is served from, and the user
 * agent's platform family — read with the touch points at call time,
 * since an iPadOS device reports `Macintosh` and only the touch points
 * tell it from a desktop Mac. Lazy by construction — nothing reads a
 * global until a Share actually happens.
 */
export const browserShareDeps = (): ShareDeps => ({
  share: (payload) => shareOrCopy(payload),
  url: () => rootShareUrl(location.href),
  family: () =>
    sharePlatformFamily(
      typeof navigator !== 'undefined' ? navigator.userAgent : '',
      typeof navigator !== 'undefined' ? navigator.maxTouchPoints : undefined,
    ),
})

/** What the Share hands over: the ADR's sentence and the plain root address. */
export interface SharePayload {
  /** The share text: `Ring Maze — Puzzle of the Day #166 (15 June): ⭐⭐⭐ in 6.2s. Can you beat it?` */
  readonly text: string
  /** The game's root address — no query, no fragment, no deep link (ADR 0025). */
  readonly url: string
}

/**
 * How a Share ended: `'shared'` — the device's sheet took it (the sheet
 * itself is the feedback); `'copied'` — the clipboard fallback wrote
 * it; `'failed'` — nothing travelled, and the screen says so;
 * `'cancelled'` — the player dismissed the sheet (a deliberate abort is
 * its own feedback; no failure banner misreports it, and no copy rides
 * in behind it).
 */
export type ShareOutcome = 'shared' | 'copied' | 'failed' | 'cancelled'

/**
 * The two paths a context may offer, each behind the port: the device
 * share sheet (`navigator.share`), null when unavailable, and the
 * clipboard write the fallback uses — the same port the Custom Maze's
 * Share copies through, so one faked clipboard serves both.
 */
export interface SharePort {
  /** The device share sheet, or null where the context has none. */
  readonly share: ((payload: SharePayload) => Promise<void>) | null
  /** The clipboard write, reporting its own outcome. */
  readonly copy: (text: string) => Promise<CopyOutcome>
}

/**
 * The browser's real port, captured at call time: `navigator.share`
 * when the context exposes it, the clipboard port (async API, then the
 * legacy fallback — {@link copyText}'s order) beneath. Outside a
 * browser (tests' node env) both paths read as unavailable, and
 * {@link shareOrCopy} reports the failure honestly.
 */
export const browserSharePort = (): SharePort => {
  const share =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function'
      ? (payload: SharePayload): Promise<void> => navigator.share({ text: payload.text, url: payload.url })
      : null
  return { share, copy: (text) => copyText(text, browserClipboardPort()) }
}

/**
 * Why the last Share landed where it did: whether the context offered a
 * sheet at the tap, and — where a sheet exists but refuses — the
 * refusal's own name. A device that copies instead of opening the OS
 * share dialogue reports the same visible outcome as one with no sheet
 * at all (the clipboard fallback is the ADR's answer to both), so this
 * record is how the two are told apart from the debug hook.
 */
export interface ShareDiagnostics {
  /** True when the tap had a sheet to try (`navigator.share`). */
  readonly sheetAvailable: boolean
  /** The refused sheet's error name, null when it took the payload or never existed. */
  readonly sheetError: string | null
}

/** The last Share's diagnostics, written by {@link shareOrCopy} and read
 * by the debug hook — never consulted by the game's own behaviour. */
export const shareDiagnostics: { last: ShareDiagnostics | null } = { last: null }

/**
 * Share the payload: the device sheet first; where it is missing — or
 * exists but refuses the share — the clipboard fallback; when both
 * refuse, `'failed'`. A sheet the player dismisses is `'cancelled'`:
 * the dismissal was deliberate and visible, so neither a failure
 * report nor a surprise clipboard write answers it.
 */
export async function shareOrCopy(payload: SharePayload, port: SharePort = browserSharePort()): Promise<ShareOutcome> {
  shareDiagnostics.last = { sheetAvailable: port.share !== null, sheetError: null }
  if (port.share !== null) {
    try {
      await port.share(payload)
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'cancelled'
      }
      // The sheet exists but refused (permission, unsupported payload)
      // — fall through to the clipboard before giving up, recording the
      // refusal's name so the degrade is diagnosable.
      shareDiagnostics.last = {
        sheetAvailable: true,
        sheetError: error instanceof Error ? error.name : String(error),
      }
    }
  }
  return port.copy(`${payload.text} ${payload.url}`)
}

/**
 * The game's plain root address (ADR 0025: no deep link, no parameter)
 * read from the page's own address: the directory the app is served
 * from — `./`'s answer, the manifest's `start_url` and scope. The
 * relative base (vite `base: './'`) puts the app on GitHub Pages'
 * sub-path, so the root is the document's directory, never the origin
 * alone; query and fragment are dropped by construction.
 */
export const rootShareUrl = (href: string): string => new URL('./', href).toString()

/**
 * What the scene needs beyond the app: the share mechanics (the real
 * port at composition), where the game's root address is, and the
 * platform family the glyph draws for. The browser wiring is the
 * default; tests drive fakes without touching a global.
 */
export interface ShareDeps {
  readonly share: (payload: SharePayload) => Promise<ShareOutcome>
  readonly url: () => string
  readonly family: () => SharePlatformFamily
}
