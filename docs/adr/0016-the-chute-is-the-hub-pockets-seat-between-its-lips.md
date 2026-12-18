# The hub Pocket's seat between its lips is the Chute

GLOSSARY.md's Pocket entry told writers to avoid "chute", and the PR #27 code
review flagged the drift: eighty-nine lines across eleven files say the chute.
Reading the usages settles it — they are not a synonym for the Pocket. "Chute"
names a part of the hub Pocket: the seat between its two lips at the Pocket's
foot, where the Ball comes to rest under gravity (a free Ball never rests at the
apex; it leans on a lip) while a home Gate is turned under it — `seatedInChute`,
`HOME_GATE_CHUTE_CLEARANCE`, `DEFAULT_CHUTE_HALF_ANGLE`, `chuteRest`,
`underChute`. The rim Pocket has no chute, and a Blocker's lips hold a Ball, but
nothing is turned under it there. The glossary was wrong about the code, not the
code about the glossary: restoring would sweep away the only word the code has
for the place the Ball actually rests, blurring a real distinction (whole funnel
= Pocket; its lip-seat = Chute).

**Chute is canonical**, defined in GLOSSARY.md as the hub Pocket's seat between
its lips; the Pocket entry's avoid-list drops it. No identifier changes — they
already say chute and now agree with the glossary. The two comments that equated
the chute with the lips themselves were corrected; every other existing usage
already read as the definition wants.

Consequences: comment-only code edits, so behaviour, storage keys and the
golden hashes (ADR 0002's freeze contract) are untouched. Future writing uses
**Chute** for the seat region and **Pocket** for the funnel, and the glossary no
longer contradicts eleven files. (Issue #28.)
