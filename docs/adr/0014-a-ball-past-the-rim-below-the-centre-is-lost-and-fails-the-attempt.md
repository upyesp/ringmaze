# A Ball past the rim below the Maze's centre is Lost, and fails the
Attempt

**Superseded by ADR 0021 (2026-12-13) for the down-gravity Tiers.** The
rule here fires while the Ball is still in the Gate's mouth and needs the
centre line to spare the entry drop; the Ball is Lost now when it has
fallen out of the Maze — its centre below the Rim's bottom — which the
Enclosure's inside carries it to. The Enclosure paragraph, the fail path
and the Black Hole Tier's distance test all stand.

Spec v1 promised "the Ball is never lost or stuck", and listed any fail
state other than a Trap and an expired Timer as out of scope. The
Enclosure (ADR 0001) was to keep a slipped Ball in play for the Paddles
to plough back out. In play it does not: a Ball resting at the bottom of
the Outer Ring slips out the moment a rim Gate sweeps under it, gravity
holds it past the rim, and the Attempt stays live with a dead Ball — for
good, in Warm-Up, where no Timer runs. On the product owner's instruction
the Session now recognises that moment and ends the Attempt: a third way
to fail, after a Trap and an expired Timer (ADR 0007).

**The rule is geometric and fires at once.** A Ball whose centre is past
the rim — farther from the Maze's centre than the Outer Ring's outer
wall — and below the Maze's centre line is Lost: `ballLost` then
`attemptFailed`, and the snapshot's Ball state is `lost`. There is no
rest test and no delay, the same way a Trap is a fact about where the
Ball's centre is. Pinned: the Attempt fails within 2 stage units of the
rim, while the Ball comes to rest 13 units beyond it.

**The lower half is what lets the rule need no exceptions.** The Entry
drop is the one passage through the rim that stays in play, and it
crosses right under the Spout, at the top (measured: the released Ball
is past the rim for seven ticks, between −89.7° and −89.1°). Above the
centre gravity pulls a slipped Ball back in — a Ball squeezed into a
Gate's mouth pops back, the "plough" ADR 0001 described — and below it
gravity pulls the Ball away from the Maze. So "past the rim, below the
centre" is exactly "out of the Maze", with no Spout corridor to exempt
and no state to carry.

**The fail rides the path every fail shares.** `#failAttempt` ends the
Attempt, the fail window restarts the same Maze from the Spout after
`FAIL_RESTART_DELAY_MS` with clocks, Hints and Timer reset, and the
restarted Session is byte-identical to a fresh one — all inherited, and
pinned by `tests/lost-ball.test.ts`. The Enclosure stays: it keeps the
Lost Ball in view, resting past the rim, for the fail second. The scene
draws it as the ghost a swallowed Ball is, and the fail banner reads
"Lost!".

## Considered Options

- Fix the physics so a Ball cannot slip out — close the rim, or make an
  Entry Gate one-way. It changes every Maze's rim: the generator, the
  thirty shipped Mazes and their Routes, for a v1 that has shipped.
  Rejected for now; it wants a decision of its own.
- Drop the Enclosure and let the Ball fall out of view, as the toy would.
  Honest, but the Ball leaves the screen, the world has no floor, and a
  "left the stage" sensor is still needed. The Enclosure shows the
  consequence instead.
- Fail only once the Ball has come to rest past the rim. Slower to
  react, it needs a rest test and a timing constant, and a Paddle can
  pick the Ball up before it settles. Rejected.
- Leave it to the player's back button. Measured on the shipped Mazes: a
  Ball left beyond the rim comes back only under sustained deliberate
  turning — the Paddle has to carry it right round, and in the half
  where gravity helps it the Ball runs ahead of the Paddle onto a rim
  Gate near the top — and in Mazes with no rim Gate near the Paddle it
  did not come back at all. To the player it is a dead Ball with a live
  Attempt. Rejected.

## Consequences

- Spec v1's "never lost or stuck" bullet and its "no fail state other
  than Trap and Timer" are superseded by this decision.
- ADR 0001's Enclosure paragraph holds only above the Maze's centre;
  amended there.
- The spike's two carry tests used to pass with the Ball riding the
  alcove: their sweep brought a rim Gate under the resting Ball within
  its first quarter-turn, and the "carry around the Ring" they measured —
  the plateau near 2.9 rad — was the Paddle pushing a dead Ball outside
  the rim. They now run on a one-Gate rim the sweep never brings under
  the Ball, and the spike's Trap test parks its Trap on the loose Ball's
  real path, in the channel before the rim Gate it used to fly out of.
- The route driver (`src/content/simulate.ts`) is untouched. Its turns on
  the Outer Ring stop the moment the Ball leaves for the Moat, and it
  never turns while the Ball rests at the Outer Ring's bottom, so a Lost
  Ball is unreachable through its plans; a plan that somehow lost the
  Ball still fails, by its waits' timeouts.
- The shipped Routes and Pars are unaffected: the content pins (a fresh
  solve per Maze, thirty scored replays) pass unchanged.
- GLOSSARY: **Lost**.
