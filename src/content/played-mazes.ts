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
  { tier: 'traps', seeds: ['bramble', 'aldford', 't-1000', '9-volt', 'paprika', 'zephyr-42', 'sassafras', 'lantern', 'fourteen', 'loden'] },
  { tier: 'against-the-clock', seeds: ['bramble', 'aldford', '9-volt', 'paprika', 'zephyr-42', 'sassafras', 'lantern', 'fourteen', 'loden', 'oubliette'] },
]

/** The checked-in pars for a seed, as produced by `pnpm curation`. */
const CURATED_PARS: ReadonlyMap<string, { rotationPar: number; solveTimeParMs: number }> = new Map([
  ["warm-up:quiet-harbour", { rotationPar: 4.376757904385472, solveTimeParMs: 4830 }],
  ["warm-up:bramble", { rotationPar: 5.664014374309133, solveTimeParMs: 5251.666666666667 }],
  ["warm-up:aldford", { rotationPar: 5.246076131450587, solveTimeParMs: 5002.5 }],
  ["warm-up:t-1000", { rotationPar: 6.33484693800679, solveTimeParMs: 5903.333333333334 }],
  ["warm-up:9-volt", { rotationPar: 4.417771806279915, solveTimeParMs: 4312.5 }],
  ["warm-up:paprika", { rotationPar: 4.275408602845357, solveTimeParMs: 5845.833333333334 }],
  ["warm-up:zephyr-42", { rotationPar: 4.963430608706799, solveTimeParMs: 4868.333333333334 }],
  ["warm-up:sassafras", { rotationPar: 6.20465361900993, solveTimeParMs: 6554.999999999999 }],
  ["warm-up:mistral", { rotationPar: 6.079381853107925, solveTimeParMs: 5136.666666666667 }],
  ["warm-up:lantern", { rotationPar: 4.753801178924614, solveTimeParMs: 5481.666666666667 }],
  ["traps:bramble", { rotationPar: 5.385505265411064, solveTimeParMs: 6190.833333333334 }],
  ["traps:aldford", { rotationPar: 2.991122489758466, solveTimeParMs: 3296.666666666667 }],
  ["traps:t-1000", { rotationPar: 2.0228291274014056, solveTimeParMs: 3219.9999999999995 }],
  ["traps:9-volt", { rotationPar: 2.8596834696066034, solveTimeParMs: 3584.1666666666665 }],
  ["traps:paprika", { rotationPar: 4.882813124083779, solveTimeParMs: 5040.833333333334 }],
  ["traps:zephyr-42", { rotationPar: 4.1617286044413895, solveTimeParMs: 5558.333333333334 }],
  ["traps:sassafras", { rotationPar: 5.046238847767529, solveTimeParMs: 5807.5 }],
  ["traps:lantern", { rotationPar: 4.682332348968474, solveTimeParMs: 5347.5 }],
  ["traps:fourteen", { rotationPar: 4.354360713838595, solveTimeParMs: 4676.666666666667 }],
  ["traps:loden", { rotationPar: 4.0767911662648775, solveTimeParMs: 3181.666666666667 }],
  ["against-the-clock:bramble", { rotationPar: 4.422873290782669, solveTimeParMs: 4945 }],
  ["against-the-clock:aldford", { rotationPar: 1.9513175036744679, solveTimeParMs: 3009.166666666667 }],
  ["against-the-clock:9-volt", { rotationPar: 1.9789122108651829, solveTimeParMs: 2376.666666666667 }],
  ["against-the-clock:paprika", { rotationPar: 4.505514041425468, solveTimeParMs: 5136.666666666667 }],
  ["against-the-clock:zephyr-42", { rotationPar: 4.725659295488742, solveTimeParMs: 4044.1666666666665 }],
  ["against-the-clock:sassafras", { rotationPar: 4.741955674336738, solveTimeParMs: 4159.166666666667 }],
  ["against-the-clock:lantern", { rotationPar: 4.514118543199894, solveTimeParMs: 6650.833333333334 }],
  ["against-the-clock:fourteen", { rotationPar: 5.18700927542867, solveTimeParMs: 5481.666666666667 }],
  ["against-the-clock:loden", { rotationPar: 4.674447474611028, solveTimeParMs: 5711.666666666667 }],
  ["against-the-clock:oubliette", { rotationPar: 2.6959470160471946, solveTimeParMs: 2530 }],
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
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4058764385960618, role: 'align' },
    ],
    rotation: 3.805876438596063,
  }],
  ["warm-up:bramble", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 0.37321596066281537, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.020839210512497, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.8427801007648144, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.800000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.2824497899387781, role: 'align' },
    ],
    rotation: 4.925229890703594,
  }],
  ["warm-up:aldford", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.3890488281449178, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9227112226238918, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.6700104279630323, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3917949037331283, role: 'align' },
    ],
    rotation: 4.561805331696163,
  }],
  ["warm-up:t-1000", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.54964487764006, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 1.54964487764006, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.358917677148451, role: 'align' },
    ],
    rotation: 5.508562554788513,
  }],
  ["warm-up:9-volt", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.402675741817712, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -3.047158863378319, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.400000000000001, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4415407011129693, role: 'align' },
    ],
    rotation: 3.84154070111297,
  }],
  ["warm-up:paprika", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -2.3604552551903093, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.053134213095999, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.400000000000001, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.31774661116987524, role: 'align' },
    ],
    rotation: 3.717746611169876,
  }],
  ["warm-up:zephyr-42", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1121043480877737, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -1.1121043480877737, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.2039222681790087, role: 'align' },
    ],
    rotation: 4.316026616266782,
  }],
  ["warm-up:sassafras", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.9813634548037555, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.1439731310729804, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 1.3626711831494749, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.700000000000001, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.33267978990263725, role: 'align' },
    ],
    rotation: 5.395350973052113,
  }],
  ["warm-up:mistral", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 0.5158943989696114, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.9748759790222703, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 1.4589815800526589, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.22743742264988298, role: 'align' },
    ],
    rotation: 5.286419002702544,
  }],
  ["warm-up:lantern", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.593890210530708, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.7378042751681266, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.5337401555866197, role: 'align' },
    ],
    rotation: 4.133740155586621,
  }],
  ["traps:bramble", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.6658392105124964, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.419834072810039, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.7539948622975421, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.7000000000000015, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.22905319458164275, role: 'align' },
    ],
    rotation: 4.683048056879186,
  }],
  ["traps:aldford", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.3890488281449178, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: 1.8827406859489195, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0.4936918578040017, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: 1.2999999999999998, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: 0.8072842202468387, role: 'align' },
    ],
    rotation: 2.60097607805084,
  }],
  ["traps:t-1000", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 2.2621728491050277, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9375328912515974, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.7125279714649677, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: -1.0464538784492983, role: 'align' },
    ],
    rotation: 1.758981849914266,
  }],
  ["traps:9-volt", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.402675741817712, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.7707691751159236, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: -0.27228061433257533, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.2144006635862103, role: 'align' },
    ],
    rotation: 2.4866812779187857,
  }],
  ["traps:paprika", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -2.3604552551903093, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.053134213095999, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.800000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4459244557250237, role: 'align' },
    ],
    rotation: 4.245924455725026,
  }],
  ["traps:zephyr-42", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.8975121957536736, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.6276189699785251, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.3000000000000016, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3188944386446848, role: 'align' },
    ],
    rotation: 3.6188944386446864,
  }],
  ["traps:sassafras", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.390622023914836, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.1498412366936406, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: -0.24078078722119534, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.700000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.44725299344621927, role: 'align' },
    ],
    rotation: 4.388033780667417,
  }],
  ["traps:lantern", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.593890210530708, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.0432687543886163, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.700000000000002, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3715933469291066, role: 'align' },
    ],
    rotation: 4.071593346929109,
  }],
  ["traps:fourteen", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: -1.2122166918166521, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9609517739420625, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000017, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.38640062072921166, role: 'align' },
    ],
    rotation: 3.7864006207292134,
  }],
  ["traps:loden", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.9070913672446164, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.5472555326951745, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: -0.5535925897512253, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.9914432070008425, role: 'align' },
    ],
    rotation: 3.545035796752068,
  }],
  ["against-the-clock:bramble", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 0.9730925176664051, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.5695948169531744, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4459767745936247, role: 'align' },
    ],
    rotation: 3.845976774593626,
  }],
  ["against-the-clock:aldford", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: 2.403334072878813, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 1.2427512677750814, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4540465615070648, role: 'align' },
    ],
    rotation: 1.6967978292821462,
  }],
  ["against-the-clock:9-volt", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.8340035158889849, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: -0.834003515888985, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 1, rotation: 0.8867897109503045, role: 'align' },
    ],
    rotation: 1.7207932268392896,
  }],
  ["against-the-clock:paprika", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: 2.4128077638367182, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1412431878031226, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.6000000000000023, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3178382968917095, role: 'align' },
    ],
    rotation: 3.917838296891712,
  }],
  ["against-the-clock:zephyr-42", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: 0.6725565581316535, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1111133395854345, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 4, rotation: 0.7456721326281592, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.3635968199707476, role: 'align' },
    ],
    rotation: 4.109268952598907,
  }],
  ["against-the-clock:sassafras", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 0.494401717107428, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.6841339180941355, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0.6234397168145542, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0, role: 'align' },
    ],
    rotation: 4.123439716814556,
  }],
  ["against-the-clock:lantern", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.593890210530708, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.635228801889238, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000013, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4253204723477326, role: 'align' },
    ],
    rotation: 3.925320472347734,
  }],
  ["against-the-clock:fourteen", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.946891946607074, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.044325928714297, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.5898636958842256, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.42057915231461585, role: 'align' },
    ],
    rotation: 4.510442848198844,
  }],
  ["against-the-clock:loden", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: -2.1107818032202976, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.7678480152868428, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000017, role: 'carry' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.6647369344443712, role: 'align' },
    ],
    rotation: 4.0647369344443725,
  }],
  ["against-the-clock:oubliette", {
    steps: [
      { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.579596301303443, role: 'align' },
      { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.1055293544458809, role: 'align' },
      { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: -0.47406694685756223, role: 'align' },
      { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -1.8702348062269551, role: 'align' },
    ],
    rotation: 2.344301753084517,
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
