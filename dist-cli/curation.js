// src/content/maze.ts
/** Recursively freeze content data: shared Maze references cannot be mutated. */
function deepFreeze(value) {
	if (value !== null && typeof value === "object") {
		for (const property of Object.values(value)) deepFreeze(property);
		Object.freeze(value);
	}
	return value;
}
// src/session/geometry.ts
var TAU = Math.PI * 2;
/** Wrap an angle to [-π, π), the range atan2 returns. */
function wrapToPi(angle) {
	let wrapped = angle % TAU;
	if (wrapped >= Math.PI) wrapped -= TAU;
	if (wrapped < -Math.PI) wrapped += TAU;
	return wrapped;
}
// src/content/rng.ts
/** xmur3: hash a seed string into a 32-bit state generator. */
function xmur3(seed) {
	let h = 0x6a09e667 ^ seed.length;
	for (let i = 0; i < seed.length; i++) {
		h = Math.imul(h ^ seed.charCodeAt(i), 0xcc9e2d51);
		h = h << 13 | h >>> 19;
	}
	return () => {
		h = Math.imul(h ^ h >>> 16, 0x85ebca6b);
		h = Math.imul(h ^ h >>> 13, 0xc2b2ae35);
		h ^= h >>> 16;
		return h >>> 0;
	};
}
/** mulberry32: a 32-bit PRNG producing uniform draws in [0, 1). */
function mulberry32(state) {
	let a = state >>> 0;
	return () => {
		a = a + 0x6d2b79f5 | 0;
		let t = Math.imul(a ^ a >>> 15, 1 | a);
		t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	};
}
/** A seeded deterministic random source (see the module comment). */
function createRng(seed) {
	const rng = {
		next: mulberry32(xmur3(seed)()),
		int: (min, max) => min + Math.floor(rng.next() * (max - min + 1)),
		range: (min, max) => min + rng.next() * (max - min),
		pick: (items) => {
			const item = items[rng.int(0, items.length - 1)];
			if (item === void 0) throw new Error("picked from an empty list");
			return item;
		},
		chance: (p) => rng.next() < p
	};
	return rng;
}
// src/content/tiers.ts
var TIER_RULES = {
	"warm-up": {
		label: "Warm-Up",
		timer: false,
		rimGates: {
			min: 2,
			max: 3
		},
		moatGates: {
			min: 2,
			max: 3
		},
		transferGates: {
			min: 1,
			max: 1
		},
		homeGates: {
			min: 1,
			max: 1
		},
		pockets: {
			min: 2,
			max: 2
		},
		traps: {
			min: 0,
			max: 0
		}
	},
	traps: {
		label: "Traps",
		timer: false,
		rimGates: {
			min: 3,
			max: 4
		},
		moatGates: {
			min: 3,
			max: 4
		},
		transferGates: {
			min: 1,
			max: 2
		},
		homeGates: {
			min: 1,
			max: 2
		},
		pockets: {
			min: 2,
			max: 3
		},
		traps: {
			min: 1,
			max: 2
		}
	},
	"against-the-clock": {
		label: "Against the Clock",
		timer: true,
		rimGates: {
			min: 4,
			max: 5
		},
		moatGates: {
			min: 4,
			max: 5
		},
		transferGates: {
			min: 2,
			max: 3
		},
		homeGates: {
			min: 1,
			max: 2
		},
		pockets: {
			min: 3,
			max: 3
		},
		traps: {
			min: 2,
			max: 3
		}
	}
};
/** Absolute angle of the rim Pocket — and so of every inward drop (the
* entry drop lands here; the solver aligns Gates to this angle). */
var POCKET_ANGLE_DROP_ZONE = -Math.PI / 2 + .355;
/** Absolute angle of the hub Pocket at 12 o'clock around Home. */
var HUB_POCKET_ANGLE = -Math.PI / 2;
/** The spike's fixed frame: radii, centre, Spout, hub, Paddle spans. */
var FRAME = {
	centre: {
		x: 281.25,
		y: 340
	},
	spout: {
		x: 281.25,
		y: 96
	},
	innermostWall: 70,
	innerOuterWall: 130,
	outerInnerWall: 150,
	rim: 220,
	homeRadius: 20,
	rimPocket: {
		halfAngle: .09,
		innerRadius: 150,
		outerRadius: 220
	},
	hubPocket: {
		halfAngle: .35,
		innerRadius: 20,
		outerRadius: 88
	},
	outerPaddle: {
		innerRadius: 154,
		outerRadius: 240
	},
	innerPaddle: {
		innerRadius: 74,
		outerRadius: 126
	},
	trap: {
		innerRadius: 160,
		outerRadius: 210
	}
};
/** Minimum separation of Home Gates (there are at most two). */
var HOME_GATE_SEPARATION = .9;
var gate = (angle, halfAngle) => ({
	angle: wrapToPi(angle),
	halfAngle
});
/** True when `angle` sits within `window` radians of `centre` (mod 2π). */
var near = (angle, centre, window) => Math.abs(wrapToPi(angle - centre)) <= window;
/** True when no already-placed Gate of this wall is too close. */
var separated = (angle, placed, minSep) => placed.every((other) => !near(angle, other.angle, minSep));
/**
* Separation ladder for wall Gates: five Gates plus the placement windows
* around the Pocket and the entry corridor can make a wide separation
* unsatisfiable for unlucky layouts, so the wall retries at narrower
* separations (still wide enough that openings never merge). The ladder
* is fixed, so every seed still draws the same sequence and terminates
* with the same Maze.
*/
var SEPARATION_LADDER = [
	.55,
	.5,
	.45
];
/**
* Place `count` Gates in one wall, satisfying `bans` pairwise-separated.
* Returns the placements in draw order; throws only if every rung fails
* (which the ladder makes effectively impossible).
*/
var placeWall = (rng, count, halfAngleRange, bans) => {
	let lastError = null;
	for (const separation of SEPARATION_LADDER) try {
		const placed = [];
		const placements = [];
		for (let i = 0; i < count; i++) {
			const placement = placeGate(rng, halfAngleRange, (angle, halfAngle) => separated(angle, placed, separation) && bans(angle, halfAngle), "wall gate");
			placed.push(gate(placement.angle, placement.halfAngle));
			placements.push(placement);
		}
		return placements;
	} catch (error) {
		lastError = error;
	}
	throw lastError ?? /* @__PURE__ */ new Error("the generator could not place a wall");
};
/**
* Rejection-sample a placement; if rejections run long, fall back to a
* deterministic grid scan so every seed terminates identically. The
* constraint sees the drawn half-angle, so bans can be edge-aware.
*/
var placeGate = (rng, halfAngleRange, allowed, label = "gate") => {
	const halfAngle = rng.range(halfAngleRange.min, halfAngleRange.max);
	for (let attempt = 0; attempt < 64; attempt++) {
		const angle = rng.range(-Math.PI, Math.PI);
		if (allowed(angle, halfAngle)) return {
			angle,
			halfAngle
		};
	}
	if (label === "trap") console.log("TRAP DEBUG halfAngle", halfAngle);
	for (let k = 0; k < 256; k++) {
		const angle = wrapToPi(-Math.PI + k * Math.PI / 128);
		const ok = allowed(angle, halfAngle);
		if (ok) return {
			angle,
			halfAngle
		};
		if (label === "trap" && k % 32 === 0) console.log("TRAP DEBUG grid k", k, "angle", angle.toFixed(3), "ok", ok);
	}
	throw new Error(`the generator could not place a Gate (${label}); constraints are unsatisfiable`);
};
/** version 1 of the generator. Frozen: its output never changes. */
function generateV1(seed, tier) {
	const rng = createRng(seed);
	const rules = TIER_RULES[tier];
	const rimGates = [];
	const rimCount = rng.int(rules.rimGates.min, rules.rimGates.max);
	rimGates.push(gate(-Math.PI / 2, rng.range(.24, .28)));
	for (const { angle, halfAngle } of placeWall(rng, rimCount - 1, {
		min: .22,
		max: .28
	}, (angle) => !near(angle, POCKET_ANGLE_DROP_ZONE, .7) && !near(angle, Math.PI / 2, .7))) rimGates.push(gate(angle, halfAngle));
	const moatGates = [];
	const moatCount = rng.int(rules.moatGates.min, rules.moatGates.max);
	for (const { angle, halfAngle } of placeWall(rng, moatCount, {
		min: .22,
		max: .26
	}, (angle) => !near(angle, POCKET_ANGLE_DROP_ZONE, .6) && !near(angle, -Math.PI / 2, .55))) moatGates.push(gate(angle, halfAngle));
	const transferGates = [];
	const transferCount = rng.int(rules.transferGates.min, rules.transferGates.max);
	const order = moatGates.map((_, index) => index);
	for (let i = order.length - 1 > 0 ? order.length - 1 : 0; i > 0; i--) {
		const j = rng.int(0, i);
		const swap = order[i];
		order[i] = order[j];
		order[j] = swap;
	}
	for (const index of order.slice(0, transferCount)) {
		const host = moatGates[index];
		transferGates.push(gate(host.angle, Math.min(rng.range(.18, .22), host.halfAngle - .04)));
	}
	const homeGates = [];
	const homeCount = rng.int(rules.homeGates.min, rules.homeGates.max);
	for (let i = 0; i < homeCount; i++) {
		const { angle, halfAngle } = placeGate(rng, {
			min: .26,
			max: .32
		}, (angle) => separated(angle, homeGates, HOME_GATE_SEPARATION), "home gate");
		homeGates.push(gate(angle, halfAngle));
	}
	const outerPaddle = {
		angle: rng.range(-Math.PI, Math.PI),
		innerRadius: FRAME.outerPaddle.innerRadius,
		outerRadius: FRAME.outerPaddle.outerRadius
	};
	const innerPaddle = {
		angle: rng.range(-Math.PI, Math.PI),
		innerRadius: FRAME.innerPaddle.innerRadius,
		outerRadius: FRAME.innerPaddle.outerRadius
	};
	const traps = [];
	const trapCount = rng.int(rules.traps.min, rules.traps.max);
	for (let i = 0; i < trapCount; i++) {
		const placedTraps = traps;
		const placement = placeGate(rng, {
			min: .15,
			max: .24
		}, (angle, halfAngle) => !near(angle, -Math.PI / 2, 1) && !near(angle, POCKET_ANGLE_DROP_ZONE, 2.1) && placedTraps.every((trap) => !near(angle, trap.angle, .35 + trap.halfAngle + halfAngle)), "trap");
		traps.push({
			angle: placement.angle,
			halfAngle: placement.halfAngle,
			innerRadius: FRAME.trap.innerRadius,
			outerRadius: FRAME.trap.outerRadius
		});
	}
	const pockets = [{
		angle: POCKET_ANGLE_DROP_ZONE,
		...FRAME.rimPocket
	}, {
		angle: HUB_POCKET_ANGLE,
		...FRAME.hubPocket
	}];
	if (rng.int(rules.pockets.min, rules.pockets.max) > 2) pockets.push({
		angle: -Math.PI / 2 - .355,
		...FRAME.rimPocket
	});
	const inner = {
		outerWall: {
			radius: FRAME.innerOuterWall,
			gates: transferGates
		},
		innerWall: {
			radius: FRAME.innermostWall,
			gates: homeGates
		},
		paddles: [innerPaddle],
		traps: []
	};
	const outer = {
		outerWall: {
			radius: FRAME.rim,
			gates: rimGates
		},
		innerWall: {
			radius: FRAME.outerInnerWall,
			gates: moatGates
		},
		paddles: [outerPaddle],
		traps
	};
	return deepFreeze({
		centre: FRAME.centre,
		inner,
		outer,
		spout: FRAME.spout,
		pockets,
		homeRadius: FRAME.homeRadius,
		generatorVersion: 1,
		hasTimer: rules.timer
	});
}
var GENERATORS = /* @__PURE__ */ new Map([[1, generateV1]]);
/**
* Generate the Maze for a seed, Tier and generator version. The same
* arguments always produce a byte-identical Maze; a version's output
* never changes once shipped (ADR 0002), so existing seeds keep
* producing the Mazes players have already scored on.
*/
function generateMaze(seed, tier, generatorVersion = 1) {
	const generator = GENERATORS.get(generatorVersion);
	if (generator === void 0) throw new Error(`unknown generator version: ${generatorVersion}`);
	return generator(seed, tier);
}
// scripts/curation.ts
try {
	generateMaze("bramble", "against-the-clock");
	console.log("OK");
} catch (e) {
	console.log("THREW:", e.message);
}
export {};
