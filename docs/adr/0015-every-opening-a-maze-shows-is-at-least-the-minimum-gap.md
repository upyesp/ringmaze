# Every opening a Maze shows is at least the minimum gap, and one arc
rule draws, previews and builds them all

Traps 6 shipped with a rim the player could not read: its outermost wall
drew as a closed circle crossed by one hairline, 4.1688 stage units wide.
The rim's four Entry Gates were all still there in the model, the physics
and the solver — the Maze solved, its Pars and Route verified — but the
drawn wall hid them. The cause was two rules disagreeing about adjacent
Gates that overlap. The physics had always treated an overlapping pair as
one continuous opening (no wall piece between them); the play scene and
the gallery previews instead extended the pair's wall arc by a full turn
whenever the far edge landed at or before the near one, painting a
near-full-circle wall over every Gate in the wall. What remained visible
was the Gates' mutual overlap: Traps 6's 4.1688-unit crack. Seven shipped
Mazes (four seeds: bramble, sassafras, spindle, quixotic — Warm-Up 2,
Traps 1, Traps 6, Against the Clock 1, 4, 8, 10) had overlapping rim
Gates and drew that way; Against the Clock 8 showed a 15.3-unit crack,
Against the Clock 10 a 13.8-unit one, the brambles 29.9. On the product
owner's instruction the visible gap now has a floor, sized from Traps 6:
**the minimum gap is 4 × 4.1688 = 16.6753, adopted as 16.68 stage units**
(`MIN_GAP_UNITS`), and no Maze may show an opening narrower than it.

**One rule now decides where a wall is open.** `wallArcs` (and its
complement reading, `gateOpenings`) lives in `src/content/maze.ts` — pure
geometry, the model's own — and the play scene draws exactly its arcs,
the gallery previews mark up exactly its arcs, and the physics world
builds exactly its chord pieces: overlapping adjacent Gates merge into
one opening and contribute no arc; the piece that wraps ±π extends by a
turn. Before, each consumer kept its own copy of the pair walk, and the
bug lived in precisely the copy that had drifted. The arcs' starts stay
raw (never normalized): the physics is deterministic down to the float
(ADR 0001), and every piece angle keeps the exact value the pre-0015 code
fed Matter for Mazes that never had overlapping Gates — the shipped
Routes, Pars and stored bests are untouched.

**The floor is a content invariant, pinned.** `tests/content-gaps.test.ts`
walks all thirty played Mazes and the hand-made one and requires every
opening of every wall — a Gate, or several overlapping Gates merged — to
span at least `MIN_GAP_UNITS` at its wall's radius. Gap size is arc
length in stage units, not angle: the same half-angle is four times wider
on the rim (radius 220) than on the innermost wall (radius 70), and the
innermost wall's home Gates are the set-wide narrowest at about 36.5
units. The v1 generator's Gate ranges cannot produce a narrower opening
(its smallest possible Gate, a home Gate, is 36.4 units; a merged opening
is at least as wide as its widest Gate), so the floor asks nothing of the
shipped set — it pins, for every future generator version, the failure
Traps 6 demonstrated: a gap a player cannot see must never ship.

**The hit-area guides leave the production frame.** The scene also drew,
every frame, 1-unit "guide" circles at the two middle-wall radii and
around the Spout's tap target. Crossing every opening with a faint
hairline, they made even correct Gates read as cracks — Warm-Up 1's entry
Gate drew as a hairline under them — which is the same failure this ADR
exists to prevent. The rules the guides illustrated are the Session's and
are pinned headlessly; the drawing is gone from the frame, and the guide
hue stays in the palette for hand-checks to borrow.

## Considered Options

- Fix the generator so rim Gates cannot overlap (its separation check
  never saw the forced Entry Gate, and the ladder's own comment promises
  "openings never merge"). This is the root cause in the model, but v1 is
  shipped and frozen (ADR 0002): any change to its output is a new
  generator version — re-curation, new Routes and Pars, a progress-store
  version bump that wipes every device's bests. The seven merged openings
  play correctly and sit far above the minimum gap. Rejected for now;
  generator v2 should take it, and enforce the minimum gap at curation.
- Raise only the rim Gates' half-angles. The narrowest opening in the set
  is not on the rim — it is a home Gate at a third of the rim's radius —
  and the Traps 6 hairline was not a Gate at all. A rim-only floor treats
  the symptom and misses the invariant. Rejected.
- Patch each renderer in place, leaving the physics its own walk. The
  divergence between three copies is what hid the bug: the physics merged
  what the renderers painted over, so the solver shipped Mazes whose rim
  the player could not see into. Rejected — one rule, three consumers.
- Keep the guides but skip them across openings. More conditions in the
  draw loop to preserve a debug affordance nobody asked to see in play.
  Rejected; hand-checks can borrow the palette hue when needed.

## Consequences

- The seven overlap Mazes now draw their merged openings as what the
  physics always played: Traps 6's rim reads as three openings — the
  merged Entry pair (about 222 units), and its two other Gates (113 and
  103). The hairline is gone from all of them.
- No Maze's geometry, Pars, Route, Hints or stored best changed: the
  content pins (a fresh solve per Maze, thirty scored replays, golden
  generator output) pass unchanged, because the physics piece set is
  bitwise what it always was for walls without overlapping Gates, and
  overlapping Gates already merged there.
