# Ring Maze

Ring Maze is a portrait-mobile puzzle game in which the player rotates two concentric
ring mazes to guide a ball from the top of the screen to the centre. This glossary
fixes the language used in design, code and content.

## Language

### The puzzle

**Maze**:
One complete puzzle: the layout of both **Rings**, their **Gates**, the **Blockers**, the **Pocket**, the **Traps** and — in later **Tiers** — a **Timer**, **Ramps** over **Chasms**, or the **Black Hole**'s pull.
_Avoid_: level, stage, board, labyrinth

**Ring**:
One of the two concentric, independently rotating circular mazes that make up a **Maze**. See **Outer Ring** and **Inner Ring**.
_Avoid_: wheel, disc, layer, maze (on its own)

**Outer Ring**:
The **Ring** nearest the screen edge. The **Ball** enters it from the **Spout** through an **Entry Gate**.
_Avoid_: outer maze, outer wheel

**Inner Ring**:
The **Ring** at the centre, which contains **Home**. The **Ball** enters it from the **Outer Ring** through a **Transfer Gate**.
_Avoid_: inner maze, inner wheel

**Ball**:
The single object the player guides from the **Spout** to **Home**. It falls under gravity and climbs only when it carries enough momentum.
_Avoid_: marble, player, puck

**Spout**:
The starting position at the top of the screen where the **Ball** waits before it is released into the **Outer Ring**.
_Avoid_: start, start position, launcher

**Home**:
The target position at the centre of the **Inner Ring**. Reaching it solves the **Maze**, and it rewards the solve with a pulse — soft halos rippling out of the **Hub** while the **Results** show — drawn the same on the stage and in the **Demo**. Reduced motion keeps it still.
_Avoid_: goal, exit, finish, hole

**Attempt**:
One run of a **Maze**, from releasing the **Ball** from the **Spout** until it reaches **Home** or the **Attempt** fails.
_Avoid_: run, try, life, turn

**Phase**:
One of the states an **Attempt** moves through: **Ready** (the **Maze** is loaded and the **Ball** waits in the **Spout**), **Running** (the **Ball** has been released) and **Results** (the **Attempt** has ended, solved or failed). The Gallery sits outside any **Attempt**.
_Avoid_: state, screen, mode

**Restart**:
Bringing the same **Maze** back to **Ready** for another **Attempt**: the **Ball** returns to the **Spout** and clocks and **Hints** reset, with nothing kept. Failing triggers a **Restart** automatically; the results screen offers one.
_Avoid_: retry, reset, redo

**Abandon**:
Ending an **Attempt** with the back button, solved or not: nothing about it is kept, and the same **Maze** returns to **Ready**.
_Avoid_: quit, exit, leave

**Tier**:
One of six groups of ten **Mazes** of increasing difficulty, named Warm-Up, Traps, Against the Clock, Dense, Ramps and Black Hole. Each **Tier** introduces a mechanic: none, then **Traps**, then the **Timer**, then density — more **Gates**, **Pockets** and **Traps** — then **Ramps** over **Chasms**, then the **Black Hole**'s pull.
_Avoid_: world, chapter, zone, difficulty level

**Day collection**:
The 366 **Mazes** played as the **Puzzle of the Day**: built to the Warm-Up **Tier**'s rules without belonging to any **Tier**, and never shown as progression **Cards** or offered as **Templates**.
_Avoid_: daily set, calendar Mazes, day tier

**Day Maze**:
One **Maze** of the **Day collection**, identified by its day number: 15 June's **Puzzle of the Day** is Day Maze 166.
_Avoid_: daily maze, day puzzle

**Puzzle of the Day**:
The one **Maze** of the **Day collection** a day offers — the same for every player worldwide, shown on the **Gallery** in its own place above the progression **Cards**, always unlocked. Solving it offers a **Share**.
_Avoid_: daily puzzle, today's maze, maze of the day

**Custom Maze**:
A **Maze** the player authors: a copy of a **Template** with its parts rearranged on the board: the **Gates**, **Paddles**, **Blockers**, the **Pocket**, the **Traps** and any **Ramp** over its **Chasm**. Its rules are the **Template**'s **Tier**'s — the **Timer** and the **Black Hole**'s pull where the **Tier** has them — fixed at creation, and it travels as a **Maze file** that the **Solver** verifies anew on whichever device opens it.
_Avoid_: my maze, user maze, workshop maze, studio maze

