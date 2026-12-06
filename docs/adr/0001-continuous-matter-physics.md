# Continuous physics with Matter.js

The Ball's motion (falling, rolling, being carried around by a turning Ring, climbing only when it carries momentum) is the heart of the game, and a hand-written discrete model would feel like a grid puzzle rather than a physical toy. We run the Ball as a rigid body under gravity in Matter.js, the physics engine shipped with Phaser 4, with Ring walls as rotating kinematic bodies, so that the behaviour the player feels is emergent rather than scripted.

## Considered Options

- Discrete Pocket-to-Pocket model with tweened turns: deterministic and cheap to verify, but loses the physical feel. Rejected.
- Phaser's Arcade Physics: too coarse for rotating circular walls. Rejected.

## Consequences

- Every generated Maze must be checked by a solver that models the same physics; Mazes the solver cannot solve are discarded.
- Rotation Pars must be tolerant of physics variation, because no two runs of the same route are identical.
