# Every Maze is laid out for the route it shares

Under gravity the Ball ends a turned drop at the bottom of the Inner Ring, and only the Paddle can bring it back up to the hub Pocket: in 24 seed/Tier probes, 42 of 44 routes that skipped the carry failed. The carry costs about half a turn whatever the layout, but the home turn after it is short only when the home Gate lies just behind the lip the carried Ball rests against, away from the Paddle; otherwise the Gate has to lap the Ring. So generator version 1 does not draw the Inner Paddle's angle or the first home Gate's angle at random. It sets the Paddle just clockwise of the Inner Ring's bottom once the first Transfer Gate is under the rim Pocket, and the first home Gate a little counter-clockwise of where that carry leaves the Ball. Across the same eight warm-up seed words, Pars went from 4.8–8.8 radians with random angles to 4.2–6.3 with these.

## Considered Options

- Random Paddle and home Gate angles, leaving the solver to find whatever route it can: a Maze's Par then owed more to layout luck than to its Gates, with home turns of up to 4.8 radians. Rejected.
- Narrowing the physics frame so the drop lands in the hub Pocket unaided: changes the spike-validated physics for everyone. Not taken in this ticket.

## Consequences

- The layout follows from the solver's model of the route. If the physics constants change, the placement may need to change with them — as a new generator version.
- Later home Gates and the Outer Paddle stay random. A second Transfer Gate can still force a long carry; that shows up as a high Par, not as a discard.
