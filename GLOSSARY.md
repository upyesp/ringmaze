# Ring Maze

Ring Maze is a portrait-mobile puzzle game in which the player rotates two concentric
ring mazes to guide a ball from the top of the screen to the centre. This glossary
fixes the language used in design, code and content.

## Language

### The puzzle

**Maze**:
One complete puzzle: the layout of both **Rings**, their **Gates**, **Pockets** and **Traps**, and in later **Tiers** a **Timer**.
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
The target position at the centre of the **Inner Ring**. Reaching it solves the **Maze**.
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
One of three groups of ten **Mazes** of increasing difficulty, named Warm-Up, Traps and Against the Clock. Each **Tier** introduces a mechanic: none, then **Traps**, then the **Timer**.
_Avoid_: world, chapter, zone, difficulty level

**Gallery**:
The game's home screen, outside any **Attempt**: one **Card** per loaded **Maze**, in progression order, each with a **Preview** rendered from the Maze model, the **Stars** earned, the best **Solve Time** and the lock state, under the lifetime total.
_Avoid_: menu, level select, home page

**Card**:
One **Maze**'s tile in the **Gallery**: a real button that opens the **Maze** when **Unlocked**, and a dimmed, lock-marked one that cannot be opened when locked.
_Avoid_: tile, item, thumbnail

**Preview**:
A **Card**'s small rendering of its **Maze** — walls, **Gates**, **Pockets**, **Traps** and the **Timer** badge — drawn from the Maze model, never from a screenshot, so it always matches the **Maze**.
_Avoid_: screenshot, image, snapshot

**Theme**:
One of three looks — **System** (the default, following the device's own light or dark choice live), Light and Dark — each a **Palette** of named colours. The choice is remembered; the document's and the installed app's theme colours follow it.
_Avoid_: skin, mode, appearance, colour scheme

**Palette**:
A **Theme**'s set of named colours, plus each **Tier**'s accent applied on top: CSS variables drive the DOM screens and the scene reads the same values, so a **Theme** switch restyles everything without a reload. Every text pair in every **Palette** meets WCAG AA contrast.
_Avoid_: colours, scheme, stylesheet

**Settings**:
The sheet opened from the **Gallery**'s header: the **Theme** picker, the **Sound** toggle, and the reset of progress — which asks for confirmation, then clears Mazes' results and the coach flag while keeping **Theme**, **Sound** and acknowledged prompts.
_Avoid_: options, preferences page, menu

**Sound**:
The game's short effects for release, rolling, passing a **Gate**, a **Trap**, failing and solving — synthesised at play time, started on the first user gesture, and governed by one toggle in **Settings** that defaults to on and is remembered. Toggle off, the game is completely silent.
_Avoid_: audio, music, noise, sfx

**Timer**:
An optional countdown on an **Attempt**; reaching zero fails the **Attempt**. It lasts three times the **Maze**'s **Solve Time** par. Distinct from **Solve Time**, which is how long an **Attempt** took.
_Avoid_: clock, time limit, countdown

### Features of a Ring

**Gate**:
A gap in a **Ring**'s wall that the **Ball** can pass through.
_Avoid_: gap, opening, hole, slot

**Entry Gate**:
A **Gate** in the rim of the **Outer Ring** that admits the **Ball** from the **Spout**.
_Avoid_: entry point, entrance, drop point

**Transfer Gate**:
The alignment of a **Gate** in the **Outer Ring**'s inner wall with a **Gate** in the **Inner Ring**'s outer wall, through which the **Ball** passes from one **Ring** to the other.
_Avoid_: drop-through, inner gate, crossover

**Pocket**:
A fixed holder, belonging to no **Ring**, where the **Ball** can rest under gravity. In the physics spike it is a pair of radial lips near the top of a **Ring**; because it does not turn, a **Gate** can rotate underneath a held **Ball**.
_Avoid_: slot, rest, ledge, cup

**Moat**:
The annular gap between the **Rings**' facing walls. The **Ball** reaches it through a **Transfer Gate**; a misaligned drop runs to the **Moat**'s bottom and waits for the return **Gate** to hand it back to the **Outer Ring**.
_Avoid_: gap, trench, gutter

**Paddle**:
A radial wall fixed to a **Ring** that sweeps its channel as the **Ring** turns and carries the **Ball** with it.
_Avoid_: stick, arm, blade

**Enclosure**:
The fixed wall beyond the rim that catches the **Ball** when it slips out through an **Entry Gate**, so it never leaves the screen. A **Ball** it holds below the **Maze**'s centre is **Lost**.
_Avoid_: fence, outer wall, boundary

**Lost**:
Out of the **Maze** for good: past the **Outer Ring**'s rim and below the **Maze**'s centre, where gravity pulls the **Ball** away from the **Maze** and nothing brings it back into play. A Lost **Ball** fails the **Attempt**, as a **Trap** does.
_Avoid_: dropped out, escaped, drained, stuck

**Trap**:
A **Hazard**: an annular sector on a **Ring**'s floor that swallows the **Ball** and fails the **Attempt**.
_Avoid_: hole, pit, spike

**Hazard**:
A feature of a **Maze** that fails the **Attempt** when the **Ball** meets it. At launch the only **Hazard** is a **Trap**.
_Avoid_: obstacle, enemy, danger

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

### Making a Maze

**Seed**:
The name a generated **Maze** is made from. The same **Seed** in the same **Tier** always makes the same **Maze**, so its **Pars** and players' best times stay comparable.
_Avoid_: level id, key, level name, identifier

**Solver**:
The automatic player that finds a generated **Maze**'s **Route** and **Pars** by playing it through the same physics as the game.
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
