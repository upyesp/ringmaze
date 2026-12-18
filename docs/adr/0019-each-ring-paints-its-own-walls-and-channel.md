# Each Ring paints its own Walls and Channel

Player feedback on the shipped game: with all four of a Maze's Walls drawn in one shared colour, players could not tell which two Walls belonged to the Outer Ring and which two to the Inner Ring — the pairing a Transfer Gate alignment depends on. The fix has two halves, applied identically on every surface that draws a Maze (ADR 0015's spirit: the play scene, the gallery previews and the landing demo draw the same picture from the same model):

1. **Per-Ring wall colours.** The two Walls of each Ring stroke in that Ring's own colour: the Outer Ring keeps the original slate (`wallOuter`), the Inner Ring takes a warm bronze-grey (`wallInner`) — cool vs warm, clearly distinct at a glance, and both hand-picked to keep the WCAG non-text 3:1 check against each theme's background (the palette test's arithmetic, extended to the new entries).
2. **Channel fills.** Each Ring's Channel (GLOSSARY: Channel — the rolling space between its two Walls) fills with that Ring's wall colour at 50% alpha, so each Ring reads as a banded floor as well as a pair of Walls. The fill is a full annulus with no angle to turn, so it sits outside the Rings' rotating groups (scene: `#drawChannels`, markup: `mazeChannelMarkup`), drawn under the floor's furniture — the Blocker checker, Traps, Pockets' lips and the walls themselves.

What keeps the shared single colour: the **Moat** belongs to no Ring and stays unfilled, as do the Hub disc and everything beyond the Rim; the **Jumps' fixed floor** (Ramps Tier) switches from the old neutral to the colour of the Ring whose Channel it bridges (`ringAtRadius` decides — pure model geometry, unit-tested); the **active Ring** highlight is unchanged — while a Ring is being turned its Walls take the Tier accent, which is fine, because the turning Ring's identity is exactly what the player already knows.

## Considered Options

- One shared wall colour, differentiated only by labels or the Hint system: rejected — the feedback asked for a glance-readable distinction, not a learned one.
- Brightness-only variation (same hue, two lightnesses): rejected — the two pairs remained confusable for players with reduced colour sensitivity to lightness alone; a hue split plus the fills gives two independent cues.
- Dashed or thinner strokes for one Ring: rejected — a dashed wall reads as Gates or floor markings (the Chasm is already a dashed hazard edge), and ADR 0015's rule that what is drawn is what the Ball collides with wants walls drawn as continuous solids.
- Per-Tier wall tinting (walls in the Tier accent): rejected — Tier accents already mark gallery sections, the HUD and the active Ring; walls in the accent would make the active-Ring highlight invisible and over-colour the scene.

## Consequences

- The palette's single `wall` entry is replaced by `wallOuter` and `wallInner` (and CSS variables `--wall-outer` / `--wall-inner`); the named-colour and stroke-contrast tests follow, plus a new distinctness assertion (the two colours must differ, per theme).
- Preview and demo markup carry the ring on each wall (`wall-outer` / `wall-inner` classes), the Channel fills (`channel-fill channel-outer` / `channel-inner`, `fill-opacity: 0.5`), and the fixed floor's Ring (`floor-outer` / `floor-inner`); the preview tests assert one fill per Ring, drawn under the Blocker checker.
- During a turn the active Ring's Walls still take the Tier accent, overriding its ring colour for that Ring; the other Ring keeps its own.
- The `docs/ui` annotated captures predate this change and show the old single colour; regenerate them with the glossary-shots capture when the visuals next get refreshed.
