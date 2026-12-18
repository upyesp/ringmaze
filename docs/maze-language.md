# The Maze file language

A **Maze file** is the definitive definition of one **Maze** (GLOSSARY):
a short text file that places every element of the puzzle. The game
builds each shipped Maze only by parsing its file (ADR 0020); nothing
generates content at runtime.

The language is built for a reader, not a machine: one element per line,
English words, whole numbers only. Anyone aged 10–90 should be able to
read a file and find the Trap that keeps swallowing their Ball.

## An example

`warm-up/01.maze`, the first Maze:

```
# Maze 1 · Warm-Up · transcribed from seed "quiet-harbour" (generator v4)

maze 1
tier warm-up

# --- Outer Ring ---
gate rim        at 0, span 23
gate rim        at 93, span 21
gate rim        at 314, span 23
gate moat-outer at 152, span 27
gate moat-outer at 96, span 29
gate moat-outer at 309, span 28
paddle outer    at 129

# --- Inner Ring ---
gate moat-inner at 96, span 23
gate home       at 234, span 34
paddle inner    at 265

# --- Fixed parts (never turn) ---
blocker at 20
pocket at 0
```

The lines starting with `#` are comments — section headings for a human
reader. The loader ignores them, so a file may order its lines freely
and add its own notes; everything else is one placement per line. That
block is the shipped file, character for character, and a test keeps it
that way: if the Maze changes, this page changes with it.

The other Tiers add lines, nothing more:

- Every Tier above **Warm-Up** adds `trap at 157, span 22` lines: a Trap
  is a sector of the Outer Ring's floor, and it turns with the Ring.
- Most Mazes above Warm-Up add a second `blocker at 340`, the mirror rim
  holder on the other side of the Spout. (Four Traps Mazes keep one.)
- **Ramps** adds `jump from 140 to 164` (and a mirror pair the other
  way round the clock).
- **Against the Clock** adds `timer on` to the header.
- **Black Hole** adds `gravity centre` to the header.

## Custom Mazes

A player-authored **Custom Maze** (ADR 0022) is a file in this same
language with two additive header lines: `custom <id>` marks it as
player-authored and carries its stable identity — 6–16 lowercase
letters and digits, the key its results and Bests survive under — and
`name <text>` carries the author's **Maze name** verbatim. The
language version stays 1: played files carry neither line and parse
exactly as before, and an old build fails loudly on the new lines,
which is acceptable — the played set never travels.

```
# my first custom maze — a gentler Warm-Up

maze 1
tier warm-up
custom 7k3f9a
name My Gentle Warm-Up

# --- Outer Ring ---
gate rim        at 0, span 30
gate rim        at 120, span 26
gate moat-outer at 200, span 30
paddle outer    at 60

# --- Inner Ring ---
gate moat-inner at 200, span 26
gate home       at 100, span 30
paddle inner    at 300

# --- Fixed parts (never turn) ---
blocker at 40
pocket at 0
```

One parser validates both kinds: at most one `custom` line and one
`name` line, the id's charset enforced, the name carried as written.
The played set's builder refuses a custom-marked file loudly — its
contract stays curated-only, so no solve ever runs at launch. A
custom file round-trips through the writer byte for byte, like every
shipped file.

## Day Mazes

A **Day Maze** (ADR 0025) is a file in this same language whose header
declares `collection day` instead of a `tier` line: it is built to the
Warm-Up Tier's rules — no Traps, no Timer, gravity down — but belongs
to no Tier. Its `maze` line is the day number it offers (Jan 1 offers
Day 1; Feb 29 offers Day 60, which non-leap Mar 1 offers too). A Day
Maze is never a Template and never Custom: a Tier line and a
`collection` line cannot both appear, and the parser refuses a
`custom` or `name` line on a Day file. The loader builds a Day Maze
with the Day collection's mechanics — no Timer, gravity down the
screen — and every parsed file's identity exposes its collection
beside its Tier and number.

## Positions and widths

- **Positions** are whole degrees, counted **clockwise from 12 o'clock**:
  `at 0` is straight up, `at 90` is 3 o'clock, `at 180` is 6 o'clock.
  Negative angles never appear — 340, not −20.
- **Clock aliases**: `at 3 o'clock` means `at 90`; hour words map to
  `hour × 30` degrees (`12 o'clock` = 0). Files may mix degrees and
  clock words freely. Nothing finer than an hour exists — no "quarter
  past"; write the degrees for anything off the hour.
- **Widths** (`span`) are whole degrees of arc. A Gate's span is its
  full opening; a Trap's span is its full sector.

## The lines

| Line | Meaning |
| --- | --- |
| `maze 7` | The Maze's number within its Tier (the Gallery's numbering). |
| `tier warm-up` | One of `warm-up`, `traps`, `against-the-clock`, `dense`, `ramps`, `black-hole`. |
| `collection day` | The file is a **Day collection** Maze (ADR 0025), its `maze` line the day number it offers. A file declares one collection — a `tier` line or this, never both. |
| `custom 7k3f9a` | The file is player-authored (ADR 0022) and `7k3f9a` is its stable identity: 6–16 lowercase letters and digits. Played files never carry it. |
| `name My Maze` | The author's **Maze name**. Optional, carried verbatim; without it the session names the Maze ("Custom 1", …) — the default is not the parser's. |
| `timer on` | The Attempt carries a Timer (Against the Clock files only). |
| `gravity centre` | Gravity pulls toward the centre (Black Hole files only). Absent means down the screen. |
| `gate WALL at D, span S` | An opening of `S` degrees centred at `D` in wall `WALL`. |
| `paddle outer\|inner at D` | The Ring's radial paddle, pointing at `D` when the Maze loads. |
| `trap at D, span S` | A Trap sector on the Outer Ring's floor. |
| `blocker at D` | A rim holder: where a caught Ball waits (never turns). |
| `pocket at D` | The hub funnel above Home (never turns). Every Maze has exactly one, at 0. |
| `jump from A to B` | A fixed Ramp/Chasm pair: the Ball takes off at the cliff at `A` and lands where the floor resumes at `B`. |

