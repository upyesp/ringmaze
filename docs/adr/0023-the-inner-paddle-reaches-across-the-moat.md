# The Inner Paddle reaches across the Moat

The **Moat**'s rescue was one-sided. A **Ball** beached in the **Moat** waits, per the **GLOSSARY**, "for the return **Gate** to hand it back to the **Outer Ring**" — but the return **Gate** is a hole in a wall the **Ball** is lying against, and until the right **Ring** turns it under the right spot, the **Ball** is beyond every **Paddle**: the **Inner Paddle**'s tip stopped at radius 126, mid-**Moat**, and a **Ball** resting on the **Outer Ring**'s inner wall's moat face (radius 148, the wall's body spanning 148–152) lay 22 units past it. Players swept the **Inner Ring** across a beached **Ball** and watched the **Paddle** pass under it — the gesture that should read "I'm collecting you" collected nothing. Settled 2026-12-14 from player feedback; the squeeze rule that shares the face is ADR 0024, and the played set was re-solved as it stands (ADR 0020's files, nudges and all) with the new reach.

## The rule

**The Inner Paddle spans the full Moat — from the hub wall (radius 74) to radius 144, one unit clear of the Outer Ring's inner wall — and its physics body passes behind the Inner Ring's own wall through a slot.** `RECIPE.innerPaddle.outerRadius` moves 126 → 144; the body is built as two radial segments, `[74, 126]` and `[133, 144]`, skipping the band `126–133` around the Inner Ring's outer wall (128–132).

The two segments answer the two halves of the problem:

- **The carrying segment stays exactly as it shipped: `[74, 126]`.** A **Ball** carried along the Inner **Ring**'s **Channel** rides in the wedge of face and wall — its surface rests on the wall's face while the face pushes it — and the face's end-cap position decides when the ride releases. Measured: a face whose body reaches into the wall band (any tip ≥ 130) wedges the ride ~1 rad longer, the **Ball** misses its **Chute** seat, and the carry's driver laps; a face ending at 126 seats cleanly in 3.6 rad. The carrying segment therefore keeps the recipe's original tip to the unit, and every shipped **Route** replays.
- **The sweeping segment `[133, 144]` lives in the Moat**, one unit clear of the Outer Ring's inner wall's body (148–152). A Moat **Ball** rests no deeper than the wall's moat face (148): its centre never passes 141, inside the segment's reach. The slot band itself (126–133) is unreachable by any **Ball** — the wall occupies it — so no rest exists that the gap strands.

The model span (74–144) drives the draw and the file language; the scene draws the face full-length and the wall renders over it, so the crossing reads as the face passing behind its own wall. The tip's body never touches the Outer Ring's wall (141–147 against 148–152), and a **Ball** resting in a **Blocker** — against the same wall's channel face at 152 — stays beyond reach: the sweep rescues the **Moat**, never the **Channel**.

## What it changed in play

- **The Moat is sweepable.** Turning the **Inner Ring** now collects a beached **Ball** directly — the return **Gate** remains the gentle path, not the only one.
- **The physics-spike fixture had to move.** Its inner **Ring** parked at `π` put the extended tip (ring-relative 2.2, so at 9 o'clock, on the slide path) in the sliding **Ball**'s road: the Ball dammed against it mid-test. That dam is the feature working; the fixture now parks the **Ring** at `π − 2.2`, tip clear of the slide path.
- **Content moved with it, not away from it.** Because the carrying segment is byte-for-byte v1's face, the sixty **Maze files** re-solved to pars within a whisker of the checked-in ones (every Tier's maximum rotation par unchanged to a tenth) — the files stand as shipped, nudges and all, and only the checked-in pars and **Routes** were refreshed from the files as they stand (a file-mode transcription, not a re-curation).

## Considered Options

- **Reach the wall's centreline (150), body and all.** The first attempt: the face's body crossed BOTH wall bands, and the physics engine — whose paddle is a teleported static body — was fine with that, but the Ball was not: the face's end-cap inside the wall band forms a wedge corner with the wall, the carried Ball's ride wedged ~1 rad longer, the Chute seat broke, and every Tier's rotation pars inflated past their bands (25 of 60 Mazes outside; two needing gate nudges). Rejected: the rescue must not retune sixty Mazes.
- **A face tip at 148 (the wall's moat face).** Same wedge problem on the channel side, and the fit at the deepest rest is exactly zero. Rejected.
- **Keep 126 and teach the return Gates to come sooner.** More content surgery per **Maze**, and the gesture still reads wrong: the **Paddle** visibly passes under a **Ball** it should carry. Rejected.
- **A second, moat-only paddle part.** A new part in the model, the file language, the editor, the **Solver** and the draw for one rescue. Rejected: the existing **Paddle** already owns the gesture.
- **Cut a Gate in the Inner Ring's wall at the Paddle's angle.** A hole the **Ball** can use — a free ride into the **Moat** from every **Maze**. Rejected; the slot is the wall's to hide, not the Ball's to use.

## Consequences

- The checked-in pars and **Routes** were refreshed from the files as they stand; the files are untouched (ADR 0020), and the content tests re-pin pars, **Routes** and the generator's golden pins (the digest covers the recipe-fed paddle span, so it moved with this deliberate change).
- The **Solver**'s plans are unchanged where the **Ball** stays in the **Channel**; plans that bank on the tip *not* reaching the **Moat** re-solve under the new reach.
- The **squeeze** rule (ADR 0024) shares the face: the sweeping segment meets **Moat** rests, and the **Outer Paddle** — whose body already spans the **Blocker** band — remains the face that pins **Blocker** **Balls**; the Inner Paddle's tip cannot reach a **Blocker** lip.
- Tests: `tests/squeeze-pop.test.ts` pins the 74/144 span, the sweep that collects a moat rest, and the lip rest untouched by a sweep; `tests/physics-spike.test.ts` pins the fixture parking.
- GLOSSARY: **Moat**, **Paddle**.
