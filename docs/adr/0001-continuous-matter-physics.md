# Continuous physics with Matter.js

The Ball's motion (falling, rolling, being carried around by a turning Ring, climbing only when it carries momentum) is the heart of the game, and a hand-written discrete model would feel like a grid puzzle rather than a physical toy. We run the Ball as a rigid body under gravity in Matter.js, the physics engine shipped with Phaser 4, with Ring walls as rotating kinematic bodies, so that the behaviour the player feels is emergent rather than scripted.

## Considered Options

- Discrete Pocket-to-Pocket model with tweened turns: deterministic and cheap to verify, but loses the physical feel. Rejected.
- Phaser's Arcade Physics: too coarse for rotating circular walls. Rejected.

## Consequences

- Every generated Maze must be checked by a solver that models the same physics; Mazes the solver cannot solve are discarded.
- Rotation Pars must be tolerant of physics variation, because no two runs of the same route are identical.

## Amendment (2026-12-06): the physics spike (ticket #4)

The spike ran against Matter.js 0.20.0 with screen-down gravity and validated the
approach: every acceptance criterion is reachable with continuous physics and the
hand-made Maze below. No fallback model was needed. The walls are **static** bodies
repositioned each substep; Matter.js has no kinematic body type, so the original
"rotating kinematic bodies" phrasing is superseded. Ring rotation is capped at
0.03 rad per substep to keep a wall from tunnelling past the Ball.

### Construction that was validated

- **Session seam.** `src/session/physics-world.ts` owns the Matter engine, bodies
  and sensors; `GameSession` owns the rules. Neither `src/session` nor
  `src/content` imports Phaser or the DOM (enforced by the purity test). The
  Presentation draws only from the snapshot.
- **Fixed timestep.** `tick(dtMs)` accumulates real time and runs 60 Hz ticks, each
  split into two 8.33 ms physics substeps. Engine settings are fixed:
  `positionIterations = 6`, `velocityIterations = 4`, `constraintIterations = 2`,
  `gravity.y = 1`, `gravity.scale = 0.001`, sleeping disabled. No randomness or
  wall-clock time enters the physics.
- **Ball.** Radius 7, restitution 0.05, contact friction 0.001, static contact
  friction 0, air friction 0.01. Contact friction must stay far below the
  tangential pull of gravity so the Ball slides out of every wall it lands on.
- **Maze (hand-made test content).** Radii 70 / 130 / 150 / 220 around
  (281.25, 340); Spout at (281.25, 96). Walls are rings of 4-unit static chords
  (thickness 4); short chords keep their facet wells far shallower than gravity.
- **Spout cup.** A 0.53 rad ramp with a wall at its low end. The Ball rests wedged
  in the corner; release removes the downhill wall, so the Ball leaves with
  tangential momentum and skips the near-top dead zone. A wobble is 24 substeps
  of alternating horizontal velocity kicks; it never leaves the cup.
- **Pockets.** Fixed to the frame, not to a Ring, so Gates can turn underneath a
  held Ball. Rim Pocket at -π/2 + 0.355 (half-angle 0.09, radial 150–220) sits
  exactly where the entry drop lands; hub Pocket at -π/2 (half-angle 0.35,
  radial 20–88) catches the Transfer drop and feeds the innermost Gate.
- **Paddles.** Radial static walls fixed to a Ring. Inner: 2.2 rad, radial
  74–126; Outer: 2π/3 rad, radial 154–240. The tips stop short of the wall bands
  so a Ball pressed against a wall is swept by the leading face rather than
  pinched between the tip and the wall.
- **Transfer and return.** The Inner Ring's outer wall has exactly one Gate (the
  Transfer Gate, ring-relative π/3). The Outer Ring's inner wall has the Transfer
  Gate (π/3) and the return Gate (0). The **Moat** between them is 20 units wide
  (16 between wall faces). A drop can only enter the Moat through the Transfer
  Gate; a misaligned drop runs to the Moat's bottom (pressed against its outer
  wall) and waits there. Turning the Outer Ring to π/2 brings the return Gate to
  the bottom and hands the Ball back to the Outer Ring.
- **Enclosure.** A fixed arc at radius 242 outside the rim, with a 0.64 rad gap
  under the Spout. It keeps the Ball inside the Maze when it is pressed into an
  Entry Gate's alcove; Paddles reach into the 18-unit alcove and plough it back
  out. *(Amended by ADR 0014: that holds above the Maze's centre. Below it a
  Ball past the rim is Lost and fails the Attempt; the Enclosure keeps that
  Ball in view.)*
- **Home.** A fixed hub post of radius 20 at the centre; the sensor radius is 34,
  so a Ball resting on the post is Home. The innermost wall's Gate is ring-
  relative 0; turning the Inner Ring to -π/2 brings it under the hub Pocket.
- **Trap.** An annular sensor sector fixed to a Ring (it turns with the Ring).
  When the Ball's centre is inside a sector, the Ball is removed from the world
  and the events `trapEntered`, `attemptFailed` fire; the Attempt is failed.
- **Regions and events.** Region thresholds are the middle walls' centrelines
  (Inner < 130, Moat < 150, Outer otherwise); the Ball cannot sit near either
  threshold inside a channel, so every crossing is through a Gate. `gatePassed`
  fires on a crossing; `transferPassed` only when a Moat → Inner crossing is
  inside the Inner Gate's span; `returnedToOuterRing` on Moat → Outer.
- **Trap test variant.** The spike's Trap scenario uses a Trap-only Maze (no
  Pockets, Trap at 2.02 rad) because a Trap on a Ring is swept through the
  resting places the other scenarios use. The hand-made Maze itself has one
  inert Trap in the Outer Ring's lower-left quadrant for the debug scene.
- **Debug scene.** Draws the model's walls, Paddles, Pockets, Traps, Home and the
  Ball (coloured by state) from the snapshot every frame; pointer drags and the
  Spout tap drive the Session. The physics-only Enclosure is not drawn.

### Measured outcome

| Measure | Result |
| --- | --- |
| Headless step, 600 ticks with both Rings flicked and the Ball carried | ≈0.4 ms average, <0.8 ms slowest across runs (budget: 2 ms) |
| Ball at rest after release | 767 ms (speed below 5 stage units/s) |
| Aligned Transfer | Inner Ring entered through both Gates; `transferPassed` |
| Misaligned drops (-2.54, -2.74, -2.94 rad) | Returned to the Outer Ring; never lost or stuck |
| Determinism | Two identical input scripts produce byte-identical snapshot sequences and event streams |

### Risks and follow-ups

- The Moat is only 2 units wider than the Ball's diameter. Any change to the Ball
  radius, wall thickness or middle-wall radii must recompute that clearance, or
  the Ball will wedge between the walls.
- Repositioning static walls is not true kinematic motion. The 0.03 rad/substep
  cap is what prevents tunnelling; faster Ring motion needs a smaller cap or a
  different body strategy.
- The near-top dead zone (where gravity is too flat to move the Ball) is handled
  by the ramped Spout and the fixed Pockets, not by physics alone. Future Mazes
  must place their first Pocket and Spout deliberately.
- The debug scene's view is a plan view; it cannot show whether the Ball is
  physically *on* a Trap sensor versus merely drawn over it. The event stream is
  the authority.