**Template**:
The **Maze** a new **Custom Maze** starts as a copy of: any played **Maze** or existing **Custom Maze**, but never one from the **Day collection**. It lends the new **Maze** its rules and its initial parts.
_Avoid_: base, source, original, parent

**Unverified**:
A stored **Custom Maze** whose first-open **verification** has not succeeded — an imported file is kept the moment it parses, before its **Route** and **Pars** exist. It persists, is named, and can be renamed, shared, replaced and deleted, but it cannot be played and shows no Stars or Bests of its own; a cancelled or failed verification leaves it unverified and whole, and verifying it again is how it becomes playable.
_Avoid_: broken import, half-saved, invalid maze

**Gallery**:
The game's home screen, outside any **Attempt**: one **Card** per loaded **Maze**, in progression order, each with a **Preview** rendered from the Maze model, the **Stars** earned, the best **Solve Time** and the lock state, under the lifetime total.
_Avoid_: menu, level select, home page

**Card**:
One **Maze**'s tile in the **Gallery**: a real button that opens the **Maze** when **Unlocked**, and a dimmed, lock-marked one that cannot be opened when locked.
_Avoid_: tile, item, thumbnail

**Preview**:
A **Card**'s small rendering of its **Maze** — walls, **Gates**, **Blockers**, the **Pocket**, **Traps**, **Ramps** and **Chasms** where the **Tier** has them, and the **Timer** badge — drawn from the Maze model, never from a screenshot, so it always matches the **Maze**.
_Avoid_: screenshot, image, snapshot

