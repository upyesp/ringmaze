# The game screen has a layout module, and the Maze is drawn where a thumb can reach it

Reviewing the game screen at seven viewports found the Maze sitting at
34–39% of the screen's height with the bottom fifth of the stage never
used, targets 30–43 px tall on phones, and the Hint button's rectangle
overlapping the Spout's tap circle — a tap on the Spout could spend a
Hint. Four decisions fix that without touching the puzzle.

**The game screen's geometry lives in a pure module, and the scene draws
from it.** `src/presentation/layout.ts` holds the stage rectangles, the
offset, and the arithmetic (`onStage`/`inMaze`, `pointInRect`,
`frameOf`, `hintDialogLayout`) with no Phaser and no DOM, and
`tests/layout.test.ts` pins the qualities a player feels on it:
nothing tappable overlaps anything else tappable, every target clears
the 44 px minimum on the narrowest supported phone, results rows never
run into each other. The scene draws from these values and converts
pointer positions with the same two functions, so what is drawn and
what is hit cannot drift apart — the Spout/Hint overlap was exactly
that drift, between a Scene constant and a Session radius.

**The Maze is drawn 100 stage units lower than its coordinates say.**
`MAZE_DRAW_OFFSET_Y` puts the Maze's centre at 44% of the stage height
instead of 34%: the Rings land under the thumb, the top band becomes
room for the HUD and the Maze's name, and the Spout's tap circle leaves
the Hint button's rectangle by construction rather than by luck. Every
Maze gesture subtracts the same offset before the Session sees it, so
the Maze's coordinates stay the puzzle's, and everything derived from
them — the generator, the solver, the Route, the physics, the golden
tests — is untouched.

**Targets are 88 stage units tall and the visible frame stays 64.** The
stage fills a phone's width now (the page's padding is a few pixels, not
28), so 88 units is 48 px on a 320-wide phone and 54 px on a 360-wide
one, against 30–35 px before. The extra height is invisible margin
around an unchanged-looking button. The HUD stays at the top: a press on
Hint spends a Hint, so it belongs away from the resting thumb, and Back
is where a thumb expects a way out.

**Results are a card in the bottom third, sized by its own text.** The
card (`RESULTS_CARD`) is clear of the Maze above it and gives every row
its own line — stars, the Maze's name, the time and rotations against
Pars, the best-so-far — with Next as the single filled primary action.
The first-use Hint dialog is laid out from the heights its texts really
render at (`hintDialogLayout`), because a fixed panel let a six-line
body run over its own buttons.

## Considered Options

- Move the Maze's frame in the content module (centre y 340 → 440) and
  re-derive the generator's coordinates: rejected. The frame is ADR
  0004's shared geometry and every Maze, Route and golden file is
  written against it; a presentation offset buys the same screen for
  none of that churn.
- Put Back and Hint at the bottom, within a thumb's arc: rejected. A
  stray touch on Hint spends a Hint, and the cost is not recoverable;
  the top of the screen is where a secondary action belongs.
- Keep the 64-unit hit areas and grow only the drawn frames: rejected —
  the review's measurements are of the *hit* areas, which were the
  problem.
- Taller logical stage for tall phones (1000 → ~1220 units): deferred,
  not rejected. It changes what every Maze looks like at once, so it
  wants its own decision and a real-phone comparison.

## Consequences

- `src/style.css` gives the stage the phone's full width (`4px 2px 8px`
  body padding) and its reduced-motion block uses `transition: none`
  rather than a tiny duration: a transition on every property made
  Phaser measure a stale canvas and mis-map the first gesture of every
  Maze for anyone with the preference on.
- The scene refreshes Phaser's pointer mapping every 100 ms and makes the
  canvas again when its real size has moved on, so a canvas moved by any
  style cannot take gestures where it used to be.
- `SPOUT_HIT_RADIUS` is 48 stage units (53–65 CSS px on supported
  phones), and `tests/release-feel.test.ts` pins its on-screen size.
- The results text, the fail banner, the celebration and the hint
  highlight are drawn in the Maze layer, so they move with the Maze
  rather than needing their own offsets.

## Amendment (2026-12-16): the Maze draws 76 units lower, not 100

Ticket #96 (the UI-review spec's vertical rhythm) rebalances the play column: with the offset at 100 the Maze's lowest possible ink — a **Paddle** tip at its 240-unit reach plus half the scene's 5-wide stroke, or a rim arc — sat 3.5 stage units above the results **card**'s top border, close enough that antialiasing merged the two on a phone (the screenshot that began the review), while a dead band sat between the header block and the Maze's top. The offset drops to 76: the drawn centre moves from 44% to ~42% of the stage height, the card gains a ≥ 24-unit breathing band against the Maze's worst-case ink, the Maze's top ink still clears the Maze's name, and the Spout's tap circle still leaves the HUD buttons by construction. What a player feels is pinned twice over: `tests/layout.test.ts` holds the breathing-band invariant at the layout arithmetic, and `e2e/maze-card-seam.spec.ts` reads the composited pixels above the card's border on a day Results. Everything this ADR protected stays protected — the Maze's coordinates, and everything derived from them (generator, solver, Route, physics, golden tests), are untouched; the gesture mapping subtracts the same offset it draws by.

## Amendment (2026-12-16): the targets grow to 96 stage units

Ticket #95 (the UI-review spec's comfortable targets) supersedes the 88-unit figure above: the hit areas grow to **96 stage units** and the visible frame stays 64. At the stage's fit-width sizing, 88 units rode Apple's 44 pt minimum on the narrowest supported phone — a hair over it, with nothing left for a taller safe-area inset — so at 96 units every target is ≈ 53 CSS px on a 320 × 568 phone and ≈ 59 px on a 360 × 640 one, clearing Apple's 44 pt and Material's 48 dp minima with margin. The extra height is invisible margin below an unchanged-looking frame, and the consumers were checked, nothing else moves: the results row's buttons (bottoms at 888 + 96 = 984) stay inside the results card (bottom 990), the HUD buttons grow downward while the Spout's tap circle keeps its clearance (the mis-aim pin stays outside), and the Hint dialog's buttons grow inside a panel that is clamped on-stage. `tests/layout.test.ts` pins the 96-unit floor, the row's containment and the per-phone 44 px minima.
