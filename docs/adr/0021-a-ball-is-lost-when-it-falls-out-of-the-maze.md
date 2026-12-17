# A Ball is Lost when it falls out of the Maze

The Lost rule has been the wrong shape since it was written. ADR 0014 ruled a **Ball** Lost the moment its centre passed the **Rim** below the **Maze**'s centre, because gravity there pulls it away from the **Maze** and nothing brings it back. ADR 0017 widened it, without asking what "in play" means: a **Ball** that *settled* below the Maze's centre inside the rim — on the moat bowl's bottom or the Rim's floor — was Lost after a quarter of a second at rest. That second clause fires on states a player is playing in, and it fires often.

## What it did in play (measured 2026-12-13)

Both complaints reproduce, on shipped content, with the game's own physics:

- **The Outer Ring's bottom.** A Ball rolls to the bottom of the Outer Ring's channel and rests against the inside of the Rim: `r = 211.4` where the Rim is `220`, polar `93–97°`, speed under 15 units/s. It is *on the board*, a Paddle-length from the Paddle that can move it, and a rim Gate sweeping under it is exactly the escape ADR 0014 describes. Fifteen ticks (0.25 s) later the Session ruled it Lost and the banner said "Lost!". Reproduced in three of forty "one gesture, then think" runs on Warm-Up 1, 3 and 7.
- **The Moat's bottom.** A Ball beached in the Moat at `r = 141` rests at the bowl's bottom against the Outer Ring's inner wall — the state the **GLOSSARY** describes as *"a misaligned drop runs to the Moat's bottom and waits for the return Gate to hand it back to the Outer Ring"*. It was ruled Lost in a quarter of a second, so the wait the glossary promises could never happen. Replaying all sixty Routes with a 200 ms pause before each gesture broke 19 of them, two by this rule.

Neither state is out of the Maze. The rest clause was guessing "beached" from geometry it cannot see: the same below-the-centre rest is a **Channel**'s bottom (in play), the **Moat**'s bottom (in play, waiting), or the floor a **Chasm** drops a Ball onto — and no threshold on speed and time can tell them apart.

## The rule

**A Ball is Lost when it has fallen out of the Maze: its centre below the Maze's lowest part — the bottom of the Rim.** Geometry alone, like a **Trap**: no rest test, no delay, no region, no lower-half exception.

The floor is the one line no Wall, Gate, Paddle or Pocket can reach past, and it is where gravity finishes: below it the Ball is off the board and nothing in the Maze can collect it. Everything on the board is in play however long the Ball lies there — a Channel's bottom waits for its Paddle or its Ring, the Moat's bottom waits for a return Gate, the rim Pocket's lip above the centre waits for the drop turn.

An escaped Ball is no longer Lost the instant it crosses the Rim. It leaves through a rim Gate, slides down the inside of the **Enclosure** (radius 242, ADR 0001), and crosses the Maze's floor at the bottom of the board — the same consequence a moment later, and in view the whole way.

## The Black Hole exception stands

In a **Black Hole** Maze the pull is toward the centre: nothing ever falls "below", and the Rim's floor is not where gravity takes a loose Ball. The Tier keeps its own rule (ADR 0018) — past the Rim plus a margin, wherever the Ball sits, with the entry corridor clear.

## Considered Options

- **Keep the rest clause and exempt the Outer Ring's channel.** It would have fixed the louder half and left the Moat's bottom dying, which is the same kind of resting place and the one the GLOSSARY promises as a wait. Rejected: two rules, one of them still guessing.
- **Keep the rest clause and lengthen the debounce.** Postponement, not a rule: a player who thinks for a second instead of a quarter gets the same "Lost!". Rejected.
- **Keep ADR 0014's "past the Rim below the centre".** It fires while the Ball is still in the Gate's mouth, needs the centre line to spare the entry drop and the plough-back, and calls a Ball Lost that a Paddle can still reach above the centre. The floor needs no exceptions — it is simply where the Ball ends up. Rejected as the rule; it survives as the shape of the Black Hole Tier's test.

## Consequences

- A Ball resting anywhere on the board is in play. An Attempt can hang with a still Ball until the player moves a Ring — the Moat's bottom waits for a return Gate, as the GLOSSARY has always said, and a Channel's bottom waits for a Paddle or a Gate. This is the point of the change; a Ball in play is the player's to lose, not the rule's to take.
- **A Chasm's fall is no longer fatal.** The hole is in a Channel's floor and the model drops the Ball through it into the Moat — which is on the board — so a mis-timed Jump now costs the carry, not the Attempt: the Ball waits in the Moat for a return Gate and the route resumes. The Ramps Tier's Jump was "a real speed gate" because of the rest clause (ADR 0017); under this rule it is a time and rotation cost. **If the Jump must stay lethal, it needs a rule of its own — a Ball that falls through a Chasm has left the Maze — and that is a decision, not an implementation detail.**
- The fail path is untouched: `ballLost` then `attemptFailed`, the same fail window, the same automatic Restart, the clocks frozen as before.
- ADR 0014 is superseded for the down-gravity Tiers (its Enclosure paragraph stands; its Lost rule does not). ADR 0017's Lost clause is superseded. ADR 0020's content is unaffected: no Route rests a Ball on the floor, and no Maze builds differently.
- Tests: `tests/lost-ball.test.ts` pins the floor rule, both resting places (the Moat's bottom, then the Outer Ring's bottom), the entry drop and the plough-back. The two resting-place tests fail on the 0014+0017 rule and pass on this one.
- GLOSSARY: **Lost**, **Enclosure**, **Chasm**.
