import type { SafeAreaInsets } from './menu-placement'

/**
 * The device's safe-area insets, read for the menu placement's JS
 * fallback (ticket #102). The app's CSS speaks env() directly; script
 * cannot, so a probe element carries the same env() expressions
 * through a real property's computed style — the substitution every
 * env()-capable engine must perform — and the numbers are read back
 * from its padding. Where nothing answers (no cascade, no env()), the
 * insets are zeros, never NaN.
 */
export const readSafeAreaInsets = (): SafeAreaInsets => {
  const probe = document.createElement('div')
  probe.style.position = 'fixed'
  probe.style.visibility = 'hidden'
  probe.style.padding =
    'max(0px, env(safe-area-inset-top)) max(0px, env(safe-area-inset-right)) max(0px, env(safe-area-inset-bottom)) max(0px, env(safe-area-inset-left))'
  document.body.appendChild(probe)
  const computed = getComputedStyle(probe)
  const inset = (padding: string): number => Number.parseFloat(padding) || 0
  const insets: SafeAreaInsets = {
    top: inset(computed.paddingTop),
    right: inset(computed.paddingRight),
    bottom: inset(computed.paddingBottom),
    left: inset(computed.paddingLeft),
  }
  probe.remove()
  return insets
}
