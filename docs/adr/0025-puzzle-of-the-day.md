# The Puzzle of the Day

Every day should hand the player one **Maze** that is theirs alone — the same **Maze** for everyone, everywhere, without a server. We add a **Day collection** of 366 solver-verified **Mazes** (Warm-Up **Tier** rules), bundled with the app like the story's sixty (ADR 0020), surfaced on the **Gallery** as the **Puzzle of the Day** with a **Share** that hands the game's plain address to the device's share sheet. Settled 2026-12-15 in a grilled interview; the glossary carries the terms (**Day collection**, **Puzzle of the Day**, **Share**).

## The calendar

The day boundary is **UTC midnight**: the offered **Maze** flips at the same instant for every player worldwide, which is the requirement — "any player on any device anywhere sees the same puzzle for that day" — taken literally. The mapping is the ordinal day-of-year: Jan 1 offers Day **Maze** 1; Feb 29 offers Maze 60, which non-leap Mar 1 offers too; Dec 31 offers Maze 365, except in leap years, when it offers Maze 366 — so **Day Maze 366 is played once every four years**, and every other **Maze** recurs yearly. There is no server: the app derives the day from the device's UTC clock, so a wrongly-set device sees a neighbouring day's **Maze** — accepted, the price of staying server-free.

## The Day collection and its data

The collection is 366 **Maze files** under `src/content/mazes/day/`, each declaring itself a Day **Maze** in-file (ADR 0020: the file is the definition), built exactly to the Warm-Up **Tier**'s generator ranges — no **Traps**, no **Timer**, gravity down — but belonging to no **Tier**. They are generated once, from deterministic named seeds (`daily-001`…`daily-366`), each solved and verified by the **Solver**, with uniqueness asserted across the set. Their **Pars** and **Routes** are checked in as transcription data, exactly like the story's sixty: runtime solving was rejected because the **Solver**'s ball dynamics drift across CPU architectures (the known V8 FMA contraction), which would make **Stars** and **Timer** length differ between devices — breaking "everyone plays the same **Maze**, scored the same". All 366 ship in the bundle (~+150–200 KB gzipped on a 1.67 MB bundle; physics dominates the existing weight) — no runtime fetching, no service-worker changes, offline-safe like everything else.

## On the Gallery

The **Gallery** gains one section between the header and the progression **Cards**: a button rendering the day **Maze**'s **Preview**, labelled "Puzzle of the Day" with the date in a fixed "15 June" style (not the device locale), showing the **Stars** earned once solved. It is always unlocked — playable from a fresh install, independent of progression, replayable — and the **Coach** teaches a first-time player on it exactly as on any first **Maze**. The collection itself stays invisible: no **Cards**, not in the **Demo**, never a **Template** (the glossary's Template rule is carved out explicitly), never editable.

## The Share

Solving the **Puzzle of the Day** puts a "Share" button on the **Results** — day **Mazes** only, solves only — with a platform-sniffed glyph (the iOS arrow-out-of-square on Apple devices, the Material three-dots elsewhere; the web cannot render the OS's literal icon). It calls `navigator.share` with the score — **Stars** and **Solve Time** — the date and day number ("Ring Maze — Puzzle of the Day #166 (15 June): ⭐⭐⭐ in 6.2s. Can you beat it?") and the app's **root address**, falling back to the ADR 0022 clipboard port ("Link copied") where the API is missing; the outcome is never silent.

**The shared URL is deliberately not a deep link.** It carries no date and no parameter: a recipient lands on the front page, gets the **Coach** if they are new, and chooses the **Puzzle of the Day** themselves. The link invites them to *their* today — it never replays the sharer's **Maze** — which also removes any URL-borne way to peek at future days; tests pin dates by driving the clock (Playwright's clock API, the injectable clock unit tests already use), so the shipped app has no date override at all.

## Progress and CI

Day Attempts are scored normally and stored under `day:NNN` keys, bests persisting across years (a recurring **Maze** keeps its best), but day **Stars** are excluded from the **Gallery**'s lifetime total — it stays the story's X/180 rather than X/1278, a denominator dominated by hidden content. Settings' reset clears day results with everything else. For CI, extending the replay tests to 426 **Mazes** would multiply them roughly sevenfold: PR tests pin the sixty story **Mazes** plus a fixed Day canary (every 20th, plus boundaries 1, 60, 366), while a separate scheduled job replays the full collection, also triggered when solver, physics or content-pipeline paths change in a PR.

## Considered Options

