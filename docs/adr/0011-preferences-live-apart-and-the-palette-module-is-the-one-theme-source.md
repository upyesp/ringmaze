# Preferences live apart from progress; the palette module is the one theme source

Two decisions carry ticket #13 (Themes, settings and accessibility).

**Preferences are a separate versioned namespace.** The theme choice and the
sound toggle persist under their own versioned key (`ringmaze.preferences.v1`,
`PreferencesStore`), through the same adapter seam as progress — not as fields
of the progress payload. Resetting progress therefore keeps theme and sound
*structurally*: the reset writes only the progress key, so there is no rule to
remember and nothing to forget. Within the progress payload itself, reset
clears the Bests and a dedicated device-flags bag wholesale, while the
first-Hint acknowledgement (a preference by the same reasoning as #10's)
stays. The coach flag (ticket #15's `coachSeen` payload field, which
landed while #13 was in flight) is cleared by the same `resetProgress()`
alongside the Bests: reset names exactly what it clears — the Bests and
the coach flag — and never the preferences.

**The palette module is the single source of truth.** `src/presentation/palette.ts`
defines Light and Dark as named colours plus each Tier's accent, and the
`ThemeController` writes those values out as CSS variables on the document
root; the stylesheet contains no theme values of its own (its `:root` block is
a no-JS first-paint fallback). The Phaser scene subscribes to applied themes
and re-derives its colours from the same object, so a theme switch — player
pick or live OS change while on System — restyles DOM and scene without a
reload and the two renderers cannot drift. The scene's accent is the open
Maze's Tier's accent (`RingMazeApp.openTier` → `palette.tiers`); Tier hues are
green, orange and blue, blue rather than the Hint's violet so a Tier accent is
never mistaken for a Hint highlight.

## Considered Options

- Theme (and sound) as fields of the progress payload, kept by listing them in
  the reset's keep-set: one payload to version, but every reset is a curated
  list of what survives — the #13 bug class is exactly a forgotten field.
  Rejected for the structural keep; the adapter seam is shared regardless.
- Themes as CSS-selector stylesheets (`[data-theme='dark']`) mirrored by a TS
  palette for the scene: two copies of every value, drifting silently. The
  controller writes the variables from the palette instead; `data-theme` is
  still set for hooks and tests. Adopted.
- Locked gallery cards as `aria-disabled="true"` (focusable, announced as
  dimmed) rather than `disabled`: arguably better for discovery, but it makes
  the DOM screen responsible for refusing activation, which the app already
  guarantees, and `disabled` is the state browsers announce natively. Kept
  `disabled`; revisit only if discovery of locked Mazes becomes a goal.
- Reduced motion suppressing the fail banner's pulse entirely: the banner is
  functional feedback, but its *oscillation* is the non-essential part, so
  reduced motion shows the red banner steady at full opacity. The same rule
  covers the Spout pulse (steady full radius — readiness still reads) and the
  Stars reveal (all three at once). Future celebrations (#11) must gate on the
  same scene flag.
- Card borders (and other decorative edges) held to WCAG non-text 3:1: they
  are not the sole means of conveying structure — content, layout and the
  accent focus outline carry that — so borders stay quiet; every *text* pair
  is pinned to AA (≥ 4.5:1 body, ≥ 3:1 large) by an independent contrast
  computation in tests/palette.test.ts.

## Consequences

- `PROGRESS_STORAGE_VERSION` stays 1: the Hint acknowledgement and the
  coach flag are optional-and-defaulted fields, so older readers of the
  same version tolerate payloads without them.
- A new preference is a `PreferencesStore` field, not a progress payload
  field; a new "seen once" acknowledgement joins `resetProgress()`'s
  explicit clear-list, in the progress payload.
- Any new scene colour goes into the palette (both themes), or the contrast
  test cannot vouch for it.
- The DOM surface the theme touches is injected (`ThemeDom`), like the storage
  adapter — headless tests journal every write; `browser-theme.ts` holds the
  matchMedia, meta and manifest-blob rewriting.