Anything from a `#` to the end of the line is a comment; blank lines are
free. Header lines (`maze`, `tier`, `collection`, `custom`, `name`,
`timer`, `gravity`) come first, then the Rings' lines, then the fixed
parts. A custom file's canonical header reads identity → authorship →
mechanics: `maze`, `tier`, `custom`, `name`, then the Tier's flags; a
Day file's reads `maze`, `collection day`.

### Walls

Four wall words name where a Gate is cut; the wall implies which Ring
turns it:

| Wall | Radius | Ring |
| --- | --- | --- |
| `rim` | 220 | Outer Ring — these are the Entry Gates. |
| `moat-outer` | 150 | Outer Ring — Transfer Gates and the return path. |
| `moat-inner` | 130 | Inner Ring — the Transfer Gates' inner half. |
| `home` | 70 | Inner Ring — the Gates above Home. |

A `moat-inner` Gate must share its exact angle with a `moat-outer` Gate:
a Transfer passage pierces both moat walls on the same radial line, or
there is no passage. Exactly one `gate rim` sits at `at 0` in every
Maze — the Entry Gate under the Spout, so a fresh Maze can be released
without turning.

### Jumps

`jump from A to B` reads in the Ball's direction of travel: it climbs
the **Ramp**, leaves the **cliff** at `A`, flies the **Chasm**, and
lands where the floor resumes at `B`. Which way round the clock the
travel runs (from A to B the short way) picks the pair's side; every
Ramps Maze carries one pair per side. The Ramp's length, its rise, and
the channel it sits in are shapes from the recipe below; the Chasm's
width is the Maze's own choice — it is `B − A` (the short way). A
faster Ball flies it; a slower one falls through.

## The shared recipe

Files place; the recipe shapes. These numbers are identical in every
Maze and live in `src/content/recipe.ts` — they are in the language's
specification, not repeated in the files:

- **Frame**: wall radii 220 / 150 / 130 / 70; hub post radius 20;
  centre (281.25, 340); the Spout 24 units above the rim at 12 o'clock.
- **Blocker lips**: ±0.09 rad wide (about ±5°), spanning the Outer Ring's
  channel (radius 150 to 220).
- **Pocket lips**: ±0.35 rad wide (about ±20°), spanning radius 20 to 88.
- **Paddles**: the Outer Ring's spans radius 154–240; the Inner Ring's
  74–126. One paddle per Ring.
- **Traps**: sectors spanning radius 160–210, Outer Ring only.
- **Jumps**: the Ramp rises 12 units inward across a 0.22 rad
  (≈12.6°) climb, in the Inner Ring's channel floor (radius 130).

## Rules the loader enforces

The loader is strict but friendly: a file that breaks a rule fails to
load with a plain-English error naming the line. It checks the grammar,
whole degrees, and:

- exactly one `maze` header, and exactly one identity line — a `tier`, or `collection day` for a Day Maze (ADR 0025), never both;
- at most one `custom` and one `name` line, the id 6–16 lowercase letters and digits (custom files only; ADR 0022; refused on a Day file);
- `timer on` present exactly when the collection has a Timer, `gravity
  centre` exactly when its gravity is radial (the Day collection: neither);
- exactly one `gate rim` at 0 (the Entry Gate);
- every `gate moat-inner` angle matched by a `gate moat-outer` angle;
- exactly one paddle per Ring, and exactly one `pocket`, at 0;
- jump envelopes, Trap and Gate spans within sane ranges.

Whether the Maze is *good* — solvable, no straight drop, Pars in its
Tier's band, every opening visible — is not the loader's job: that is
Curation's (GLOSSARY), and the content tests pin it for all 60 files.

## Degrees to radians

A file degree `D` becomes the model's ring-relative angle
`wrapToPi((D − 90) × π / 180)` (the model's 0 is 3 o'clock, angles
increase clockwise on screen). A span `S` becomes a half-angle of
`S × π / 360`. The conversion is exact in floating point and
deterministic across platforms (ADR 0001).

## The round trip

Writing a Maze back to text is a fixed point of reading it: a file's
own Maze, written out again, reproduces the file byte for byte. That is
what lets the authoring CLI (`pnpm mazes:transcribe`) run repeatedly
without churn, and what tells a reviewer that nothing in a Maze escapes
its file. A test pins it for all 60 shipped files, and a hand-written
custom file (ADR 0022) and a Day Maze's file (ADR 0025) are fixed
points too: the editor's on-screen state is always a file the game can
load, unchanged by a save-and-reopen.

## Provenance

The first comment line names the Maze, its Tier and — for the 60
transcribed Mazes — the seed it was transcribed from. The seed is
history, not definition: after a nudge repair, regenerating from the
seed no longer reproduces the file. The definition is the file.
