import * as Matter from "matter-js";
// src/content/maze.ts
var gate = (angle, halfAngle) => ({
	angle,
	halfAngle
});
/**
* The hand-made Maze: temporary scaffolding for the turnable-Rings and
* physics tickets, and the test Maze for the physics spike. The two middle
* walls share a Gate angle (π/3), so a Transfer Gate exists when both Rings
* sit at their initial angles; the moat's outer wall also carries a return
* Gate (ring-relative 0), which hands a misaligned drop back to the Outer
* Ring once it reaches the moat's bottom. The Paddles sit at 2π/3 (Outer
* Ring) and 2.2 (Inner Ring).
*/
function createHandmadeMaze() {
	return deepFreeze({
		centre: {
			x: 281.25,
			y: 340
		},
		inner: {
			outerWall: {
				radius: 130,
				gates: [gate(Math.PI / 3, .22)]
			},
			innerWall: {
				radius: 70,
				gates: [gate(0, .3)]
			},
			paddles: [{
				angle: 2.2,
				innerRadius: 74,
				outerRadius: 126
			}],
			traps: []
		},
		outer: {
			innerWall: {
				radius: 150,
				gates: [gate(Math.PI / 3, .24), gate(0, .3)]
			},
			outerWall: {
				radius: 220,
				gates: [
					gate(-Math.PI / 2, .26),
					gate(Math.PI / 6, .24),
					gate(Math.PI * (5 / 6), .24)
				]
			},
			paddles: [{
				angle: 2 * Math.PI / 3,
				innerRadius: 154,
				outerRadius: 240
			}],
			traps: [{
				angle: 2.7,
				halfAngle: .2,
				innerRadius: 160,
				outerRadius: 210
			}]
		},
		spout: {
			x: 281.25,
			y: 96
		},
		pockets: [{
			angle: -Math.PI / 2 + .355,
			halfAngle: .09,
			innerRadius: 150,
			outerRadius: 220
		}, {
			angle: -Math.PI / 2,
			halfAngle: .35,
			innerRadius: 20,
			outerRadius: 88
		}],
		homeRadius: 20
	});
}
function deepFreeze(value) {
	if (value !== null && typeof value === "object") {
		for (const property of Object.values(value)) deepFreeze(property);
		Object.freeze(value);
	}
	return value;
}
// src/session/geometry.ts
var TAU$1 = Math.PI * 2;
/** Wrap an angle to [-π, π), the range atan2 returns. */
function wrapToPi(angle) {
	let wrapped = angle % TAU$1;
	if (wrapped >= Math.PI) wrapped -= TAU$1;
	if (wrapped < -Math.PI) wrapped += TAU$1;
	return wrapped;
}
/** A point at polar (radius, angle) around a centre. */
function polarPoint(centre, radius, angle) {
	return {
		x: centre.x + radius * Math.cos(angle),
		y: centre.y + radius * Math.sin(angle)
	};
}
var WALL_THICKNESS = 4;
/** Longest chord approximating a wall arc. Short chords keep the facet
* wells they create far shallower than the tangential pull of gravity, so
* the Ball slides out of them and never pins near a Ring's top. */
var PIECE_LENGTH = 4;
var LIP_THICKNESS = 5;
var PADDLE_THICKNESS = 6;
/** Largest rotation the Ring bodies take per substep (anti-tunnelling). */
var MAX_RING_STEP_RAD = .03;
/** Substeps of wobble: the Ball sways in its cup and settles. */
var WOBBLE_SUBSTEPS = 24;
var WOBBLE_KICK_VELOCITY = 2.2;
/**
* Effectively frictionless contact. The Ball must slide down a Ring's wall
* from wherever it lands — in particular out of the moat's mouth down to
* the moat's bottom — so contact friction must stay far below the
* tangential pull of gravity near the top. Air friction, not contact
* friction, settles the Ball.
*/
var CONTACT_FRICTION = .001;
/** Static contact friction would pin the Ball on near-flat walls; none. */
var CONTACT_FRICTION_STATIC = 0;
var TAU = Math.PI * 2;
var PhysicsWorld = class {
	#maze;
	#engine;
	#ball;
	#cup;
	#enclosure = [];
	#pieces = [];
	#paddles = [];
	#traps;
	#ringBodyAngles = {
		inner: 0,
		outer: 0
	};
	#targets = {
		inner: 0,
		outer: 0
	};
	#ballRemoved = false;
	#lastBall;
	#wobbleSubsteps = 0;
	#wobbleSign = 1;
	/** The last substep's duration, for converting Matter's per-step velocity. */
	#stepMs = 1e3 / 120;
	constructor(maze) {
		this.#maze = maze;
		const engine = Matter.Engine.create({ enableSleeping: false });
		engine.positionIterations = 6;
		engine.velocityIterations = 4;
		engine.constraintIterations = 2;
		engine.gravity.y = 1;
		engine.gravity.scale = .001;
		this.#engine = engine;
		this.#traps = [...maze.inner.traps.map((trap) => ({
			...trap,
			ring: "inner"
		})), ...maze.outer.traps.map((trap) => ({
			...trap,
			ring: "outer"
		}))];
		const { x: cx, y: cy } = maze.centre;
		this.#ball = Matter.Bodies.circle(maze.spout.x, maze.spout.y, 7, {
			restitution: .05,
			friction: CONTACT_FRICTION,
			frictionStatic: CONTACT_FRICTION_STATIC,
			frictionAir: .01
		});
		this.#lastBall = {
			x: this.#ball.position.x,
			y: this.#ball.position.y,
			vx: 0,
			vy: 0
		};
		const statics = [];
		for (const pocket of maze.pockets) for (const side of [-1, 1]) {
			const angle = pocket.angle + side * pocket.halfAngle;
			statics.push(this.#radialWall(polarPoint(maze.centre, (pocket.innerRadius + pocket.outerRadius) / 2, angle), pocket.outerRadius - pocket.innerRadius, LIP_THICKNESS, angle));
		}
		statics.push(Matter.Bodies.circle(cx, cy, maze.homeRadius, {
			isStatic: true,
			friction: CONTACT_FRICTION,
			frictionStatic: CONTACT_FRICTION_STATIC
		}));
		this.#addEnclosure(maze);
		const roll = {
			x: .85,
			y: .53
		};
		const up = {
			x: -roll.y,
			y: roll.x
		};
		const facePoint = {
			x: maze.spout.x + up.x * 7,
			y: maze.spout.y + up.y * 7
		};
		const rampStart = {
			x: facePoint.x - 14 * roll.x,
			y: facePoint.y - 14 * roll.y
		};
		const rampEnd = {
			x: facePoint.x + 16 * roll.x,
			y: facePoint.y + 16 * roll.y
		};
		const rampLength = Math.hypot(rampEnd.x - rampStart.x, rampEnd.y - rampStart.y);
		this.#cup = [
			Matter.Bodies.rectangle((rampStart.x + rampEnd.x) / 2, (rampStart.y + rampEnd.y) / 2, rampLength, WALL_THICKNESS, {
				isStatic: true,
				angle: Math.atan2(rampEnd.y - rampStart.y, rampEnd.x - rampStart.x),
				friction: CONTACT_FRICTION,
				frictionStatic: CONTACT_FRICTION_STATIC
			}),
			Matter.Bodies.rectangle(maze.spout.x - 12.5, maze.spout.y - 2, WALL_THICKNESS, 14, {
				isStatic: true,
				friction: CONTACT_FRICTION,
				frictionStatic: CONTACT_FRICTION_STATIC
			}),
			Matter.Bodies.rectangle(maze.spout.x + 7 + WALL_THICKNESS / 2, maze.spout.y + 2, WALL_THICKNESS, 24, {
				isStatic: true,
				friction: CONTACT_FRICTION,
				frictionStatic: CONTACT_FRICTION_STATIC
			})
		];
		statics.push(...this.#cup);
		for (const ring of ["inner", "outer"]) {
			for (const wall of [maze[ring].innerWall, maze[ring].outerWall]) this.#addWallPieces(ring, wall.radius, wall.gates);
			for (const paddle of maze[ring].paddles) {
				const midRadius = (paddle.innerRadius + paddle.outerRadius) / 2;
				this.#paddles.push({
					body: this.#radialWall(polarPoint(maze.centre, midRadius, paddle.angle), paddle.outerRadius - paddle.innerRadius, PADDLE_THICKNESS, paddle.angle),
					ring,
					innerRadius: paddle.innerRadius,
					outerRadius: paddle.outerRadius,
					angle: paddle.angle
				});
				this.#placePaddle(this.#paddles[this.#paddles.length - 1], 0);
			}
		}
		Matter.Composite.add(engine.world, [
			...statics,
			...this.#enclosure,
			this.#ball,
			...this.#pieces.map((p) => p.body),
			...this.#paddles.map((p) => p.body)
		]);
	}
	/** A static rectangular body whose long axis points along `angle`. */
	#radialWall(position, length, thickness, angle) {
		return Matter.Bodies.rectangle(position.x, position.y, length, thickness, {
			isStatic: true,
			angle,
			friction: CONTACT_FRICTION,
			frictionStatic: CONTACT_FRICTION_STATIC
		});
	}
	/** Approximate a wall (a circle pierced by Gates) with chord pieces. */
	#addWallPieces(ring, radius, gates) {
		const sorted = [...gates].sort((a, b) => a.angle - b.angle);
		const spans = [];
		if (sorted.length === 0) spans.push({
			start: -Math.PI,
			end: Math.PI
		});
		else for (let i = 0; i < sorted.length; i++) {
			const current = sorted[i];
			const next = sorted[(i + 1) % sorted.length];
			const start = current.angle + current.halfAngle;
			let end = next.angle - next.halfAngle;
			if (i === sorted.length - 1) while (end <= start) end += TAU;
			else if (end <= start) continue;
			spans.push({
				start,
				end
			});
		}
		for (const { start, end } of spans) {
			const span = end - start;
			const arcLength = radius * span;
			const count = Math.max(1, Math.ceil(arcLength / PIECE_LENGTH));
			const pieceLength = arcLength / count * 1.25;
			for (let k = 0; k < count; k++) {
				const baseAngle = start + span * (k + .5) / count;
				const body = Matter.Bodies.rectangle(0, 0, pieceLength, WALL_THICKNESS, {
					isStatic: true,
					angle: baseAngle + Math.PI / 2,
					friction: CONTACT_FRICTION,
					frictionStatic: CONTACT_FRICTION_STATIC
				});
				this.#pieces.push({
					body,
					spec: {
						ring,
						radius,
						baseAngle,
						length: pieceLength
					}
				});
				this.#placePiece(this.#pieces[this.#pieces.length - 1], 0);
			}
		}
	}
	#placePiece(piece, ringAngle) {
		const angle = piece.spec.baseAngle + ringAngle;
		Matter.Body.setAngle(piece.body, angle + Math.PI / 2);
		Matter.Body.setPosition(piece.body, polarPoint(this.#maze.centre, piece.spec.radius, angle));
	}
	/**
	* The fixed enclosure arc outside the rim (radius 242, so the alcove
	* behind every rim Gate stays 18 units deep — deep enough for the Ball
	* to rest in, shallow enough for the Paddles to plough it back out),
	* with a gap under the Spout for the entry drop.
	*/
	#addEnclosure(maze) {
		const radius = 242;
		const gap = .32;
		const spans = [{
			start: -Math.PI / 2 + gap,
			end: -Math.PI / 2 + TAU - gap
		}];
		for (const { start, end } of spans) {
			const span = end - start;
			const count = Math.max(1, Math.ceil(radius * span / PIECE_LENGTH));
			const pieceLength = radius * span / count * 1.25;
			for (let k = 0; k < count; k++) {
				const baseAngle = start + span * (k + .5) / count;
				const body = Matter.Bodies.rectangle(0, 0, pieceLength, WALL_THICKNESS, {
					isStatic: true,
					angle: baseAngle + Math.PI / 2,
					friction: CONTACT_FRICTION,
					frictionStatic: CONTACT_FRICTION_STATIC
				});
				Matter.Body.setPosition(body, polarPoint(maze.centre, radius, baseAngle));
				this.#enclosure.push(body);
			}
		}
	}
	#placePaddle(paddle, ringAngle) {
		const angle = paddle.angle + ringAngle;
		Matter.Body.setAngle(paddle.body, angle);
		Matter.Body.setPosition(paddle.body, polarPoint(this.#maze.centre, (paddle.innerRadius + paddle.outerRadius) / 2, angle));
	}
	/** The Ring body's current angle (the world chases the Session's target). */
	ringBodyAngle(ring) {
		return this.#ringBodyAngles[ring];
	}
	/** Point the Ring bodies at the Session's logical Ring angles. */
	setRingTargets(inner, outer) {
		this.#targets.inner = inner;
		this.#targets.outer = outer;
	}
	/** One fixed physics substep: chase Ring targets, update, sense. */
	step(dtMs) {
		this.#stepMs = dtMs;
		for (const ring of ["inner", "outer"]) {
			const delta = this.#targets[ring] - this.#ringBodyAngles[ring];
			const move = Math.max(-.03, Math.min(MAX_RING_STEP_RAD, delta));
			this.#ringBodyAngles[ring] += move;
		}
		for (const piece of this.#pieces) this.#placePiece(piece, this.#ringBodyAngles[piece.spec.ring]);
		for (const paddle of this.#paddles) this.#placePaddle(paddle, this.#ringBodyAngles[paddle.ring]);
		if (this.#wobbleSubsteps > 0) {
			this.#wobbleSubsteps--;
			if (this.#wobbleSubsteps % 6 === 0) this.#wobbleSign = -this.#wobbleSign;
			Matter.Body.setVelocity(this.#ball, {
				x: this.#wobbleSign * WOBBLE_KICK_VELOCITY,
				y: 0
			});
		}
		if (!this.#ballRemoved) {
			Matter.Engine.update(this.#engine, dtMs);
			this.#rememberBall();
		}
		return {
			trapHit: this.#trapHit(),
			homeReached: this.#homeReached()
		};
	}
	/** The Ball's radius, for snapshots and rendering. */
	get ballRadius() {
		return 7;
	}
	/** The Ball's position and velocity (stage units, units per second). */
	get ball() {
		if (this.#ballRemoved) return this.#lastBall;
		return this.#readBall();
	}
	/** Matter reports displacement per step; scale it to stage units per second. */
	#readBall() {
		const velocity = Matter.Body.getVelocity(this.#ball);
		const perSecond = 1e3 / this.#stepMs;
		return {
			x: this.#ball.position.x,
			y: this.#ball.position.y,
			vx: velocity.x * perSecond,
			vy: velocity.y * perSecond
		};
	}
	/** Open the Spout: the Ball rolls off the ramp into the Maze. */
	releaseBall() {
		const gate = this.#cup[2];
		if (gate !== void 0) {
			Matter.Composite.remove(this.#engine.world, gate);
			this.#cup.splice(2, 1);
		}
	}
	/** A wobble: the Ball sways in its cup and settles, never leaving it. */
	wobbleBall() {
		this.#wobbleSubsteps = WOBBLE_SUBSTEPS;
		this.#wobbleSign = 1;
	}
	/** Remove the Ball (a Trap swallowed it). Its reading freezes. */
	swallowBall() {
		if (this.#ballRemoved) return;
		this.#rememberBall();
		this.#ballRemoved = true;
		Matter.Composite.remove(this.#engine.world, this.#ball);
	}
	#rememberBall() {
		this.#lastBall = this.#readBall();
	}
	#polarOfBall() {
		return Math.atan2(this.#ball.position.y - this.#maze.centre.y, this.#ball.position.x - this.#maze.centre.x);
	}
	#radiusOfBall() {
		return Math.hypot(this.#ball.position.x - this.#maze.centre.x, this.#ball.position.y - this.#maze.centre.y);
	}
	/** True when the Ball's centre sits over a Trap of its Ring. */
	#trapHit() {
		if (this.#ballRemoved) return false;
		const polar = this.#polarOfBall();
		const radius = this.#radiusOfBall();
		for (const trap of this.#traps) {
			if (radius < trap.innerRadius || radius > trap.outerRadius) continue;
			const screenAngle = trap.angle + this.#ringBodyAngles[trap.ring];
			if (Math.abs(wrapToPi(polar - screenAngle)) <= trap.halfAngle) return true;
		}
		return false;
	}
	/** True when the Ball's centre is within Home's sensor radius. */
	#homeReached() {
		return !this.#ballRemoved && this.#radiusOfBall() <= 34;
	}
};
// src/session/game-session.ts
/** Largest pointer movement, in stage units, that still counts as a tap. */
var TAP_MAX_DISTANCE = 12;
/** Longest pointer-down-to-up duration, in ms, that still counts as a tap. */
var TAP_MAX_DURATION_MS = 350;
/** Radius, in stage units, of the generous tap target around the Spout. */
var SPOUT_HIT_RADIUS = 40;
/** One 60 Hz simulation tick in milliseconds (the fixed timestep). */
var TICK_STEP_MS = 1e3 / 60;
/** Two physics substeps per tick keep fast turns from tunnelling walls. */
var SUBSTEPS_PER_TICK = 2;
/** Flick velocity cap, radians per second. */
var MAX_FLICK_RAD_PER_S = 5;
/** Below this angular speed a flick is treated as a plain stop. */
var FLICK_DEAD_RAD_PER_S = .4;
/**
* The headless Game Session: every rule of the game as a deterministic
* state machine. Its input is pointer events (down, move, up in stage
* coordinates, with timestamps) and frame ticks; its output is an
* immutable snapshot and an ordered event stream. It imports neither
* Phaser nor the DOM.
*/
var GameSession = class {
	#maze;
	#world;
	#angles = {
		inner: 0,
		outer: 0
	};
	#flick = {
		inner: 0,
		outer: 0
	};
	#drag = null;
	#downSample = null;
	#events = [];
	#snapshot;
	#phase = "ready";
	#result = null;
	#ballState = "held";
	#region = "spout";
	#accumulatorMs = 0;
	constructor(maze) {
		this.#maze = maze;
		this.#world = new PhysicsWorld(maze);
	}
	/** A pointer went down, in stage coordinates. */
	pointerDown(pointer) {
		if (this.#drag !== null) return;
		this.#downSample = pointer;
		const ring = this.#ringAt(pointer.x, pointer.y);
		if (ring === null) return;
		this.#drag = {
			ring,
			previousPolar: this.#polarAngle(pointer.x, pointer.y),
			turn: 0,
			startRingAngle: this.#angles[ring],
			samples: [{
				timestampMs: pointer.timestampMs,
				angle: this.#angles[ring]
			}]
		};
		this.#invalidate();
	}
	/** A pointer moved, in stage coordinates. */
	pointerMove(pointer) {
		const drag = this.#drag;
		if (drag === null) return;
		const polar = this.#polarAngle(pointer.x, pointer.y);
		drag.turn += wrapToPi(polar - drag.previousPolar);
		drag.previousPolar = polar;
		this.#angles[drag.ring] = drag.startRingAngle + drag.turn;
		drag.samples.push({
			timestampMs: pointer.timestampMs,
			angle: this.#angles[drag.ring]
		});
		this.#flick[drag.ring] = 0;
		this.#invalidate();
	}
	/** A pointer went up, in stage coordinates. */
	pointerUp(pointer) {
		const drag = this.#drag;
		if (drag !== null) {
			this.#flick[drag.ring] = this.#flickVelocityOf(drag, pointer.timestampMs);
			this.#drag = null;
			this.#invalidate();
		}
		const down = this.#downSample;
		this.#downSample = null;
		if (down === null) return;
		const moved = Math.hypot(pointer.x - down.x, pointer.y - down.y);
		const duration = pointer.timestampMs - down.timestampMs;
		if (moved > TAP_MAX_DISTANCE || duration > TAP_MAX_DURATION_MS) return;
		this.#tap(pointer.x, pointer.y);
	}
	/**
	* A tap: inside the Spout's hit area it attempts a release — the Ball is
	* released only when an Entry Gate sits beneath the Spout, otherwise the
	* Ball wobbles and stays. A tap anywhere else does nothing to the Ball.
	*/
	#tap(x, y) {
		if (this.#phase !== "ready") return;
		const spout = this.#maze.spout;
		if (Math.hypot(x - spout.x, y - spout.y) > SPOUT_HIT_RADIUS) return;
		if (this.#entryGateAligned()) {
			this.#world.releaseBall();
			this.#ballState = "free";
			this.#region = "outer";
			this.#phase = "running";
			this.#events.push({ type: "released" });
		} else {
			this.#world.wobbleBall();
			this.#events.push({ type: "wobbled" });
		}
		this.#invalidate();
	}
	/**
	* One frame of simulation. Input accumulates into fixed 60 Hz ticks; each
	* tick advances flick velocities and runs the physics substeps, so the
	* same input sequence always produces the same snapshot sequence.
	*/
	tick(dtMs) {
		this.#accumulatorMs += Math.min(dtMs, 250);
		const substepMs = TICK_STEP_MS / SUBSTEPS_PER_TICK;
		while (this.#accumulatorMs >= TICK_STEP_MS) {
			this.#accumulatorMs -= TICK_STEP_MS;
			for (let sub = 0; sub < SUBSTEPS_PER_TICK; sub++) this.#substep(substepMs);
		}
	}
	#substep(substepMs) {
		const seconds = substepMs / 1e3;
		for (const ring of ["inner", "outer"]) {
			const velocity = this.#flick[ring];
			if (velocity === 0) continue;
			const damped = velocity * Math.exp(-3 * seconds);
			this.#flick[ring] = Math.abs(damped) < .05 ? 0 : damped;
			this.#angles[ring] += this.#flick[ring] * seconds;
		}
		this.#world.setRingTargets(this.#angles.inner, this.#angles.outer);
		const outcome = this.#world.step(substepMs);
		this.#observeBall(outcome);
		this.#invalidate();
	}
	/** Region and sensor rules: events fire as the Ball crosses boundaries. */
	#observeBall(outcome) {
		if (this.#ballState !== "free") return;
		const { x, y } = this.#world.ball;
		const distance = Math.hypot(x - this.#maze.centre.x, y - this.#maze.centre.y);
		const innerBoundary = this.#maze.inner.outerWall.radius;
		const moatBoundary = this.#maze.outer.innerWall.radius;
		const region = distance <= 34 ? "home" : distance < innerBoundary ? "inner" : distance < moatBoundary ? "moat" : "outer";
		if (region !== this.#region) {
			this.#emitTransition(this.#region, region);
			this.#region = region;
		}
		if (outcome.trapHit) {
			this.#world.swallowBall();
			this.#ballState = "trapped";
			this.#phase = "results";
			this.#result = "failed";
			this.#events.push({ type: "trapEntered" }, { type: "attemptFailed" });
		} else if (outcome.homeReached) {
			this.#ballState = "home";
			this.#phase = "results";
			this.#result = "solved";
			this.#events.push({ type: "homeReached" }, { type: "attemptSolved" });
		}
		this.#invalidate();
	}
	/**
	* Gate and Transfer events follow from which regions the Ball joined.
	* A moat → inner crossing counts as a Transfer only when it happened
	* inside the Inner Gate's span; the region threshold is the wall's
	* centreline, so this guards a crossing that clips the Gate's edge as
	* the Ring turns.
	*/
	#emitTransition(from, to) {
		if (from === "outer" && to === "moat") this.#events.push({ type: "gatePassed" });
		else if (from === "moat" && to === "inner") {
			this.#events.push({ type: "gatePassed" });
			if (this.#ballInsideInnerGate()) this.#events.push({ type: "transferPassed" });
		} else if (from === "moat" && to === "outer") this.#events.push({ type: "returnedToOuterRing" });
		else if (from === "inner" && to === "moat") this.#events.push({ type: "gatePassed" });
	}
	/** True when the Ball's polar sits inside the Inner Ring's Gate span. */
	#ballInsideInnerGate() {
		const polar = Math.atan2(this.#world.ball.y - this.#maze.centre.y, this.#world.ball.x - this.#maze.centre.x);
		const gate = this.#maze.inner.outerWall.gates[0];
		if (gate === void 0) return false;
		return Math.abs(wrapToPi(polar - (gate.angle + this.#world.ringBodyAngle("inner")))) <= gate.halfAngle;
	}
	/** The current immutable snapshot. */
	get snapshot() {
		this.#snapshot ??= Object.freeze({
			phase: this.#phase,
			maze: this.#maze,
			rings: Object.freeze({
				inner: Object.freeze({ angle: this.#angles.inner }),
				outer: Object.freeze({ angle: this.#angles.outer })
			}),
			activeRing: this.#drag?.ring ?? null,
			result: this.#result,
			ball: Object.freeze({
				...this.#world.ball,
				radius: this.#world.ballRadius,
				state: this.#ballState,
				region: this.#ballRegion()
			})
		});
		return this.#snapshot;
	}
	/** Drain the event stream: all events since the last call, in order. */
	takeEvents() {
		return Object.freeze(this.#events.splice(0, this.#events.length));
	}
	/**
	* Hit areas: the touch's radial position decides the Ring. Inside the
	* Inner Ring's outer wall turns the Inner Ring; between that wall and
	* the rim turns the Outer Ring; outside the rim nothing (spec: "Input
	* rules").
	*/
	#ringAt(x, y) {
		const radius = Math.hypot(x - this.#maze.centre.x, y - this.#maze.centre.y);
		if (radius <= this.#maze.inner.outerWall.radius) return "inner";
		if (radius <= this.#maze.outer.outerWall.radius) return "outer";
		return null;
	}
	/** The pointer's polar angle around the Maze centre, radians. */
	#polarAngle(x, y) {
		return Math.atan2(y - this.#maze.centre.y, x - this.#maze.centre.x);
	}
	/** Flick velocity from the drag's recent samples, capped and dead-zoned. */
	#flickVelocityOf(drag, upTimestampMs) {
		const samples = drag.samples;
		const last = samples[samples.length - 1];
		if (last === void 0 || samples.length < 2) return 0;
		let first = samples[0];
		for (const sample of samples) {
			if (upTimestampMs - sample.timestampMs <= 90) {
				first = sample;
				break;
			}
			first = sample;
		}
		const seconds = (last.timestampMs - first.timestampMs) / 1e3;
		if (seconds <= 0) return 0;
		const velocity = wrapToPi(last.angle - first.angle) / seconds;
		const capped = Math.max(-5, Math.min(MAX_FLICK_RAD_PER_S, velocity));
		return Math.abs(capped) < FLICK_DEAD_RAD_PER_S ? 0 : capped;
	}
	/** True when an Entry Gate of the rim sits beneath the Spout. */
	#entryGateAligned() {
		const spoutPolar = this.#polarAngle(this.#maze.spout.x, this.#maze.spout.y);
		return this.#maze.outer.outerWall.gates.some((gate) => Math.abs(wrapToPi(spoutPolar - (gate.angle + this.#angles.outer))) <= gate.halfAngle);
	}
	#ballRegion() {
		return this.#ballState === "held" ? "spout" : this.#ballState === "home" ? "home" : this.#region;
	}
	#invalidate() {
		this.#snapshot = void 0;
	}
};
// scripts/ssr-probe.ts
var session = new GameSession(createHandmadeMaze());
for (let i = 0; i < 10; i++) session.tick(1e3 / 60);
console.log("PROBE ball state:", session.snapshot.ball.state, "phase:", session.snapshot.phase);
export {};
