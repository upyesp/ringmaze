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
  { tier: 'traps', seeds: ['bramble', 't-1000', 'paprika', 'zephyr-42', 'sassafras', 'mistral', 'lantern', 'fourteen', 'loden', 'spindle'] },
  { tier: 'against-the-clock', seeds: ['bramble', 'paprika', 'zephyr-42', 'sassafras', 'lantern', 'fourteen', 'loden', 'spindle', 'oubliette', 'kestrel'] },
  { tier: 'dense', seeds: ['rush-hour', 'sardine-tin', 'logjam', 'mosh-pit', 'scrum', 'clutter', 'hoarder', 'packed-lunch', 'gridlock', 'stacked-deck'] },
  { tier: 'ramps', seeds: ['pogo', 'ski-jump', 'trapeze', 'catapult', 'birdman', 'stunt-double', 'air-mail', 'moon-boot', 'high-wire', 'paper-plane'] },
  { tier: 'black-hole', seeds: ['pulsar', 'quasar', 'magnetar', 'dark-star', 'red-shift', 'wormhole', 'nebula', 'warp-nine', 'andromeda', 'callisto'] },
]

/** The checked-in pars for a seed, as produced by `pnpm curation`. */
const CURATED_PARS: ReadonlyMap<string, { rotationPar: number; solveTimeParMs: number }> = new Map([
  ["warm-up:quiet-harbour", { rotationPar: 3.4119450180266693, solveTimeParMs: 2510.8333333333335 }],
  ["warm-up:bramble", { rotationPar: 5.357676791401111, solveTimeParMs: 4600 }],
  ["warm-up:aldford", { rotationPar: 5.018051323527105, solveTimeParMs: 5079.166666666667 }],
  ["warm-up:t-1000", { rotationPar: 6.339783286260701, solveTimeParMs: 6784.999999999999 }],
  ["warm-up:9-volt", { rotationPar: 4.417559533961577, solveTimeParMs: 4082.5 }],
  ["warm-up:paprika", { rotationPar: 4.275184423910379, solveTimeParMs: 3660.833333333333 }],
  ["warm-up:zephyr-42", { rotationPar: 5.58357051785181, solveTimeParMs: 6248.333333333334 }],
  ["warm-up:sassafras", { rotationPar: 6.205018100686568, solveTimeParMs: 6727.499999999999 }],
  ["warm-up:mistral", { rotationPar: 5.228479534477945, solveTimeParMs: 5155.833333333334 }],
  ["warm-up:lantern", { rotationPar: 4.523680469597425, solveTimeParMs: 5635 }],
  ["traps:bramble", { rotationPar: 5.385645897129645, solveTimeParMs: 6689.166666666666 }],
  ["traps:t-1000", { rotationPar: 1.5914944829679172, solveTimeParMs: 2261.6666666666665 }],
  ["traps:paprika", { rotationPar: 4.653084742863665, solveTimeParMs: 3564.9999999999995 }],
  ["traps:zephyr-42", { rotationPar: 4.388064655041145, solveTimeParMs: 4331.666666666667 }],
  ["traps:sassafras", { rotationPar: 5.276177566822798, solveTimeParMs: 5807.5 }],
  ["traps:mistral", { rotationPar: 1.3042623881425408, solveTimeParMs: 2510.8333333333335 }],
  ["traps:lantern", { rotationPar: 4.909614705263275, solveTimeParMs: 5730.833333333334 }],
  ["traps:fourteen", { rotationPar: 4.708972486334143, solveTimeParMs: 3584.1666666666665 }],
  ["traps:loden", { rotationPar: 4.3783367103300215, solveTimeParMs: 3239.166666666667 }],
  ["traps:spindle", { rotationPar: 5.675897284641624, solveTimeParMs: 4849.166666666667 }],
  ["against-the-clock:bramble", { rotationPar: 4.025000000000002, solveTimeParMs: 5155.833333333334 }],
  ["against-the-clock:paprika", { rotationPar: 4.505538435021369, solveTimeParMs: 4810.833333333334 }],
  ["against-the-clock:zephyr-42", { rotationPar: 5.145927020292014, solveTimeParMs: 4082.5 }],
  ["against-the-clock:sassafras", { rotationPar: 2.4384314597272985, solveTimeParMs: 2645 }],
  ["against-the-clock:lantern", { rotationPar: 4.651184467562832, solveTimeParMs: 3948.333333333333 }],
  ["against-the-clock:fourteen", { rotationPar: 4.959936883892368, solveTimeParMs: 6152.499999999999 }],
  ["against-the-clock:loden", { rotationPar: 4.674721129472873, solveTimeParMs: 4925.833333333334 }],
  ["against-the-clock:spindle", { rotationPar: 5.9147373757338455, solveTimeParMs: 6133.333333333334 }],
  ["against-the-clock:oubliette", { rotationPar: 3.4056834235507636, solveTimeParMs: 3009.166666666667 }],
  ["against-the-clock:kestrel", { rotationPar: 4.190229326692882, solveTimeParMs: 3028.3333333333335 }],

  ["dense:rush-hour", { rotationPar: 1.8134157581402186, solveTimeParMs: 2050.8333333333335 }],
  ["dense:sardine-tin", { rotationPar: 1.1954180485159693, solveTimeParMs: 1763.3333333333335 }],
  ["dense:logjam", { rotationPar: 4.5958755247013645, solveTimeParMs: 5903.333333333334 }],
  ["dense:mosh-pit", { rotationPar: 1.3032282112242919, solveTimeParMs: 1955 }],
  ["dense:scrum", { rotationPar: 1.3422509383543266, solveTimeParMs: 1609.9999999999998 }],
  ["dense:clutter", { rotationPar: 1.8770810646959077, solveTimeParMs: 2472.5 }],
  ["dense:hoarder", { rotationPar: 4.658604415313546, solveTimeParMs: 4638.333333333333 }],
  ["dense:packed-lunch", { rotationPar: 5.624554482865156, solveTimeParMs: 5903.333333333334 }],
  ["dense:gridlock", { rotationPar: 3.504374724264839, solveTimeParMs: 3507.4999999999995 }],
  ["dense:stacked-deck", { rotationPar: 2.3958020364420745, solveTimeParMs: 2894.166666666667 }],
  ["ramps:pogo", { rotationPar: 3.9143673827686842, solveTimeParMs: 2549.166666666667 }],
  ["ramps:ski-jump", { rotationPar: 2.5640193930334183, solveTimeParMs: 2261.6666666666665 }],
  ["ramps:trapeze", { rotationPar: 3.2625297733877265, solveTimeParMs: 2453.3333333333335 }],
  ["ramps:catapult", { rotationPar: 2.5415570578330984, solveTimeParMs: 2625.8333333333335 }],
  ["ramps:birdman", { rotationPar: 2.2365705470056483, solveTimeParMs: 2395.8333333333335 }],
  ["ramps:stunt-double", { rotationPar: 2.1599816357969766, solveTimeParMs: 1935.8333333333333 }],
  ["ramps:air-mail", { rotationPar: 4.4197359873930155, solveTimeParMs: 3603.333333333333 }],
  ["ramps:moon-boot", { rotationPar: 3.7464226864580596, solveTimeParMs: 2932.5 }],
  ["ramps:high-wire", { rotationPar: 4.025000000000002, solveTimeParMs: 3181.666666666667 }],
  ["ramps:paper-plane", { rotationPar: 1.5587969235652157, solveTimeParMs: 2645 }],
  ["black-hole:pulsar", { rotationPar: 3.5970820665716494, solveTimeParMs: 2434.166666666667 }],
  ["black-hole:quasar", { rotationPar: 3.6436516892951607, solveTimeParMs: 2491.666666666667 }],
  ["black-hole:magnetar", { rotationPar: 6.0406177689970635, solveTimeParMs: 3315.833333333333 }],
  ["black-hole:dark-star", { rotationPar: 2.976066788289768, solveTimeParMs: 2376.666666666667 }],
  ["black-hole:red-shift", { rotationPar: 3.323252538597043, solveTimeParMs: 2472.5 }],
  ["black-hole:wormhole", { rotationPar: 2.804710353476396, solveTimeParMs: 1974.1666666666665 }],
  ["black-hole:nebula", { rotationPar: 3.5488099906994792, solveTimeParMs: 2625.8333333333335 }],
  ["black-hole:warp-nine", { rotationPar: 3.385206854402241, solveTimeParMs: 2568.3333333333335 }],
  ["black-hole:andromeda", { rotationPar: 3.4336602691781932, solveTimeParMs: 2415 }],
  ["black-hole:callisto", { rotationPar: 2.742876302704167, solveTimeParMs: 2568.3333333333335 }],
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
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 0.8002959213202923, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.3242560564636987, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0.4375659801873443, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.5293427311401944, role: 'align' },
    ],
    rotation: 2.9669087113275388,
  }],
  ["warm-up:bramble", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.1215775118967053, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.5695948169531744, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: -0.7020378833106906, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4568115005163609, role: 'align' },
    ],
    rotation: 4.658849383827054,
  }],
  ["warm-up:aldford", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.3890488281449178, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9227112226238918, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.6700104279630323, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.29351246206053627, role: 'align' },
    ],
    rotation: 4.36352289002357,
  }],
  ["warm-up:t-1000", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.54964487764006, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 1.54964487764006, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.36321015389098243, role: 'align' },
    ],
    rotation: 5.5128550315310445,
  }],
  ["warm-up:9-volt", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.402675741817712, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -3.047158863378319, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.400000000000001, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4413561164883273, role: 'align' },
    ],
    rotation: 3.841356116488328,
  }],
  ["warm-up:paprika", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -2.3604552551903093, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.053134213095999, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.400000000000001, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3175516729655463, role: 'align' },
    ],
    rotation: 3.717551672965547,
  }],
  ["warm-up:zephyr-42", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1121043480877737, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 1.0275565581316533, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.2277221530438327, role: 'align' },
    ],
    rotation: 4.855278711175488,
  }],
  ["warm-up:sassafras", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.9813634548037555, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.1439731310729804, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 1.3626711831494749, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.700000000000001, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3329967304910184, role: 'align' },
    ],
    rotation: 5.395667913640494,
  }],
  ["warm-up:mistral", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.2529881923533024, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.9748759790222703, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.7218877866689679, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.22461615635532972, role: 'align' },
    ],
    rotation: 4.5465039430243,
  }],
  ["warm-up:lantern", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.593890210530708, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.7378042751681266, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.43363519095428105, role: 'align' },
    ],
    rotation: 3.933635190954283,
  }],
  ["traps:bramble", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.6658392105124964, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.419834072810039, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.7539948622975421, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.7000000000000015, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.22917548303258273, role: 'align' },
    ],
    rotation: 4.683170345330126,
  }],
  ["traps:t-1000", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 2.2621728491050277, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9375328912515974, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.7125279714649677, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: -0.6713802745940909, role: 'align' },
    ],
    rotation: 1.3839082460590586,
  }],
  ["traps:paprika", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -2.3604552551903093, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.053134213095999, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.7000000000000015, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.34616064596840257, role: 'align' },
    ],
    rotation: 4.0461606459684045,
  }],
  ["traps:zephyr-42", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.8975121957536736, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.6276189699785251, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.41570839568795126, role: 'align' },
    ],
    rotation: 3.8157083956879525,
  }],
  ["traps:sassafras", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.390622023914836, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.1498412366936406, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: -0.24078078722119534, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.8000000000000025, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.547199705668191, role: 'align' },
    ],
    rotation: 4.58798049288939,
  }],
  ["traps:mistral", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.2529881923533024, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.7635173424422703, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: 0.7218877866689679, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: 0.4122534204115025, role: 'align' },
    ],
    rotation: 1.1341412070804704,
  }],
  ["traps:lantern", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.593890210530708, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.0432687543886163, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.8000000000000016, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.469230178489803, role: 'align' },
    ],
    rotation: 4.269230178489805,
  }],
  ["traps:fourteen", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 0.6176554896589268, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9609517739420625, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 1.0809246640074774, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.013834019761342, role: 'align' },
    ],
    rotation: 4.09475868376882,
  }],
  ["traps:loden", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: -2.1107818032202976, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.5472555326951745, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.43647372947487684, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.3707755838555773, role: 'align' },
    ],
    rotation: 3.807249313330454,
  }],
  ["traps:spindle", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 0.7519089944505679, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -3.12806168564846, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: 0.9003555985353993, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.6000000000000023, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4352072576747066, role: 'align' },
    ],
    rotation: 4.935562856210108,
  }],
  ["against-the-clock:bramble", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 0.8609960614276297, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.2350718680344008, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0, role: 'align' },
    ],
    rotation: 3.5000000000000018,
  }],
  ["against-the-clock:paprika", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: 2.4128077638367182, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1412431878031226, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.6000000000000023, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.31785950871423196, role: 'align' },
    ],
    rotation: 3.9178595087142343,
  }],
  ["against-the-clock:zephyr-42", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1111133395854345, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: -1.1111133395854345, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.3636058084945777, role: 'align' },
    ],
    rotation: 4.474719148080013,
  }],
  ["against-the-clock:sassafras", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.9545766011494954, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: 1.1178414339219822, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: -0.5755037481074916, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: 1.5448714342640726, role: 'align' },
    ],
    rotation: 2.120375182371564,
  }],
  ["against-the-clock:lantern", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: 3.097105823645538, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -1.5215270806336827, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.52298115202965, role: 'align' },
    ],
    rotation: 4.044508232663333,
  }],
  ["against-the-clock:fourteen", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.946891946607074, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.044325928714297, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.5898636958842256, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.323124898804789, role: 'align' },
    ],
    rotation: 4.312988594689016,
  }],
  ["against-the-clock:loden", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: -2.1107818032202976, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.7678480152868428, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000017, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.6649748951938008, role: 'align' },
    ],
    rotation: 4.064974895193803,
  }],
  ["against-the-clock:spindle", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 1.2972645929859672, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.3746104507745307, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: 1, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.700000000000001, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.44324989194247344, role: 'align' },
    ],
    rotation: 5.1432498919424745,
  }],
  ["against-the-clock:oubliette", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: 2.4372282231497273, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: -2.281507033626356, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.9663882857018677, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -1.9950755608640138, role: 'align' },
    ],
    rotation: 2.9614638465658816,
  }],
  ["against-the-clock:kestrel", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.3348457778674505, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.9870020660196097, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0.6521562881521596, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.9915213872329556, role: 'align' },
    ],
    rotation: 3.6436776753851152,
  }],

  ["dense:rush-hour", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.3781083045881974, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 2, rotation: -1.124256088816551, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 1.5768832679480163, role: 'align' },
    ],
    rotation: 1.5768832679480163,
  }],
  ["dense:sardine-tin", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: -1.2320854556132725, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: -2.0391188420081083, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -1.0394939552312779, role: 'align' },
    ],
    rotation: 1.0394939552312779,
  }],
  ["dense:logjam", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 2.235007847219376, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.8292416211095577, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.49641349974031534, role: 'align' },
    ],
    rotation: 3.996413499740317,
  }],
  ["dense:mosh-pit", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.919591146424878, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: -1.717101959546694, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 1.1332419228037323, role: 'align' },
    ],
    rotation: 1.1332419228037323,
  }],
  ["dense:scrum", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -2.002395368673103, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 2, rotation: -2.4286699010133375, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -1.1671747290037624, role: 'align' },
    ],
    rotation: 1.1671747290037624,
  }],
  ["dense:clutter", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 1.336152827877044, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 3.1007814477443207, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: -1.632244404083398, role: 'align' },
    ],
    rotation: 1.632244404083398,
  }],
  ["dense:hoarder", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.215423244399581, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.8806158251130474, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.550960361142212, role: 'align' },
    ],
    rotation: 4.050960361142214,
  }],
  ["dense:packed-lunch", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.790445282963112, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: -0.6121508042044761, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.6787661374173961, role: 'align' },
    ],
    rotation: 4.8909169416218745,
  }],
  ["dense:gridlock", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 2.130456170073791, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: -1.7712499967897903, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.6619301994075246, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: -2.3853521695184225, role: 'align' },
    ],
    rotation: 3.047282368925947,
  }],
  ["dense:stacked-deck", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.0994380841921045, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 2, rotation: -1.6802206229709875, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: -0.580782538778883, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: 1.5025235798663994, role: 'align' },
    ],
    rotation: 2.0833061186452824,
  }],
  ["ramps:pogo", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: -1.3352499192272744, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.353231207968968, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.403797724146682, role: 'align' },
    ],
    rotation: 3.403797724146682,
  }],
  ["ramps:ski-jump", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.2101175579793018, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.2459741871406735, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.229582080898625, role: 'align' },
    ],
    rotation: 2.229582080898625,
  }],
  ["ramps:trapeze", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 0.946961503353343, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.2577644978658697, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 2.8369824116415017, role: 'align' },
    ],
    rotation: 2.8369824116415017,
  }],
  ["ramps:catapult", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.7156907027072457, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 2, rotation: 1.293695297912707, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.4219954047945387, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -1.788054210712504, role: 'align' },
    ],
    rotation: 2.2100496155070424,
  }],
  ["ramps:birdman", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 0.5070652099870223, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: -2.2114620229876514, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.49189603808661686, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 1.4529479158313383, role: 'align' },
    ],
    rotation: 1.9448439539179552,
  }],
  ["ramps:stunt-double", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 0.9532505720840136, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 2, rotation: 2.6028979358690223, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -1.878244900693023, role: 'align' },
    ],
    rotation: 1.878244900693023,
  }],
  ["ramps:air-mail", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: -1.53942843002466, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.5674765262035764, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.6000000000000014, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.2432486846895774, role: 'align' },
    ],
    rotation: 3.843248684689579,
  }],
  ["ramps:moon-boot", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.630711447505882, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 2, rotation: -2.9434169494254783, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 2.922284640841558, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.33547421694805957, role: 'align' },
    ],
    rotation: 3.2577588577896175,
  }],
  ["ramps:high-wire", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 2.081097273117611, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.13678643579126, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0, role: 'align' },
    ],
    rotation: 3.5000000000000018,
  }],
  ["ramps:paper-plane", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: 2.1973516831483426, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: -0.9977814036782574, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3576941820306261, role: 'align' },
    ],
    rotation: 1.3554755857088834,
  }],
  ["black-hole:pulsar", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.9105165658515215, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0.9963934464858246, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.1315040027069143, role: 'align' },
    ],
    rotation: 3.127897449192739,
  }],
  ["black-hole:quasar", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.9491970040895112, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 4, rotation: -0.8178136882376784, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.3505790850624613, role: 'align' },
    ],
    rotation: 3.16839277330014,
  }],
  ["black-hole:magnetar", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: -1.3994538256691147, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.6614592398840755, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 2.9000000000000012, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.3527111034757064, role: 'align' },
    ],
    rotation: 5.252711103475708,
  }],
  ["black-hole:dark-star", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.1645972776026245, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.6767131138723919, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0.4878841637302327, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.1000000000000005, role: 'align' },
    ],
    rotation: 2.5878841637302332,
  }],
  ["black-hole:red-shift", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 2.220832779605198, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.4271004579730993, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.4667260117339893, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.423058804437353, role: 'align' },
    ],
    rotation: 2.889784816171342,
  }],
  ["black-hole:wormhole", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 0.6552277463513723, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.6303869710622152, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 4, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.438878568240345, role: 'align' },
    ],
    rotation: 2.438878568240345,
  }],
  ["black-hole:nebula", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: -1.8098841576712998, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.4272437616590357, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0.8408932875428987, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.245028443500127, role: 'align' },
    ],
    rotation: 3.0859217310430256,
  }],
  ["black-hole:warp-nine", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: -1.5664031516186596, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.8255414723072865, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.6000000000000001, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.3436581342628187, role: 'align' },
    ],
    rotation: 2.9436581342628187,
  }],
  ["black-hole:andromeda", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.3739424042252337, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 4, rotation: -0.7213490822139237, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.2644424562018965, role: 'align' },
    ],
    rotation: 2.9857915384158202,
  }],
  ["black-hole:callisto", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 0.851245766557283, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.221311483567726, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.3851098284384062, role: 'align' },
    ],
    rotation: 2.3851098284384062,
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
