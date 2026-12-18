# Custom Mazes are cloned Templates, verified on device

The played set is fixed content — sixty **Maze files** with their **Routes** checked in (ADR 0020) — but the **Solver** makes player-authored **Mazes** practical: solving one **Maze** costs seconds (measured 0.8–4.4 s per **Maze** on desktop, plausibly several times that on a phone), a delay acceptable at exactly two moments — when the author saves, and when a friend first opens. So the played set stays as it is, and the player gains **Custom Mazes**: **Mazes** cloned from a **Template**, rearranged part by part, saved, played and shared — no backend, the file travelling as plain **Maze file** text. Settled 2026-12-13 as a decision tree (three grilling rounds); the **GLOSSARY** carries the language.

## Parts and rules

A **Custom Maze** is a copy of a **Template** — any played **Maze** or existing **Custom Maze** — with its parts rearranged: the **Gates**, **Paddles**, **Blockers**, the **Pocket**, the **Traps**, and each **Ramp** together with its **Chasm** as one unit. Parts are the player's to move, add and remove; rules are not. The **Timer** and the **Black Hole**'s pull come from the **Template**'s **Tier**, are fixed at creation, and change only by cloning afresh. Positions snap to whole degrees — the **Maze file**'s own unit — and the parser validates every on-screen state, so what the editor shows is always a file the game can load.

## Verification

No Route means no **Pars**, no **Stars**, no **Hints** — so saving runs the **Solver** (an inline "Verifying…" with cancel), and a **Maze** that finds no Route is refused with a hint about where the **Ball** gets stuck. The same verification runs again on whichever device first opens a shared file, where it doubles as validation of what was received. Both solves run under a budget: 30 s, then one explicit retry at ~2 minutes for a slower device; past that, "too complex for this device" is final. The budget also keeps a hostile shared file from hanging a friend's phone.

## Files and identity

A **Custom Maze** is a **Maze file** in the same language as the played set's. The `tier` line keeps carrying its inherited rules; a `custom` line marks it player-authored and carries its id — the stable key for its results and **Bests**, surviving renames, edits and sharing; a `name` line carries the author's name ("Custom 1" by default, never inherited from the **Template**). The played set's loader refuses custom files; one parser validates both. Importing a file whose id is already stored offers Replace or Keep both.

## Sharing

Serverless, and identical on every platform: Copy produces the raw **Maze file** text; the **Gallery**'s Import dialog accepts pasted text. No backend, no file-handler registration — iOS cannot hand an opened file into a PWA, so paste is the one path that treats iOS and Android alike.

## Storage and progress

**Custom Mazes** live in `localStorage` behind the same injected wrapper as progress and preferences — file text, **Route** and **Pars** per **Maze**, no count cap. Settings' reset clears their results and never the **Mazes**. Their **Stars** and **Bests** live on their own **Cards** in the **Gallery**'s Custom section; the lifetime total stays the played set's ★ n / 180, and the **Celebration** stays tied to the played set's last **Maze**.

## Considered Options

- **A share-link backend** (Worker + KV): friendlier than pasted text, but it needs a hosted service, moderation and expiry policy — and the game has no server today. Rejected for now; the file format does not change if one is added later.
- **Embed the Route in the shared file**: instant **Pars** on the friend's phone, but a bigger artifact that leaks the solution — and we would still re-verify rather than trust a stranger's Route, so the sender's solve saves nothing. Rejected.
- **Frozen non-core parts in v1**: clone only Warm-Up-shaped **Mazes**, or carry cloned **Traps** as uneditable scenery. Rejected: parts are editable, rules are not — a cleaner line than "core mechanics only".
- **Open unverified on budget failure**: rejected — after an explicit retry at four times the budget, a **Maze** that still fails is beyond the device; played unverified it would award no **Stars** and offer no **Hints** anyway.
- **IndexedDB / OPFS for storage**: headroom nobody needs at ~0.7 KB per **Maze**; the `localStorage` seam already exists. Rejected.

## Consequences

- The maze language grows `custom <id>` and `name` lines; played-set content gains none — the sixty files are untouched, and their checked-in **Routes** remain the only **Routes** the played set ever uses: no solve ever runs at launch.
- The **Solver** gains a budget and two new callers — save and first-open. Its cost is unchanged: seconds, bounded.
- The editor, the Custom **Gallery** section, Copy/Import and the verification states are new UI; the physics, the Attempt loop and the played set are untouched.
- Chained **Templates** inherit rules transitively: a **Custom Maze** cloned from a custom Against-the-Clock-rules **Maze** plays with a **Timer**, by choice and forever.
- Tests must pin the new invariants the way the played set's are pinned: round-trip for custom files, budget-bounded solving, the played set's loader refusing custom files, and results keyed to the `custom` id.
- The two fixed content invariants stay fixed in v1 (triage decisions on #54 and #56): the **Pocket** is pinned at 12 o'clock and each **Ring** carries exactly one **Paddle**, both enforced by the Maze file language's `checkContent`. The editor therefore offers move-only for **Paddles** (spec story 9 narrowed) and refuses **Pocket** relocation outright (spec story 11 narrowed) — loudly, with the loader's own message, never a corrupt state. Freeing them means parameterizing the hub–pocket angle and per-Ring paddle count through model, physics, **Solver**, hints and draw; that "free the fixed invariants" pass is deliberately not taken while the constant remains load-bearing in the played set.
- GLOSSARY: **Custom Maze**, **Template**, **Solver**, **Maze file**, **Maze name**.