**Theme**:
One of three looks — **System** (the default, following the device's own light or dark choice live), Light and Dark — each a **Palette** of named colours. The choice is remembered; the document's and the installed app's theme colours follow it.
_Avoid_: skin, mode, appearance, colour scheme

**Palette**:
A **Theme**'s set of named colours, plus each **Tier**'s accent applied on top: CSS variables drive the DOM screens and the scene reads the same values, so a **Theme** switch restyles everything without a reload. Every text pair in every **Palette** meets WCAG AA contrast.
_Avoid_: colours, scheme, stylesheet

**Settings**:
The sheet opened from the **Gallery**'s menu: the **Theme** picker, the **Sound** toggle, and the reset of progress — which asks for confirmation, then clears Mazes' results and the coach flag while keeping **Theme**, **Sound** and acknowledged prompts.
_Avoid_: options, preferences page, menu

**Sound**:
The game's short effects for release, rolling, passing a **Gate**, a **Trap**, a **Jump**, failing and solving — synthesised at play time, started on the first user gesture, and governed by one toggle in **Settings** that defaults to on and is remembered. Toggle off, the game is completely silent.
_Avoid_: audio, music, noise, sfx

**Timer**:
An optional countdown on an **Attempt**; reaching zero fails the **Attempt**. It lasts three times the **Maze**'s **Solve Time** par. Distinct from **Solve Time**, which is how long an **Attempt** took.
_Avoid_: clock, time limit, countdown

**Black Hole**:
The final **Tier**'s mechanic: gravity pulls the **Ball** toward the **Maze**'s centre instead of down the screen. The **Hub** draws as a black hole — a dark core ringed by a slowly turning accretion ring — over a deep-space-tinted backdrop scattered with drifting stars; the **Ball**, the **Rings** and every other rule keep their usual look. A dropped **Ball** never settles there — it circles the innermost wall — so the ending is a **home Gate** turned onto its path: the circling **Ball** drops through it.
_Avoid_: singularity, event horizon, black hole mode

### Features of a Ring

**Wall**:
A fixed circular band of a **Ring** that the **Ball** rolls against but cannot cross except through a **Gate**. Each **Ring** has an outer wall and an inner wall; the **Outer Ring**'s outer wall is the **Rim**.
_Avoid_: barrier, fence, track

**Rim**:
The **Outer Ring**'s outer **Wall** — the **Maze**'s outermost boundary. The **Entry Gate** opens through it, and the **Enclosure** stands just beyond it.
_Avoid_: edge, border, perimeter

**Gate**:
A gap in a **Ring**'s **Wall** that the **Ball** can pass through.
_Avoid_: gap, opening, hole, slot

**Entry Gate**:
A **Gate** in the **Rim** of the **Outer Ring** that admits the **Ball** from the **Spout** into a **Blocker**.
_Avoid_: entry point, entrance, drop point

**Transfer Gate**:
The alignment of a **Gate** in the **Outer Ring**'s inner **Wall** with a **Gate** in the **Inner Ring**'s outer **Wall**, through which the **Ball** passes from one **Ring** to the other.
_Avoid_: drop-through, inner gate, crossover

**Channel**:
The rolling space of a **Ring**, between its two **Walls**. A **Paddle** sweeps the **Ball** along it; a **Trap** sits in its floor.
_Avoid_: track, lane, groove, trench

**Pocket**:
The fixed funnel that leads the **Ball** down to **Home**: its mouth opens into the **Inner Ring**'s **Channel** and it narrows to the **Hub** at its foot. Like a **Blocker**, it belongs to no **Ring** and never turns.
_Avoid_: funnel, throat, well

**Chute**:
The seat at the foot of the hub **Pocket**, between its two lips, where the **Ball** comes to rest under gravity while a home **Gate** is turned under it. Only the hub **Pocket** has one.
_Avoid_: mouth, throat, well

**Blocker**:
A fixed holder where the **Ball** comes to rest under gravity: a pair of lips in the **Outer Ring**, spanning its **Channel** from its inner **Wall** out to the **Rim**, near the top of the **Maze**. The **Entry Gate** admits the **Ball** into one, and it waits there while the **Rings** turn; because a **Blocker** does not turn, a **Gate** can rotate underneath a held **Ball**. While a **Squeeze** holds, its rim **Gate**'s mouth is sealed — the **Ball** cannot slip in except by the **Entry Gate**.
_Avoid_: pocket, bay, alcove, nook

**The Moat**:
The annular gap between the **Rings**' facing **Walls**. The **Ball** reaches it through a **Transfer Gate**; a misaligned drop runs to the **Moat**'s bottom and waits for the return **Gate** to hand it back to the **Outer Ring** — or for the **Inner Paddle**, whose sweeping segment reaches across the full **Moat** to its far wall (ADR 0023): turning the **Inner Ring** sweeps a beached **Ball** back into play.
_Avoid_: gap, trench, gutter

**Paddle**:
A radial wall fixed to a **Ring** that sweeps its **Channel** as the **Ring** turns and carries the **Ball** with it.
_Avoid_: stick, arm, blade

**Hub**:
The fixed disc at the centre of the **Maze**, inside the **Inner Ring** at the foot of the **Pocket**, where **Home** sits.
_Avoid_: centre, core, axle

**Enclosure**:
The fixed **Wall** beyond the **Rim** that catches the **Ball** when it slips out through an **Entry Gate**, so it never leaves the screen. A **Ball** it holds slides down the arc's inside and is **Lost** once it is below the **Maze**'s lowest part.
_Avoid_: fence, outer wall, boundary

**Lost**:
Out of the **Maze** for good: fallen out of it — the **Ball**'s centre below the **Maze**'s lowest part, the bottom of the **Rim**, where no **Wall**, **Gate**, **Paddle** or **Pocket** can reach it. Every resting place on the board stays in play however long the **Ball** lies there: a **Channel**'s bottom, the **Moat**'s bottom waiting for a return **Gate**, or the lip of the rim **Pocket**. A Lost **Ball** fails the **Attempt**, as a **Trap** does. In a **Black Hole** **Maze** the test is distance alone — a **Ball** beyond the **Rim** is **Lost**, wherever it sits.
_Avoid_: dropped out, escaped, drained, stuck

**Squeeze**:
A **Paddle** face pinning the **Ball** against either lip of a **Blocker**: the face overrides gravity and holds the **Ball** kinematically at that lip while the **Ring** grinds on. The **Squeeze** belongs to the **Ball** — as soon as the **Ball** is no longer hugging the lip it ends, the grip stops, the seal drops and the depth heals. Backing off is always a clean rescue: a hard turn of the **Ring** the other way releases it at once, a slow retreat never adds depth and releases once the face leaves its window, and the returning face passes over the **Ball** leaving it resting at the lip; a grind's own micro-corrections hold and leave the count intact — only net forward progress past the furthest point counts, so corrections neither add nor subtract. A released hold heals — only grinding one third of the distance across the **Ball** toward the **Blocker** (about 4.7 units, ADR 0024) goes further. The hub **Pocket** is never a **Squeeze**'s wall: **Home** must stay reachable.
_Avoid_: pinch, crush, clamp

**Popped**:
The **Squeeze**'s verdict: a **Ball** moved one third of the distance across the **Ball** by the **Paddle** toward the **Blocker** vanishes at the lip in a burst with a pop sound, the banner reads "Popped!", and the **Attempt** fails — the same fail path as **Lost**, automatic **Restart** included.
_Avoid_: exploded, burst (the animation), squashed

**Trap**:
A **Hazard**: an annular sector in the floor of a **Ring**'s **Channel** that swallows the **Ball** and fails the **Attempt**.
_Avoid_: hole, pit, spike

**Hazard**:
A feature of a **Maze** that fails the **Attempt** when the **Ball** meets it: a **Trap** or a **Chasm**.
_Avoid_: obstacle, enemy, danger

**Ramp**:
A fixed inclined arc beside a **Chasm**, which flings a **Ball** that reaches it with enough speed across the gap and down beyond it. Like a **Blocker**, it belongs to no **Ring** and never turns.
_Avoid_: jump ramp, spring, launcher

**Chasm**:
A **Hazard**: a gap in the floor of a **Channel**'s lower reach. A slow **Ball** drops through it into the **Moat**, where it waits for a return **Gate**; a **Jump** clears it, and a **Ball** that rests on the gap slides in. Every **Chasm** ships with its **Ramp**, and a pair may sit off the **Route** as a pure hazard.
_Avoid_: pit, hole, canyon, gap

**Jump**:
The **Ramp**-powered crossing of a **Chasm**: the player spins a **Ring** to speed the **Ball** along its **Channel** until it takes the **Ramp** fast enough to land beyond the gap.
_Avoid_: leap, hop, launch

### Progress and scoring

**Par**:
The best **Solve Time** and **Rotation** the **Solver** finds for a **Maze**. Beating them earns **Stars**.
_Avoid_: target, benchmark, best

**Solve Time**:
How long a successful **Attempt** takes, from release to **Home**.
_Avoid_: time, duration, elapsed

**Rotation**:
The total degrees turned across both **Rings** during an **Attempt**.
_Avoid_: turns, spins, movement

**Star**:
One of the one to three awarded for solving a **Maze**, according to how many of its **Pars** the **Attempt** beat. The cumulative score is the total of **Stars** earned.
_Avoid_: point, rating, medal

**Best**:
A **Maze**'s best **Stars** (the maximum ever earned) and best **Solve Time** (the minimum ever), kept on the device under a versioned key. A worse replay never lowers a **Best**.
_Avoid_: record, high score, personal best

**Unlock**:
The progression step that makes a **Maze** playable: **Maze** n + 1 **Unlocks** when **Maze** n has at least one **Star**; the first **Maze** is always **Unlocked**, and **Tier** boundaries follow the same rule. Unlock state is read from the stored **Bests** (ADR 0008), so it persists and resets with them.
_Avoid_: open, enable, release

**Tier Unlock**:
The one-time announcement on the celebratory banner over the **Maze**: a **Tier**'s tenth **Maze** earning its first **Star** — the moment every **Maze** of the **Tier** has one — clears the next **Tier**, and the banner names it ("Warm-Up cleared — Traps unlocked!"). Shown once per boundary and tracked with the **Bests**, so a progress reset replays it.
_Avoid_: unlock screen, interstitial, announcement

**Hint**:
A paid reveal of the next **Gate** the **Ball** must pass through, taken from the **Solver**'s **Route**.
_Avoid_: clue, help, assist, solution

**Celebration**:
The flourish on the **Results** when the **Attempt** solves the played set's last **Maze**: the game is complete. It plays again on every such solve — nothing about it is stored (ADR 0010).
_Avoid_: finale, ending, outro

### Playing on a device

**Coach**:
The one-time overlay on the first **Maze** that teaches the two gestures — drag to turn, then tap the **Spout** to drop — and completes each step only when the player really performs that gesture. Once finished it never appears again on that device, until resetting progress brings it back.
_Avoid_: tutorial, onboarding, tooltip

**Rotate prompt**:
The full-screen overlay shown instead of the game while a phone is held landscape, asking to be turned portrait. Wider screens never see it; they letterbox.
_Avoid_: orientation lock, landscape warning, rotate screen

**Share**:
Handing something to another player through the device's share sheet, falling back to copying where the sheet is unavailable: a **Custom Maze**'s **Maze file** text, or the **Puzzle of the Day** with its score and the game's address.
_Avoid_: send, invite

### On the game screen

The screen's chrome around the **Maze** — everything the player taps or reads that is not the Maze itself.

**HUD**:
The heads-up display across the top of the game screen: the **Back button**, the **Hint button** and the live read-outs — **Solve Time**, **Star pace**, and the **Timer**'s countdown where the **Tier** has one. It sits in the band above the **Spout**'s tap target, away from a resting thumb.
_Avoid_: toolbar, top bar, menu bar

**Back button**:
The **HUD**'s left button. It **Abandons** the **Attempt** and returns to the **Gallery**.
_Avoid_: exit, close, up

**Hint button**:
The **HUD** button that spends a **Hint**: its label is the **Attempt**'s remaining count ("Hint 3"), and the first press on a device asks through the **Hint dialog**.
_Avoid_: help button, clue

**Star pace**:
The **HUD** read-out showing the **Stars** the running **Attempt** would earn right now — the award drops as the **Attempt** spends **Solve Time** or **Rotation**.
_Avoid_: live score, pace meter

**Fail banner**:
The word that flashes under the **Maze** when the **Attempt** fails — "Swallowed!" for a **Trap** or an expired **Timer**, "Lost!" for a **Lost** **Ball** — until the automatic **Restart**.
_Avoid_: error message, toast

**Hint dialog**:
The panel the first **Hint button** press on a device opens, explaining the cost — three **Hints** per **Attempt**, each costing a **Star** — with "Use Hint" and "Not now". Asked once, remembered.
_Avoid_: confirmation, popup

**Results card**:
The card on the **Results**: the earned **Stars**, "Solved!", the **Solve Time** and **Rotation** against their **Pars**, the **Best** row (Hints used, best Stars, best Solve Time), and the **Next button**, **Replay button** and **Gallery button**.
_Avoid_: results screen, summary

**Next button**:
The **Results card**'s primary action: it opens the next **Maze** in the played set. Absent on the last **Maze**, whose solve brings the **Celebration**.
_Avoid_: continue, forward

**Replay button**:
The **Results card**'s button offering a **Restart** of the same **Maze**.
_Avoid_: retry, again

**Gallery button**:
The **Results card**'s button back to the **Gallery**; leaving through it **Abandons** the **Attempt**.
_Avoid_: home, exit

### On the Gallery and Settings screens

**Demo**:\nThe looping play-through under the **Gallery**'s tagline: Warm-Up 4 recorded from its **Route** and played back at human par speed in the **Theme**'s colours, pausing at **Home** — with **Home**'s reward pulse — before it repeats. It shows a new player how the game plays; it is not an **Attempt** and records nothing.
_Avoid_: trailer, attract mode, preview (that is the **Card**'s still Maze)

**Lifetime total**:
The **Gallery** header's count of **Stars** earned across the whole played set ("★ 12 / 180").
_Avoid_: total score, progress bar

**Menu button**:
The **Gallery** header's button. It opens the menu — **Settings**, New **Custom Maze**, and Import **Custom Maze**. With no **Custom Mazes** stored, the Gallery's Custom section hides and the menu is the one authoring entry point.
_Avoid_: gear, hamburger, options

**Tier section**:
A **Tier**'s named group of **Cards** in the **Gallery**, in progression order.
_Avoid_: group, block

**Maze name**:
A **Maze**'s label — its **Tier** and number, "Warm-Up 1", or the author's name for a **Custom Maze** ("Custom 1" by default, kept in its **Maze file**) — shown on its **Card** and as the game screen's title under the **HUD**.
_Avoid_: level name, heading

**Lock mark**:
The padlock and "Locked" on a **Card** whose **Maze** is not yet **Unlocked**.
_Avoid_: padlock, disabled mark

**Theme picker**:
**Settings**' row of three **Theme** choices — System, Light and Dark — with the active choice pressed.
_Avoid_: theme selector, radio buttons

**Sound toggle**:
**Settings**' on/off button for **Sound**.
_Avoid_: mute switch, audio toggle

### Making a Maze

**Seed**:
The name a generated **Maze** is made from. The same **Seed** in the same **Tier** always makes the same **Maze**, so its **Pars** and players' best times stay comparable.
_Avoid_: level id, key, level name, identifier

**Solver**:
The automatic player that finds a **Maze**'s **Route** and **Pars** by playing it through the same physics as the game — whether the **Maze** was generated from a **Seed** or authored by the player.
_Avoid_: AI, bot, autoplay, simulator

**Route**:
The sequence of Ring turns, and the release, by which the **Solver** brings the **Ball** from the **Spout** to **Home** with the least **Rotation** it can. It supplies a **Maze**'s **Pars** and its **Hints**.
_Avoid_: solution, path, plan, walkthrough

**Straight drop**:
A route from the **Spout** to **Home** with no real turning after the release, however the **Rings** were aligned before it.
_Avoid_: free drop, skip, shortcut

**Curation**:
Choosing which **Seeds** ship in each **Tier**. A **Seed** ships only when the **Solver** finds a **Route** for its **Maze**, the **Route** is not a **Straight drop**, and its **Pars** lie in the **Tier**'s band.
_Avoid_: review, approval, whitelist

**Maze file**:
The short text file that defines one **Maze** — every **Gate**, **Paddle**, **Trap**, **Blocker**, **Pocket** and **Jump** placed at a position in degrees clockwise from 12 o'clock (clock-face words like "3 o'clock" are an alias for 90). A **Maze**'s definitive definition, played or **Custom**: the game builds each **Maze** from its file, not from a **Seed**.
_Avoid_: level file, layout file, maze definition
## On-screen UI map

Every label the game uses, shown where it appears. The `structure` shot names the
**Maze**'s own parts — the words for talking about the puzzle itself; the rest label
the screen's UI. Each screenshot is numbered; the index table maps every number to
its glossary entry, and a label whose entry lives under another term points there.

### The Maze structure, Ready

![The Maze structure, Ready](docs/ui/structure-annotated.png)

### The Gallery, a fresh device

![The Gallery, a fresh device](docs/ui/gallery-annotated.png)

### The Settings sheet

![The Settings sheet](docs/ui/settings-annotated.png)

### The reset confirmation

![The reset confirmation](docs/ui/settings-confirm-annotated.png)

### The Coach, first gesture

![The Coach, first gesture](docs/ui/coach-drag-annotated.png)

### The Coach, release tap

![The Coach, release tap](docs/ui/coach-tap-annotated.png)

### The game screen, Ready

![The game screen, Ready](docs/ui/ready-annotated.png)

### The Hint dialog

![The Hint dialog](docs/ui/hint-dialog-annotated.png)

### The Hint reveal

![The Hint reveal](docs/ui/hint-reveal-annotated.png)

### A running Attempt

![A running Attempt](docs/ui/running-annotated.png)

### The Results card

![The Results card](docs/ui/results-annotated.png)

### The fail banner, Lost

![The fail banner, Lost](docs/ui/fail-lost-annotated.png)

### Against the Clock, Ready

![Against the Clock, Ready](docs/ui/timer-ready-annotated.png)

### The Timer, running

![The Timer, running](docs/ui/timer-running-annotated.png)

### The fail banner, expired Timer

![The fail banner, expired Timer](docs/ui/fail-swallowed-annotated.png)

### The Celebration

![The Celebration](docs/ui/celebration-annotated.png)

### The Rotate prompt

![The Rotate prompt](docs/ui/rotate-annotated.png)

### The index

| Shot | # | Label | Glossary entry |
| --- | --- | --- | --- |
| `structure` | 1 | Spout | **Spout** |
| `structure` | 2 | Entry Gate | **Entry Gate** |
| `structure` | 3 | Blocker | **Blocker** |
| `structure` | 4 | Rim | **Rim** |
| `structure` | 5 | Wall | **Wall** |
| `structure` | 6 | Channel | **Channel** |
| `structure` | 7 | Gate | **Gate** |
| `structure` | 8 | Moat | **Moat** |
| `structure` | 9 | Trap | **Trap** |
| `structure` | 10 | Paddle | **Paddle** |
| `structure` | 11 | Inner Ring | **Inner Ring** |
| `structure` | 12 | Pocket | **Pocket** |
| `structure` | 13 | Hub | **Hub** (see **Home**) |
| `gallery` | 1 | Gallery header | **Gallery** |
| `gallery` | 2 | Lifetime total | **Lifetime total** |
| `gallery` | 3 | Menu button | **Menu button** |
| `gallery` | 4 | Tier section | **Tier section** |
| `gallery` | 5 | Card | **Card** |
| `gallery` | 6 | Preview | **Preview** |
| `gallery` | 7 | Maze name | **Maze name** |
| `gallery` | 8 | Stars | **Star** |
| `gallery` | 9 | Best | **Best** |
| `gallery` | 10 | Lock mark | **Lock mark** |
| `settings` | 1 | Settings sheet | **Settings** |
| `settings` | 2 | Theme picker | **Theme picker** |
| `settings` | 3 | Theme choice | **Theme picker** |
| `settings` | 4 | Sound toggle | **Sound toggle** (see **Sound**) |
| `settings` | 5 | Reset progress button | **Settings** |
| `settings` | 6 | Close button | **Settings** |
| `settings-confirm` | 1 | Reset confirmation | **Settings** |
| `settings-confirm` | 2 | Reset warning | **Settings** |
| `settings-confirm` | 3 | Cancel button | **Settings** |
| `settings-confirm` | 4 | Reset button | **Settings** |
| `coach-drag` | 1 | Coach overlay | **Coach** |
| `coach-drag` | 2 | Coach prompt | **Coach** |
| `coach-tap` | 1 | Coach overlay | **Coach** |
| `coach-tap` | 2 | Coach prompt | **Coach** |
| `coach-tap` | 3 | Spout tap target | **Spout** |
| `ready` | 1 | HUD | **HUD** |
| `ready` | 2 | Back button | **Back button** (see **Abandon**) |
| `ready` | 3 | Hint button | **Hint button** (see **Hint**) |
| `ready` | 4 | Solve Time read-out | **Solve Time** |
| `ready` | 5 | Star pace read-out | **Star pace** |
| `ready` | 6 | Maze name | **Maze name** |
| `ready` | 7 | Spout tap target | **Spout** |
| `hint-dialog` | 1 | Hint dialog | **Hint dialog** |
| `hint-dialog` | 2 | Dialog title | **Hint dialog** |
| `hint-dialog` | 3 | Dialog body | **Hint dialog** |
| `hint-dialog` | 4 | Use Hint button | **Hint dialog** |
| `hint-dialog` | 5 | Not now button | **Hint dialog** |
| `hint-reveal` | 1 | Hint reveal | **Hint** |
| `hint-reveal` | 2 | Hint button | **Hint button** (see **Hint**) |
| `running` | 1 | Solve Time read-out | **Solve Time** |
| `running` | 2 | Star pace read-out | **Star pace** |
| `running` | 3 | Ball | **Ball** |
| `results` | 1 | Results card | **Results card** (see **Results**) |
| `results` | 2 | Results Stars | **Star** |
| `results` | 3 | Result title | **Results card** |
| `results` | 4 | Result detail | **Results card** |
| `results` | 5 | Best row | **Best** |
| `results` | 6 | Next button | **Next button** |
| `results` | 7 | Replay button | **Replay button** (see **Restart**) |
| `results` | 8 | Gallery button | **Gallery button** (see **Gallery**) |
| `fail-lost` | 1 | Fail banner | **Fail banner** |
| `timer-ready` | 1 | Timer read-out | **Timer** |
| `timer-ready` | 2 | Solve Time read-out | **Solve Time** |
| `timer-ready` | 3 | Star pace read-out | **Star pace** |
| `timer-ready` | 4 | Maze name | **Maze name** |
| `timer-running` | 1 | Timer read-out | **Timer** |
| `fail-swallowed` | 1 | Fail banner | **Fail banner** |
| `celebration` | 1 | Celebration | **Celebration** |
| `celebration` | 2 | Celebration message | **Celebration** |
| `celebration` | 3 | Replay button | **Replay button** (see **Restart**) |
| `celebration` | 4 | Gallery button | **Gallery button** (see **Gallery**) |
| `rotate` | 1 | Rotate prompt | **Rotate prompt** |
| `rotate` | 2 | Rotate icon | **Rotate prompt** |
| `rotate` | 3 | Rotate title | **Rotate prompt** |
| `rotate` | 4 | Rotate detail | **Rotate prompt** |

The captures are the real built app driven through real pointer input
(`e2e/glossary-shots.spec.ts`, skipped on CI); `scripts/render-ui-annotations.mjs`
draws the numbered badges and legends from `docs/ui/annotations/*.json`.
