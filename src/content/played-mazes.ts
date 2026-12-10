import { generateMaze, GENERATOR_VERSION } from './generator'
import type { MazeModel } from './maze'
import { timerFor } from './pars'
import type { Route } from './solver'
import type { CuratedMaze } from './verify'
import type { Tier } from './tiers'

/**
 * The played content (spec: "Content pipeline — Curation"): the curated
 * list, checked in as content data, regenerated at runtime from its
 * seeds. This is the full thirty curated Mazes — ten per Tier (ticket
 * #11) — exactly as a fresh `pnpm curation` run produces them, never a
 * hand edit: the same generator version reproduces every entry, and the
 * content tests pin each pars figure and every route step against a
 * fresh solve.
 *
 * The pars below are the pipeline's verified output for generator
 * version {@link GENERATOR_VERSION} (a content test pins each entry
 * against a fresh solve, so the data cannot silently drift from the
 * generator). The routes are checked in for the same reason: the solver
 * takes seconds of simulation per Maze — far too slow for game start-up
 * or a first Hint — so its verified output travels with the seed, and a
 * content test pins every step against a fresh solve. The hand-made
 * Maze stays out of the played set: it is the physics spike's dev
 * fixture.
 */

/** One played Maze: its checked-in curated entry, its generated model and its solver route. */
export interface PlayedMaze {
  readonly curated: CuratedMaze
  readonly maze: MazeModel
  /** The checked-in Route (ADR 0002: the solver's route supplies the Maze's Pars and its Hints). */
  readonly route: Route
}

/** The played seeds per Tier, in order (Maze numbering is positional). */
const PLAYED_SEEDS: readonly { readonly tier: Tier; readonly seeds: readonly string[] }[] = [
  { tier: 'warm-up', seeds: ['quiet-harbour', 'bramble', 'aldford', 't-1000', '9-volt', 'paprika', 'zephyr-42', 'sassafras', 'mistral', 'lantern'] },
  { tier: 'traps', seeds: ['bramble', 'aldford', 't-1000', 'paprika', 'zephyr-42', 'sassafras', 'mistral', 'lantern', 'fourteen', 'loden'] },
  { tier: 'against-the-clock', seeds: ['bramble', 'paprika', 'zephyr-42', 'sassafras', 'lantern', 'fourteen', 'loden', 'spindle', 'oubliette', 'kestrel'] },
]

/** The checked-in pars for a seed, as produced by `pnpm curation`. */
const CURATED_PARS: ReadonlyMap<string, { rotationPar: number; solveTimeParMs: number }> = new Map([
  ["warm-up:quiet-harbour", { rotationPar: 4.376578540111044, solveTimeParMs: 4331.666666666667 }],
  ["warm-up:bramble", { rotationPar: 5.588166710324289, solveTimeParMs: 6286.666666666667 }],
  ["warm-up:aldford", { rotationPar: 5.01839084401755, solveTimeParMs: 5002.5 }],
  ["warm-up:t-1000", { rotationPar: 6.339845198214446, solveTimeParMs: 6689.166666666666 }],
  ["warm-up:9-volt", { rotationPar: 4.188869327416575, solveTimeParMs: 4331.666666666667 }],
  ["warm-up:paprika", { rotationPar: 4.5035476159671335, solveTimeParMs: 4580.833333333333 }],
  ["warm-up:zephyr-42", { rotationPar: 5.5857310058419705, solveTimeParMs: 5117.5 }],
  ["warm-up:sassafras", { rotationPar: 6.205279020602305, solveTimeParMs: 6190.833333333334 }],
  ["warm-up:mistral", { rotationPar: 5.230571498148824, solveTimeParMs: 5711.666666666667 }],
  ["warm-up:lantern", { rotationPar: 4.524172891776114, solveTimeParMs: 3660.833333333333 }],
  ["traps:bramble", { rotationPar: 5.032391847893321, solveTimeParMs: 5309.166666666667 }],
  ["traps:aldford", { rotationPar: 1.516356957397761, solveTimeParMs: 2127.5 }],
  ["traps:t-1000", { rotationPar: 2.0206597677743936, solveTimeParMs: 2951.666666666667 }],
  ["traps:paprika", { rotationPar: 4.883115865864968, solveTimeParMs: 5500.833333333334 }],
  ["traps:zephyr-42", { rotationPar: 4.391761708704668, solveTimeParMs: 4082.5 }],
  ["traps:sassafras", { rotationPar: 5.276150477663449, solveTimeParMs: 5769.166666666667 }],
  ["traps:mistral", { rotationPar: 2.745553939822118, solveTimeParMs: 3526.666666666667 }],
  ["traps:lantern", { rotationPar: 2.324596133786565, solveTimeParMs: 2338.3333333333335 }],
  ["traps:fourteen", { rotationPar: 4.734876429355484, solveTimeParMs: 5213.333333333334 }],
  ["traps:loden", { rotationPar: 3.3464409824018597, solveTimeParMs: 2300 }],
  ["against-the-clock:bramble", { rotationPar: 4.520382443849811, solveTimeParMs: 5270.833333333334 }],
  ["against-the-clock:paprika", { rotationPar: 4.504232124179069, solveTimeParMs: 4887.5 }],
  ["against-the-clock:zephyr-42", { rotationPar: 4.51386124345235, solveTimeParMs: 3545.833333333333 }],
  ["against-the-clock:sassafras", { rotationPar: 5.157548895819902, solveTimeParMs: 4715 }],
  ["against-the-clock:lantern", { rotationPar: 4.094206565307851, solveTimeParMs: 3104.9999999999995 }],
  ["against-the-clock:fourteen", { rotationPar: 1.8991973591740847, solveTimeParMs: 2338.3333333333335 }],
  ["against-the-clock:loden", { rotationPar: 5.313744777244565, solveTimeParMs: 4523.333333333333 }],
  ["against-the-clock:spindle", { rotationPar: 5.467016756896278, solveTimeParMs: 5654.166666666667 }],
  ["against-the-clock:oubliette", { rotationPar: 3.679672070767181, solveTimeParMs: 3449.9999999999995 }],
  ["against-the-clock:kestrel", { rotationPar: 3.83984193777083, solveTimeParMs: 2932.5 }],
])

