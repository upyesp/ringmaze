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

## Amendment 2026-12-10: the requirement is a fixed gap size, not an arc floor

Looking at the shipped build, the product owner accepted the innermost
walls' gap sizes and rejected the growth: because the generator drew
every wall's Gates at roughly the same *angle*, a Gate's arc — and the
gap a player sees — grew with its ring, until a Rim Gate spanned about
three times what a home Gate did. **The requirement is redefined: every
wall's Gates are cut at a small fixed band of arc lengths — the same
band for every Gate on the wall — so gaps no longer grow with their
ring.** The minimum gap above is unchanged and stays the safety net
beneath every band.

The bands are not one number, because each wall's passage has its own
measured physics floor, and the floors themselves grow with the radius:

- The **home wall** keeps the reference size, 36.4–44.8 units — the
  size the owner picked as good.
- The **rim Gates** are cut at 57.2–66 units. The Spout's kick carries
  the released Ball sideways about 12 units while it crosses the Rim,
  and the wall's chord pieces overhang each Gate mouth by their 25%
  overlap (ADR 0015's own drawing rule), so a 44-unit Gate — the fixed
  size — let the kicked Ball land on the Rim's face instead of through
  the Gate. Measured: 44-unit Gates strand the Ball outside the Rim;
  57.2-unit Gates pocket the drop cleanly, and every rim Gate serves
  every entry alignment, so the floor binds them all.
- The **moat wall and its Transfer Gates** keep version 1's coupled
  ranges (66–78 and 46.8–57.2 units). They are one passage: the aligned
  drop threads both walls in one falling slide, and the slide needs
  version 1's per-Gate variance — every uniform band tried there, from
  the fixed size up to version 1's own maximum with the moat one
  clearance wider, left at most 9 of the thirty curated Mazes solvable,
  while version 1's drawn ranges solve all thirty. The moat Gate must
  also stay wider than its Transfer Gate by the 0.04-rad anti-sneak
  clearance, which floors the pair together.

**Generator version 2** (ADR 0002's rule: a change to output is a new
version) keeps version 1's placements bit for bit — the RNG stream is
untouched, so every seed keeps its Gate angles, Paddle angles, Traps
and Pockets, and every Maze keeps its identity — and changes only how a
rim Gate's drawn half-angle is read: as a fraction of the wall's draw
range, mapped onto the rim band, cut at the Rim's radius. Version 1
stays frozen and named; version 2's output is pinned by golden tests.

**The curation ran again** (spec: seeds are kept only when solvable,
never a straight drop, and within their Tier's Pars band). Warm-Up is
unchanged. Traps swaps mistral (Pars outside the band) for 9-volt, and
zephyr-42 (whose checked-in route proved platform-fragile — its home
step's measured rest is a tick-boundary flip between CI's Ubuntu and
macOS, a 0.004 rad swing no honest pin window survives) for spindle.
Against the Clock swaps spindle (no route there) for aldford and
9-volt, and oubliette moves to number 10 while quixotic is no longer
reached.
**The storage version moved** (the storage contract: a generator change
that alters seeded output is a storage-version change), so bests earned
on version 1's Mazes never masquerade as version 2's.