- The physics also inherits the merge rule for a wrap pair whose Gates
  overlap (its old loop would have built a full-circle wall). No shipped
  Maze has one; the rule is now the same everywhere it could arise.
- `tests/maze-preview.test.ts` pins one drawn gap per opening (not per
  Gate), `tests/content-gaps.test.ts` pins the floor, the tiling (arcs +
  openings sum to one turn) and that no drawn arc crosses an opening.
- GLOSSARY: **Gate**, **Wall** — the ADR's "opening" is a Gate, or
  several overlapping Gates read as one gap.

## Amendment 2026-12-10: fixed gap sizes, not a fixed arc

The build exposed what "at least the minimum" actually produced: the
generator drew every wall's Gates at roughly the same **angle**, so a
Gate's arc — the gap a player sees — grew with its radius, and a Rim
Gate spanned about three times what a home Gate did. The requirement is
redefined before this ADR's floor ever shipped: **each wall's Gates are
cut at a small fixed size band, the same band for every Gate on the
wall, so gaps no longer grow with their ring.** The minimum above
stays as the safety net beneath every band.

### The bands are the walls' measured floors

A single number proved impossible: each wall's passage has its own
floor, measured against the real game, and the floors grow with the
radius.

- **Home wall — 36.4–44.8 units**, unchanged: the reference size the
  product owner picked as good.
- **Rim Gates — 79.2–88.0 units**, down from version 1's 96.8–123.2.
  The Spout's kick carries the released Ball sideways about 12 units
  while it crosses the Rim, and the wall's chord pieces overhang each
  Gate mouth, so a 44-unit Gate — the fixed size itself — let the
  kicked Ball land on the Rim's face instead of through the Gate
  (measured: 44 fails, 57.2 pockets the drop). And a Gate near that
  floor makes the whole Maze's route **platform-fragile**: the
  pocketed Ball's arrival differs enough between CI's Ubuntu and macOS
  that checked-in Routes stop reproducing across platforms (CI caught
  drifts of 0.001–0.005 rad on home alignments, three orders above the
  route-pin window). 79.2-unit Gates cross cleanly and reproduce.
- **Moat wall and Transfer Gates — version 1's coupled ranges kept
  (66–78 and 46.8–57.2 units).** One passage: the aligned drop threads
  both walls in one falling slide, and the slide needs version 1's
  per-Gate variance — every uniform band tried there, from the fixed
  size up to version 1's own maximum with the moat one clearance
  wider, left at most 9 of 30 curated Mazes solvable, while version
  1's drawn ranges solve all 30. The moat Gate must also stay wider
  than its Transfer Gate by the 0.04-rad anti-sneak clearance.

### Generator version 2; storage version 2

Generator version 2 keeps version 1's placements bit for bit — the RNG
stream is untouched, so every seed keeps its Gate angles, Paddles,
Traps and Pockets — and changes only how a rim Gate's drawn half-angle
is **read**: as a fraction of the wall's draw range, mapped onto the
rim band, cut at the Rim's radius. Version 1 stays frozen and named;
version 2 is pinned by golden hashes.

The curation ran again: **every one of version 1's thirty Mazes kept
its seed and its number** — the same names in the same places; each
entry's Pars and Route re-pinned against fresh solves. Storage moved
to `ringmaze.progress.v2` (the contract: a generator change that
alters seeded output is a storage-version change), so bests earned on
version 1's Mazes never masquerade as version 2's.

### Consequences (amendment)

- The merge rule above is untouched: one `wallArcs`/`gateOpenings`
  still drives scene, previews and physics, and every opening any of
  them draws is at least the minimum — now also "no wider than its
  wall's band".
- Gap growth with radius flattens from roughly 2.7× (home → rim) to
  about 2.1×. Going lower is the entry drop's floor, not a rendering
  choice.
- The route-pin platform window (5 decimal places) is now a content
  gate: a Maze whose route reproduces only on one platform is a
  rejected Maze. zephyr-42 failed that gate at the 57.2-unit band and
  passes at 79.2.
- The deferred generator-side work is done, in generator version 3
  (issue #22): the forced Entry Gate now starts in its wall's placed
  set, rim separation reads whole arcs instead of centre windows, and
  no extra rim Gate may sit in the entry corridor — no two Gates of one
  wall can overlap, and an acceptance sweep over the played set plus a
  broad seed range pins it. Curation also rejects any Maze whose
  narrowest opening is below the minimum gap, so the floor binds at the
  pipeline and not only in the tests.
- The version 3 re-curation kept twenty-nine of version 2's thirty
  seeds, every one in its old place. Six Mazes re-drew — the three
  brambles, spindle, oubliette and quixotic, whose version 2 rims broke
  a new constraint — and five of them kept their seeds with re-pinned
  Pars and Routes. Against the Clock 10 is the one substitution:
  quixotic's re-drawn layout solves at a 0.50-rad Rotation par, under
  its Tier's 1.5 floor, so kestrel takes the slot. The other
  twenty-four Mazes regenerate version 2 bit for bit. Storage stays at
  the version the generator bump moved it to (`ringmaze.progress.v3`).
- `MIN_GAP_UNITS` stays 16.68: beneath every band, still never drawn.

GLOSSARY footer follows.
