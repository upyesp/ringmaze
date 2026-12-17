/**
 * The clipboard port (spec #41 story 37, ADR 0022 "Sharing"): Share
 * copies a Custom Maze's raw Maze file text to the player's clipboard.
 * The async Clipboard API is the path; the legacy `execCommand`
 * fallback covers browsers that refuse the API (no permission, no
 * secure context). Either way the outcome is reported — a silent
 * failure would leave the player believing a share travelled when it
 * did not.
 *
 * The browser's globals sit behind {@link ClipboardPort}: the port is
 * a system boundary, injected at composition ({@link browserClipboardPort})
 * and faked in tests. This module is the presentation layer's — the
 * session layer hands over the text and stays DOM-free.
 */

/** How a copy ended: the text reached the clipboard, or it did not. */
export type CopyOutcome = 'copied' | 'failed'

/**
 * The two copy paths a browser may offer, each null when unavailable.
 * A fake port (one or both paths stubbed) is how tests drive every
 * combination without a real clipboard.
 */
export interface ClipboardPort {
  /** The async Clipboard API's write (navigator.clipboard.writeText). */
  readonly writeText: ((text: string) => Promise<void>) | null
  /** The legacy fallback: select-and-execCommand('copy') over a throwaway
   * textarea; boolean success, as the command reports. */
  readonly legacyCopy: ((text: string) => boolean) | null
}

/**
 * The browser's real port, captured at call time: the async API when
 * the context exposes it, the legacy fallback where `execCommand`
 * exists. The fallback needs a user gesture (the Share button's click)
 * and works only on text the page can select — the throwaway textarea
 * trick. Outside a browser (tests' node env) both paths read as null,
 * and {@link copyText} reports the failure honestly.
 */
export const browserClipboardPort = (): ClipboardPort => {
  const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
  const writeText =
    clipboard !== undefined && typeof clipboard.writeText === 'function'
      ? (text: string): Promise<void> => clipboard.writeText(text)
      : null
  const legacyCopy =
    typeof document !== 'undefined' && typeof document.execCommand === 'function'
      ? (text: string): boolean => {
          const textarea = document.createElement('textarea')
          // Off-screen but selectable: `-1px` keeps it out of the layout,
          // `readonly` spares mobile keyboards an input popup.
          textarea.setAttribute('readonly', '')
          textarea.style.position = 'fixed'
          textarea.style.left = '-9999px'
          textarea.value = text
          document.body.appendChild(textarea)
          textarea.select()
          let copied = false
          try {
            copied = document.execCommand('copy')
          } finally {
            textarea.remove()
          }
          return copied
        }
      : null
  return { writeText, legacyCopy }
}

/**
 * Copy `text` to the clipboard: the async API first; when it is absent
 * or refuses, the legacy fallback; when both refuse, `'failed'` — the
 * screen says so rather than pretending the share travelled.
 */
export async function copyText(text: string, port: ClipboardPort = browserClipboardPort()): Promise<CopyOutcome> {
  if (port.writeText !== null) {
    try {
      await port.writeText(text)
      return 'copied'
    } catch {
      // The API refused (permission, insecure context) — fall through
      // to the legacy path before giving up.
    }
  }
  if (port.legacyCopy === null) {
    return 'failed'
  }
  try {
    return port.legacyCopy(text) ? 'copied' : 'failed'
  } catch {
    return 'failed'
  }
}