- **Player-local day boundary.** "Today" flips at local midnight, but a NZ and a US player would simultaneously see different **Mazes** for up to ~24h — the stated same-puzzle-everywhere requirement fails. Rejected.
- **Date-name mapping** (non-leap Dec 31 also shows Maze 366) or **cycling 365**. Every **Maze** recurs yearly, but the ordinal map is the day number taken literally; Maze 366's four-year rarity was accepted. Rejected.
- **Fetch the day's file at runtime.** Smaller bundle, but it breaks the no-fetch rule (ADR 0020), needs service-worker caching, and the **Gallery** **Preview** would need the fetch too. Rejected.
- **Solve the day **Maze** at runtime** in the verify worker. No checked-in data, but architecture-dependent **Pars** make scoring device-dependent. Rejected.
- **Date-pinned deep link** (`?d=YYYY-MM-DD`, straight to **Ready**, past allowed, future refused). Precise sharing, but a new player would skip the front page and the **Coach**, and the parameter is a standing peek-ahead vector. Rejected in favour of the plain root address.
- **Count day Stars in the lifetime total.** Turns the header into X/1278 over mostly hidden content. Rejected.

## Consequences

- The bundle grows by the 366 files plus their transcription data, permanently; the content-budget tests gain the new baseline.
- A new content kind exists beside the **Tiers**: the parser, played-set assembly, progress keys, **Gallery** assembly and the **Results**' Next logic all learn "a **Maze** that is in no **Tier** and has no next".
- The **Solver**-generated data must never drift from the files: the canary-plus-nightly replay regime is the standing guard, on arm64 CI as everywhere (ADR 0002's determinism caveat).
- A first-time player arriving from a shared link always meets the **Coach** on the **Puzzle of the Day** — the day **Maze** is a valid first **Maze**.
- GLOSSARY: **Day collection**, **Puzzle of the Day**, **Share**; **Template** carve-out.

## Amendment (2026-12-16): the Share glyph is drawn per operating system

The parenthetical in **The Share** above — "the iOS arrow-out-of-square on Apple devices, the Material three-dots elsewhere" — is superseded at Pete's request: the glyph is drawn for **five operating systems**, sniffed from the user agent as before (never the browser). **iOS** keeps the Apple arrow-out-of-square unchanged; **macOS** draws the same square-and-arrow today, kept as its own family so future divergence is a one-line change; **Android** keeps the Material three dots unchanged; **Windows** draws the Segoe-style box with the arrow leaving at 45° up-right through a gap toward the top-right corner; **Linux** draws an emblem-share three-node variant (outlined nodes) — Linux desktops' de-facto share icon is the same three-node family as Android's, so the two nearly coincide by design. The sniff learns one new input: an iPadOS device reports `Macintosh` with touch, so the family is read with the touch points — a touch-reporting Macintosh is an iPad, a desktop Mac is not. The share-dialogue behaviour is unchanged: `navigator.share` still goes first, so Android, iOS and Windows (Chromium) and macOS hand the score to the OS share dialogue exactly as before; Linux desktop browsers expose no OS share dialogue to web content, so Linux keeps the clipboard fallback with its notice — a platform hard limit, disclosed, not a choice.

## Amendment (2026-12-16): the day Results row is Share and Replay

The day **Results** row drops the **Gallery** button, at Pete's request: a day solve returns home by **Back**, so its row is **Share** and **Replay** — the Gallery button stays with the story and Custom solves, whose row remains Next/Replay/Gallery. The Share button keeps its bordered frame, drawn with the same pass as the row's other buttons, above the results card (the earlier paint-order defect is guarded by a pixels-only e2e). The tap where Gallery used to sit is dead on a day Results — the row owns no hidden gestures.

## Amendment (2026-12-16): the day Results row mirrors the card

The row this ADR's earlier amendment fixed — Share and Replay packed into the two left slots — left the results **card**'s right third empty, reading as missing content (ticket #92, from the UI-review spec). On a day **Results** the **Replay** button now right-aligns to the card's inner right edge: the mirror of **Share** about the card's centre, landing in the row grid's rightmost slot (x 372, width 150 — the slot **Gallery** uses on story and Custom rows; the ticket's worked x 602 assumed an 800-unit stage, but the stage is 562.5 units wide). **Share** keeps its left slot, so the two-button day row spans the card; story and Custom rows are untouched — **Next**/**Replay**/**Gallery** exactly as before, and the **Gallery** button is still absent from a day **Results**. Because the mirrored **Replay** now occupies the slot **Gallery** uses elsewhere (the two never coexist — they share the slot exactly as **Share** and **Next** share theirs), the earlier amendment's "the tap where Gallery used to sit is dead on a day Results" no longer holds: that tap now replays the day **Maze**. The frames are asserted in pixels and the slot's gesture in the tap (a frame drawn in a shared slot is pixel-identical; the navigation is not).
