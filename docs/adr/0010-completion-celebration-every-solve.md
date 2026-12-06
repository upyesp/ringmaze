# The completion celebration fires on every solve of the last Maze

Solving the played set's thirtieth Maze triggers a completion
celebration (spec: "Results — A completion celebration after the
thirtieth Maze"; ticket #11). The spec puts no once-ever qualifier on
it, so it is not recorded as progress: the celebration is a property of
the Attempt (a solved Attempt on the set's last Maze), not of the
device. Replaying the thirtieth Maze and solving it again celebrates
again.

## Considered Options

- Once per device, remembered like the coach flag or the Hint-cost
  acknowledgement: rejected. Those are preferences or tutorials — the
  spec calls each out as remembered ("coach-seen", "asks for
  confirmation the first time"). The celebration has no such language,
  and storing it would add a progress-payload field the reset rule must
  then treat specially.

## Consequences

- No new field in the stored progress payload; resetting progress
  cannot affect the celebration.
- The Session's signal is state-shaped for the presentation
  (`celebratesCompletion` on the snapshot: true exactly while a solved
  Attempt on the set's last Maze shows its results) and event-shaped
  for one-shot consumers (`gameCompleted` in the ordered stream,
  immediately after `attemptSolved`). Both derive from the same rule,
  which the app feeds with `completesGame` — the app owns which index
  is the set's last; the Session never counts content.
- If a future ticket wants a once-ever variant, it is a change of this
  decision, not of the storage shape alone.