/**
 * The played Mazes in progression order: Warm-Up 1–10, Traps 1–10,
 * Against the Clock 1–10 (GLOSSARY: Tier — Maze numbering is positional
 * within its Tier). Each Timer is derived from its entry's pars by
 * the pipeline's own rule (`timerFor`), never restated.
 */
export const PLAYED_MAZES: readonly CuratedMaze[] = PLAYED_SEEDS.flatMap(({ tier, seeds }) =>
  seeds.map((seed, index) => {
    const pars = CURATED_PARS.get(`${tier}:${seed}`)
    if (pars === undefined) {
      throw new Error(`no checked-in pars for ${tier}:${seed}`)
    }
    return {
      tier,
      number: index + 1,
      seed,
      generatorVersion: GENERATOR_VERSION,
      pars,
      timerMs: timerFor(tier, pars),
    }
  }),
)

/**
 * The checked-in Routes for the played seeds, as produced by the same
 * pipeline run as {@link CURATED_PARS} (the solver is deterministic, so
 * a fresh solve of the same seed reproduces every step bit for bit).
 * The Route is content (GLOSSARY: it "supplies a Maze's Pars and its
 * Hints"); the Hints ticket consumes it, never re-solves.
 */
const CURATED_ROUTES: ReadonlyMap<string, Route> = new Map([
  ["warm-up:quiet-harbour", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.624594817317969, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.3242560564636987, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.40572046966177666, role: 'align' },
    ],
    rotation: 3.805720469661778,
  }],
  ["warm-up:bramble", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.1215775118967053, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.5695948169531744, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: -0.7020378833106906, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.6000000000000014, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.5572375169712984, role: 'align' },
    ],
    rotation: 4.859275400281991,
  }],
  ["warm-up:aldford", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.3890488281449178, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9227112226238918, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.6700104279630323, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.2938076972696191, role: 'align' },
    ],
    rotation: 4.363818125232653,
  }],
  ["warm-up:t-1000", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.54964487764006, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 1.54964487764006, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.36326399037250034, role: 'align' },
    ],
    rotation: 5.512908868012563,
  }],
  ["warm-up:9-volt", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.402675741817712, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -3.047158863378319, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.300000000000001, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3424950673187599, role: 'align' },
    ],
    rotation: 3.642495067318761,
  }],
  ["warm-up:paprika", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -2.3604552551903093, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.053134213095999, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.500000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4161283617105491, role: 'align' },
    ],
    rotation: 3.9161283617105513,
  }],
  ["warm-up:zephyr-42", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1121043480877737, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 1.0275565581316533, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.22960083825266775, role: 'align' },
    ],
    rotation: 4.857157396384323,
  }],
  ["warm-up:sassafras", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.9813634548037555, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.1439731310729804, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 1.3626711831494749, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.700000000000001, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.33322361737426753, role: 'align' },
    ],
    rotation: 5.3958948005237435,
  }],
  ["warm-up:mistral", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.2529881923533024, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.9748759790222703, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.7218877866689679, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.22643525519957275, role: 'align' },
    ],
    rotation: 4.548323041868543,
  }],
  ["warm-up:lantern", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.593890210530708, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.7378042751681266, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4340633841531414, role: 'align' },
    ],
    rotation: 3.934063384153143,
  }],
  ["traps:bramble", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.6658392105124964, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.419834072810039, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.44984314908486644, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.7000000000000015, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.22614976212671722, role: 'align' },
    ],
    rotation: 4.3759929112115845,
  }],
  ["traps:aldford", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.3890488281449178, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: 1.8827406859489195, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0.4936918578040017, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.8248794094983993, role: 'align' },
    ],
    rotation: 1.318571267302401,
  }],
  ["traps:t-1000", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 2.2621728491050277, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9375328912515974, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.7125279714649677, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: -1.0445674787736356, role: 'align' },
    ],
    rotation: 1.7570954502386034,
  }],
  ["traps:paprika", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -2.3604552551903093, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.053134213095999, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.800000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4461877094477966, role: 'align' },
    ],
    rotation: 4.246187709447799,
  }],
  ["traps:zephyr-42", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.8975121957536736, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.6276189699785251, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4189232249605799, role: 'align' },
    ],
    rotation: 3.818923224960581,
  }],
  ["traps:sassafras", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.390622023914836, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.1498412366936406, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: -0.24078078722119534, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.8000000000000025, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.547176149877453, role: 'align' },
    ],
    rotation: 4.587956937098651,
  }],
  ["traps:mistral", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.7635173424422703, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: 1.9748759790222703, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: 0.4125622295187019, role: 'align' },
    ],
    rotation: 2.3874382085409724,
  }],
  ["traps:lantern", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.9517005290752634, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.0432687543886163, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0.6689914265232471, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: 1.3523965158998532, role: 'align' },
    ],
    rotation: 2.0213879424231003,
  }],
  ["traps:fourteen", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 2.230256529216481, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9609517739420625, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: -0.5316763755500769, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.300000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.28560747606338577, role: 'align' },
    ],
    rotation: 4.117283851613465,
  }],
  ["traps:loden", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.3222479568433525, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.5472555326951745, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.9099486803494434, role: 'align' },
    ],
    rotation: 2.9099486803494434,
  }],
  ["against-the-clock:bramble", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.6658392105124964, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.2350718680344008, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: -0.43076734247809534, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0, role: 'align' },
    ],
    rotation: 3.930767342478097,
  }],
  ["against-the-clock:paprika", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: 2.4128077638367182, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1412431878031226, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.6000000000000023, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3167235862426665, role: 'align' },
    ],
    rotation: 3.916723586242669,
  }],
  ["against-the-clock:zephyr-42", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: -2.3168955776234657, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1111133395854345, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.5610866216791637, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.364010111757663, role: 'align' },
    ],
    rotation: 3.9250967334368267,
  }],
  ["against-the-clock:sassafras", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.9545766011494954, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.6841339180941355, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: -0.5755037481074916, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.7000000000000015, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.2093213786924224, role: 'align' },
    ],
    rotation: 4.484825126799915,
  }],
  ["against-the-clock:lantern", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: 3.097105823645538, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 1.4965313312133728, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.0636482907934544, role: 'align' },
    ],
    rotation: 3.560179622006827,
  }],
  ["against-the-clock:fourteen", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 0.6176554896589268, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: -2.8815610045570907, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0.8316502843861453, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: 0.819825680113059, role: 'align' },
    ],
    rotation: 1.6514759644992043,
  }],
  ["against-the-clock:loden", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: -2.1107818032202976, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.7678480152868428, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: -4.100000000000001, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: -0.5206476323865772, role: 'align' },
    ],
    rotation: 4.620647632386579,
  }],
  ["against-the-clock:spindle", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 1.2972645929859672, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.3746104507745307, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: 1.0143954551303143, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.23953215956210006, role: 'align' },
    ],
    rotation: 4.753927614692416,
  }],
  ["against-the-clock:oubliette", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: 2.4372282231497273, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: -2.281507033626356, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: -1.0677392404915365, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.1319756036538386, role: 'align' },
    ],
    rotation: 3.199714844145375,
  }],
  ["against-the-clock:kestrel", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.9870020660196097, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: -0.6811729761692726, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.657820013196667, role: 'align' },
    ],
    rotation: 3.3389929893659396,
  }],
])

/** The checked-in Route of a played Maze; a missing entry is a content bug. */
function routeFor(curated: CuratedMaze): Route {
  const route = CURATED_ROUTES.get(`${curated.tier}:${curated.seed}`)
  if (route === undefined) {
    throw new Error(`no checked-in route for ${curated.tier}:${curated.seed}`)
  }
  return route
}

/**
 * The played Mazes, each regenerated at runtime from its seed
 * (spec: "Mazes [are] regenerated from seeds at runtime, so content is
 * tiny and reproducible"). Deterministic: the same list every call.
 */
export function playedMazes(): PlayedMaze[] {
  return PLAYED_MAZES.map((curated) => ({
    curated,
    maze: generateMaze(curated.seed, curated.tier, curated.generatorVersion),
    route: routeFor(curated),
  }))
}

/** The first played Maze: where a fresh install begins. */
export function firstPlayedMaze(): PlayedMaze {
  const first = playedMazes()[0]
  if (first === undefined) {
    throw new Error('the played set is empty')
  }
  return first
}
