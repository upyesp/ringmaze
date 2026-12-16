/**
 * The gallery menu's placement seam (ticket #102): the anchored
 * popover's fixed-position offset, computed from boxes alone. No DOM
 * here — the caller reads the trigger's box, the menu's box, the
 * viewport and the device's safe-area insets, and writes the result
 * onto the open dialog's style. Engines without CSS anchor positioning
 * (the CSS answer is primary; this is the feature-detected fallback)
 * get their placement from this module.
 */

/** One element's box in viewport coordinates (a getBoundingClientRect). */
export interface PlacementBox {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** The viewport the dialog is fixed against (window.innerWidth/Height). */
export interface PlacementViewport {
  readonly width: number
  readonly height: number
}

/** The device's safe-area insets in CSS pixels (the env() values). */
export interface SafeAreaInsets {
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly left: number
}

export interface AnchoredMenuInput {
  /** The Menu button's box — the popover drops from this. */
  readonly trigger: PlacementBox
  /** The open dialog's box (its measured width and height). */
  readonly menu: PlacementBox
  readonly viewport: PlacementViewport
  readonly safeArea: SafeAreaInsets
  /** The visual gap between trigger and panel (the CSS margin matches). */
  readonly gap: number
}

export interface AnchoredMenuPlacement {
  /** The dialog's fixed-position left/top, in viewport pixels. */
  readonly x: number
  readonly y: number
  /** Which side of the trigger the panel landed on. */
  readonly placement: 'below' | 'above'
}

/** The trigger↔panel gap. Each placement path owns it exactly once:
 * anchor engines get it from the stylesheet (the @supports-scoped
 * margin-top below, the flipped-above tack's margin-block-end), and
 * engines without anchor positioning get it from this module, which
 * counts it into belowY/aboveY — the stylesheet's gap margin is
 * scoped by exactly the properties the JS feature probe tests, so no
 * engine ever applies both. */
export const MENU_GAP_PX = 8

/**
 * Place the open menu as an anchored popover: below the trigger by
 * default, centred on it; flipped above when the trigger sits too
 * close to the viewport's bottom edge; never clipped by either side
 * edge or the safe-area insets. When neither side fits a short
 * viewport, the panel stays below, pinned to the last spot that fits.
 *
 * A documented divergence from the CSS anchor path: this fallback
 * clamps into the safe-area insets (topLimit/bottomLimit and the
 * x-band below), while the stylesheet's position-area regions clamp
 * against the bare viewport — CSS has no way to reach env() insets
 * into a region's bounds. On a notched device the anchor path may
 * tuck the panel under an inset where this path would flip or clamp;
 * this module is the stricter of the two.
 */
export const placeAnchoredMenu = (input: AnchoredMenuInput): AnchoredMenuPlacement => {
  const { trigger, menu, viewport, safeArea, gap } = input

  // Horizontal: centre the panel on the trigger, then clamp into the
  // safe band between the insets (a narrower band than the panel pins
  // to the band's left edge).
  const minX = safeArea.left
  const maxX = Math.max(minX, viewport.width - safeArea.right - menu.width)
  const x = Math.min(Math.max(trigger.x + trigger.width / 2 - menu.width / 2, minX), maxX)

  // Vertical: below by default; above when below would leave the safe
  // viewport; below-but-clamped when neither side fits.
  const topLimit = safeArea.top
  const bottomLimit = viewport.height - safeArea.bottom
  const belowY = trigger.y + trigger.height + gap
  const aboveY = trigger.y - gap - menu.height
  if (belowY + menu.height <= bottomLimit) {
    return { x, y: belowY, placement: 'below' }
  }
  if (aboveY >= topLimit) {
    return { x, y: aboveY, placement: 'above' }
  }
  return { x, y: Math.min(Math.max(belowY, topLimit), Math.max(topLimit, bottomLimit - menu.height)), placement: 'below' }
}
