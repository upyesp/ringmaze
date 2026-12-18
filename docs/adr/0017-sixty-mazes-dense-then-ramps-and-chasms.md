# Sixty Mazes: the Dense and Ramps Tiers

The played set grows from thirty to sixty **Mazes**: three new Tiers of ten after Against the Clock — Dense, Ramps and Black Hole (ADR 0018) — keeping everything that works. Each Tier still introduces exactly one mechanic, every Maze is solver-verified and curated by the same criteria (solvable, minimum gap (ADR 0015), not a Straight drop, Pars in the Tier's band), and the same headless-replay guarantee stands behind all sixty Routes. Dense pushes the existing knobs — more Gates, Pockets and Traps than Against the Clock, no Timer. Ramps adds the first genuinely new physics since launch.

## Ramps and Chasms

A **Chasm** is a gap in the floor of a **Channel**'s lower reach — the one opening a rolling Ball cannot use: it falls through and is **Lost**, riding ADR 0014's existing fail path (same banner, same automatic Restart). A **Ramp** is a fixed inclined arc beside it, which flings a fast Ball across; like a **Blocker**, it belongs to no **Ring** and never turns. The **Jump** is the player's work: spinning a **Ring** drags the Ball along its **Channel** — the same friction momentum that already lets it climb — until it takes the Ramp fast enough to land beyond the gap.

Jumps are mandatory: every curated Ramps Maze's **Route** crosses at least one **Chasm**, and the Solver's headless replay validates every jump before the Maze ships — the Pars price the speeding-up turns like any other rotation. Every Chasm ships with its Ramp; a Maze carries one or two pairs, and an extra pair may sit off the Route as a pure **Hazard** — the Solver plays with Chasms in place exactly as it plays with **Traps**.

## Considered Options

- One 30-Maze gauntlet Tier instead of three: breaks the per-Tier mechanic model and the curation pipeline's shape. Rejected.
- Chasms as optional shortcuts, always avoidable by rolling: a milder, forgettable Tier. Rejected — the Tier's point is the Jump.
- A new fail kind for Chasms, with its own banner: no gain over reusing **Lost**. Rejected.

## Consequences

- **Lost** changes for every Tier, one clause (superseding the edge of ADR 0014's first reading that called the same rests "in play"): a **Ball** that settles below the **Maze**'s centre — on the moat bowl's bottom or on the **Rim**'s floor — is **Lost**, through the same shared fail path (banner, restart delay). Nothing brings it back into a route (the route driver has always ruled these states failures); the Chasm's fall-through lands exactly there, which is what makes the Jump a real speed gate. Above the centre the same rests stay in play — the entry drop's stall against the rim **Pocket**'s lip is the state the drop turn collects, and an alcove Ball can be ploughed back out. **Superseded by ADR 0021 (2026-12-13):** both rests below the centre are in play — the Rule kills them in ordinary play — and the **Ball** is **Lost** only when it is below the Maze's lowest part. A Chasm's fall now lands the Ball in the Moat, which is on the board; the Jump's lethality is a separate decision recorded there.
- The generator changes, so it takes a new generator version and the existing thirty Mazes reproduce identically (ADR 0002's rule) — version 4 is version 3 bit for bit for the shipped Tiers, under version 4's name. Existing Tiers, Traps, Gates and Timers are untouched.
- The count ranges hold or rise from Warm-Up through Dense; Ramps and Black Hole hold one home Gate each (the chute-and-orbit endings must be the only way Home) — and Black Hole holds one Transfer passage, so its home Gate's placement is exact relative to the one aligned drop line. Dense may add a fourth **Pocket**; its rim extras keep clear of it.
- The Pars bands are set per mechanic rather than by a rising floor: Dense's extra Transfer passages shorten routes (its band sits at Traps' level), the Jump is mandatory in every Ramps route by construction, and the pull gives Black Hole its difficulty (pars.ts). Ceilings stay near the older ones.
- The **Tier Unlock** banner: when a Tier's tenth Maze earns its first Star — the moment every Maze of the Tier has one — the celebratory banner names the next Tier, once, on all five boundaries including the two that already existed. The once-per-boundary flag is tracked with the **Bests**, so it persists and resets with them, like everything else the player owns (ADR 0008).
- At Maze sixty the existing completion Celebration becomes the finale, with mastery copy instead of an unlock announcement.
- Candidate seeds are themed per Tier (crowding for Dense, flight for Ramps, cosmos for Black Hole), approved by the owner on 2026-12-11; where curation rejected enough of a Tier's twelve to leave it short, same-theme spares were added (Ramps: trampoline, slingshot, hang-glider; Black Hole: singularity, event-horizon, cosmos, eclipse, comet, meteor).
- One new sound, following ADR 0012's synthesis pattern: a whoosh when the Ball takes a **Ramp**. Black Hole Mazes stay sonically identical to every other Tier — the pull is silent.
