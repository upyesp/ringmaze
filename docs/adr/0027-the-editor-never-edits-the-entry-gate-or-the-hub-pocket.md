# The editor never edits the Entry Gate or the hub Pocket

Pete's editor review (2026-12-18) had the editor board showing selector circles on every part, including two the player must never move or remove: the circle just below the **Spout** (the **Entry Gate**) and the circle in the centre of the centre pocket's jaws (the hub **Pocket**). Every Maze is built on those two — the Entry Gate admits the Ball from the Spout (GLOSSARY), and the hub Pocket is the Maze's centre pocket, which the language pins at 12 o'clock. Dragging the Entry Gate away or deleting either part doesn't author a variant; it breaks the Maze.

## Decision

The editor treats them as **structural parts**: no marker is rendered for them, and the hit-area rule skips them, so a pointer-down on either behaves as open water — nothing is selected, nothing drags, and Remove can never target them. Every other part keeps its resting selector circle (that layer was briefly hidden wholesale in d4908cd; restored except for the structural two). The rule lives in one predicate, `isStructuralPart` (editor-surface), read by both the marker layer and the hit areas — the ONE geometry stays one.

## Considered Options

- **Hide all resting markers** — what d4908cd shipped; over-broad, reverted same day.
- **Leave them draggable with loader refusals** (the Pocket's 12-o'clock pin) — the Entry Gate had no refusal story, and refused drags still read as "this is editable, the editor just said no".
- **Structural parts take no grab** — chosen: the board shows exactly what the player can edit.

Settled 2026-12-18 from Pete's review.
