# An Attempt restarts by rebuilding the physics world

A failed Attempt (a Trap) restarts the same Maze from the Spout after about a second, and the results screen offers Replay. The Session performs every restart by discarding its Matter.js engine and constructing a fresh `PhysicsWorld` from the frozen Maze, rather than restoring the used one in place, so a restarted session is byte-identical to a fresh session under the same inputs (pinned by a test). The one-second fail-restart delay is simulated time on the Session's fixed ticks (`TRAP_RESTART_DELAY_MS`), never wall-clock time; the presentation only animates during the window.

## Considered Options

- In-place reset of the used world — re-adding the Ball at the Spout, restoring the Spout cup wall that the release permanently removed, zeroing velocities: fragile, because a used Matter body carries internal state (implied velocity via its previous position, per-step `deltaTime`) that leaks into later steps, so byte-identical restarts cannot be guaranteed. Rejected.
- The presentation times the restart (a timer after its fail animation): non-deterministic and puts a rule outside the Session. Rejected.

## Consequences

- A restart costs one `PhysicsWorld` construction (a few hundred static bodies) at most once per second — well under a frame budget.
- Every future "reset on restart" rule (the Timer and Hints of later tickets) belongs in the Session's single reset path, which already restores clocks, Hint counter, Ring angles, Ball and phase.
