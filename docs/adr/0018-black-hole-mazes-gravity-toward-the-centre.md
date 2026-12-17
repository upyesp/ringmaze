# Black Hole Mazes: gravity toward the centre

The final Tier replaces vertical gravity with a constant pull toward the **Maze**'s centre — the same strength as the vertical pull everywhere else, always aimed at the centre. The classic ending survives in the sense that matters: the **Chute** at 12 o'clock is where a radial pull points straight down, so the aligned drop — Entry, Transfer and a home **Gate** on the vertical radius — plays exactly as it does in every other Tier, and the shared **Route** shape is unchanged (ADR 0004 needs no amendment). A new solver mode prices Routes through the radial physics under the same headless-replay guarantee as every other Tier.

## The orbit ending (a discovered correction, 2026-12-11)

The first implementation kept the promised chute-seat ending, and the headless replay disproved it: under a radial pull the dropped Ball **never settles**. The innermost wall's valley is a circle with no lowest point, so the Ball — arriving with the fall's momentum on a nearly frictionless floor — orbits it, laps the whole Maze, and crosses whatever opening it meets. A home Gate mounted on that wall is always crossed uninvited; the Chute's lips shield only their own span, and the Rings' turns expose any Gate placed there. **No placement makes the chute-seat ending reachable.**

The shipped ending is the orbit's: after the drop, the player turns a home **Gate** onto the circling Ball's path, and the Ball drops through it — often spectacularly, one lap later. The route keeps its classic shape (Entry, Transfer, drop, home turn — the carry step simply does not exist in this Tier), and the Tier Unlock banner, Hints and Pars all read it as they read any route. One placement rule makes it sound: the home Gate sits half a Maze away from the Ball's landing line (the generator's lag rule), and the route driver's carry — which does not exist here — is replaced by an orbit wait; see `simulate.ts`.

## Considered Options

- Inverse-square pull, stronger near the centre: realistic, but violently unstable close to the **Hub** — brutal to solve, tune and play. Rejected.
- Any home **Gate** admits the Ball (the Hub pulls it in): the purer black-hole fantasy, but it discards the home-Gate ending and the shared Route shape. Rejected by the owner.
- A weaker-than-vertical constant pull: Pars and feel would drift from every other Tier. Rejected.
- Damping the orbit (per-Tier floor friction) so the Ball settles into the **Chute** as first promised: keeps the picture, at the cost of a Tier-specific force nobody can see — the Simulator said no, and the orbit ending plays better anyway. Rejected.

## Consequences

- **Lost** changes only in these Mazes: the below-the-centre test (ADR 0014) becomes pure distance — a **Ball** beyond the **Rim** is **Lost** wherever it sits, because an escaped Ball must stay a failed **Attempt** rather than a slow fall back into play.
- Presentation, inside these Mazes only: the **Hub** draws as a black hole — a dark core ringed by a slowly turning accretion ring in the Tier's accent — over a deep-space backdrop tint and a sparse, drifting starfield. The Ball, the **Rings** and the screen's chrome keep their look.
- One Transfer passage and one home Gate per Maze: with a single aligned drop line, the home Gate's placement is exact relative to it, and no sweep of the Rings can drop the Ball in uninvited.
- The orbit's Pars: routes run 2.5–6 radians (the drop, the home turn and the orbit's wait), inside the Tier's band with the ceiling at twelve.
- All curation criteria apply unchanged, and no Black Hole Maze carries a **Timer** — each new Tier owns exactly one mechanic (Dense: density; Ramps: the **Jump**; Black Hole: the pull).
