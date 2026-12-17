import type { MazeModel } from './maze'
import { MAZE_FILE_VERSION, parseMazeFile, type DayMazeFile, type MazeFile } from './maze-file'
import { timerFor } from './pars'
import type { Route } from './solver'
import { TIERS, type Tier } from './tiers'
import type { CuratedMaze } from './verify'
import { dayKey } from './day-identity'

/**
 * The played content (ADR 0020): sixty Maze files, one per Maze, are the
 * definitive definition of the game's Mazes.
 *
 * This module is the pure assembly: it takes the Maze files' raw texts
 * and builds the models, so the browser and the end-to-end tests build
 * the played set through the same code. The browser passes the texts
 * from its bundle (`maze-texts.ts`, import.meta.glob with ?raw —
 * offline-safe, no runtime fetching); the end-to-end tests pass the same
 * files read from disk.
 *
 * The pars and Routes below are checked-in content data, produced by
 * `pnpm mazes:transcribe --json` against those very files (a content
 * test pins every pars figure and every route step against a fresh
 * solve, so the data cannot silently drift from the files).
 *
 * The generator no longer runs at game time: it is an authoring tool
 * that emits Maze files (ADR 0020). A Maze's file says which Maze it is
 * (its tier and number lines); its header comments carry its provenance
 * — the seed it was transcribed from, any ±1° nudges.
 */

/** One played Maze: its checked-in curated entry, its file-built model and its solver route. */
export interface PlayedMaze {
  readonly curated: CuratedMaze
  readonly maze: MazeModel
  /** The checked-in Route (ADR 0002: the solver's route supplies the Maze's Pars and its Hints). */
  readonly route: Route
}

/** The Mazes per Tier (GLOSSARY: Tier — Maze numbering is positional within its Tier). */
const MAZES_PER_TIER = 10

/**
 * The checked-in pars for a Maze, as produced by the transcription run
 * that re-solved the files (`pnpm mazes:transcribe --json`).
 */
const CURATED_PARS: ReadonlyMap<string, { rotationPar: number; solveTimeParMs: number }> = new Map([
  ["warm-up:1", { rotationPar: 4.147843034214237, solveTimeParMs: 4964.166666666667 }],
  ["warm-up:2", { rotationPar: 5.383458592029511, solveTimeParMs: 4676.666666666667 }],
  ["warm-up:3", { rotationPar: 5.00661443529842, solveTimeParMs: 5270.833333333334 }],
  ["warm-up:4", { rotationPar: 4.5564918617955446, solveTimeParMs: 6190.833333333334 }],
  ["warm-up:5", { rotationPar: 3.9568058744205064, solveTimeParMs: 4140 }],
  ["warm-up:6", { rotationPar: 4.27593290665519, solveTimeParMs: 3814.1666666666665 }],
  ["warm-up:7", { rotationPar: 5.216030169519457, solveTimeParMs: 5405 }],
  ["warm-up:8", { rotationPar: 6.189371954740284, solveTimeParMs: 6669.999999999999 }],
  ["warm-up:9", { rotationPar: 5.9765855761052675, solveTimeParMs: 4906.666666666667 }],
  ["warm-up:10", { rotationPar: 4.503372467554215, solveTimeParMs: 5194.166666666667 }],
  ["traps:1", { rotationPar: 5.270378233558016, solveTimeParMs: 6439.999999999999 }],
  ["traps:2", { rotationPar: 1.556165859753861, solveTimeParMs: 2395.8333333333335 }],
  ["traps:3", { rotationPar: 5.040119223808919, solveTimeParMs: 5941.666666666667 }],
  ["traps:4", { rotationPar: 4.377691624239015, solveTimeParMs: 3795.0000000000005 }],
  ["traps:5", { rotationPar: 5.2668301296841795, solveTimeParMs: 6459.166666666667 }],
  ["traps:6", { rotationPar: 2.859943159573945, solveTimeParMs: 2664.166666666667 }],
  ["traps:7", { rotationPar: 4.665212611657817, solveTimeParMs: 5385.833333333334 }],
  ["traps:8", { rotationPar: 4.578755629710308, solveTimeParMs: 3354.166666666667 }],
  ["traps:9", { rotationPar: 4.68730855373838, solveTimeParMs: 2970.8333333333335 }],
  ["traps:10", { rotationPar: 4.657109178295699, solveTimeParMs: 5596.666666666667 }],
  ["against-the-clock:1", { rotationPar: 4.519957887907068, solveTimeParMs: 4274.166666666667 }],
  ["against-the-clock:2", { rotationPar: 4.255000000000001, solveTimeParMs: 5194.166666666667 }],
  ["against-the-clock:3", { rotationPar: 5.266509340431397, solveTimeParMs: 5635 }],
  ["against-the-clock:4", { rotationPar: 4.795528179090546, solveTimeParMs: 4638.333333333333 }],
  ["against-the-clock:5", { rotationPar: 4.740677218284259, solveTimeParMs: 5405 }],
  ["against-the-clock:6", { rotationPar: 4.965376651047905, solveTimeParMs: 5807.5 }],
  ["against-the-clock:7", { rotationPar: 4.6587797306896706, solveTimeParMs: 4849.166666666667 }],
  ["against-the-clock:8", { rotationPar: 5.916678630136105, solveTimeParMs: 5884.166666666667 }],
  ["against-the-clock:9", { rotationPar: 3.9928653776801712, solveTimeParMs: 4140 }],
  ["against-the-clock:10", { rotationPar: 4.83466150875734, solveTimeParMs: 4427.5 }],
  ["dense:1", { rotationPar: 4.1675397211970004, solveTimeParMs: 4101.666666666667 }],
  ["dense:2", { rotationPar: 3.1261887800649273, solveTimeParMs: 2683.3333333333335 }],
  ["dense:3", { rotationPar: 4.37303146062609, solveTimeParMs: 4830 }],
  ["dense:4", { rotationPar: 3.8793906858891996, solveTimeParMs: 3507.4999999999995 }],
  ["dense:5", { rotationPar: 1.9057176600902896, solveTimeParMs: 2146.6666666666665 }],
  ["dense:6", { rotationPar: 2.0799268961000763, solveTimeParMs: 1993.3333333333333 }],
  ["dense:7", { rotationPar: 4.436142637367465, solveTimeParMs: 4235.833333333333 }],
  ["dense:8", { rotationPar: 5.613667482270839, solveTimeParMs: 5979.999999999999 }],
  ["dense:9", { rotationPar: 4.452081377689049, solveTimeParMs: 5462.5 }],
  ["dense:10", { rotationPar: 4.816739289494281, solveTimeParMs: 4887.5 }],
  ["ramps:1", { rotationPar: 3.912870721371655, solveTimeParMs: 2530 }],
  ["ramps:2", { rotationPar: 2.5667414261369554, solveTimeParMs: 2127.5 }],
  ["ramps:3", { rotationPar: 3.2718246912464632, solveTimeParMs: 2338.3333333333335 }],
  ["ramps:4", { rotationPar: 2.5348892202868463, solveTimeParMs: 3315.833333333333 }],
  ["ramps:5", { rotationPar: 2.231732562324234, solveTimeParMs: 2146.6666666666665 }],
  ["ramps:6", { rotationPar: 2.1271558964566695, solveTimeParMs: 1955 }],
  ["ramps:7", { rotationPar: 4.978757633090507, solveTimeParMs: 4274.166666666667 }],
  ["ramps:8", { rotationPar: 1.883521076478103, solveTimeParMs: 2645 }],
  ["ramps:9", { rotationPar: 5.020745023927718, solveTimeParMs: 4082.5 }],
  ["ramps:10", { rotationPar: 7.002232988153848, solveTimeParMs: 5213.333333333334 }],
  ["black-hole:1", { rotationPar: 3.5995053740599112, solveTimeParMs: 2434.166666666667 }],
  ["black-hole:2", { rotationPar: 4.025, solveTimeParMs: 2587.5 }],
  ["black-hole:3", { rotationPar: 2.9593163103256535, solveTimeParMs: 2261.6666666666665 }],
  ["black-hole:4", { rotationPar: 3.098820291183479, solveTimeParMs: 2280.8333333333335 }],
  ["black-hole:5", { rotationPar: 3.200194447360546, solveTimeParMs: 2798.3333333333335 }],
  ["black-hole:6", { rotationPar: 2.8024169118412243, solveTimeParMs: 1974.1666666666665 }],
  ["black-hole:7", { rotationPar: 3.0004219479618612, solveTimeParMs: 2760 }],
  ["black-hole:8", { rotationPar: 3.8159588831215236, solveTimeParMs: 3009.166666666667 }],
  ["black-hole:9", { rotationPar: 3.464625445120773, solveTimeParMs: 2779.166666666667 }],
  ["black-hole:10", { rotationPar: 2.7803671335212714, solveTimeParMs: 2070 }],
])

/**
 * The checked-in Routes for the played Mazes, from the same run as
 * {@link CURATED_PARS} (the solver is deterministic, so a fresh solve of
 * a file's Maze reproduces every step bit for bit). The Route is content
 * (GLOSSARY: it "supplies a Maze's Pars and its Hints"); the Hints
 * ticket consumes it, never re-solves.
 */
const CURATED_ROUTES: ReadonlyMap<string, Route> = new Map([
  ["warm-up:1", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.6231562043547265, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.3205160819145563, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.3000000000000016, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3068200297515089, role: 'align' },
    ],
    rotation: 3.6068200297515105,
  }],
  ["warm-up:2", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.117010721276371, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.5771531433504737, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: -0.709650843716541, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4716174971786842, role: 'align' },
    ],
    rotation: 4.681268340895227,
  }],
  ["warm-up:3", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.3962634015954634, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9190903539558606, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.6691592653589797, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.2844185044657328, role: 'align' },
    ],
    rotation: 4.353577769824714,
  }],
  ["warm-up:4", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.204277183876087, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.541823891356144, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.36216683634394986, role: 'align' },
    ],
    rotation: 3.9621668363439517,
  }],
  ["warm-up:5", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.3962634015954634, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -3.0483920413889427, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.200000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.24070076036565613, role: 'align' },
    ],
    rotation: 3.440700760365658,
  }],
  ["warm-up:6", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -2.356194490192345, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.0535543677521746, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.31820252752625144, role: 'align' },
    ],
    rotation: 3.7182025275262527,
  }],
  ["warm-up:7", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1110765716752369, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 1.035678408277788, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0, role: 'align' },
    ],
    rotation: 4.535678408277789,
  }],
  ["warm-up:8", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.9896753472735362, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.140820830351891, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 1.3498376736367665, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.700000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.33222489570260905, role: 'align' },
    ],
    rotation: 5.382062569339378,
  }],
  ["warm-up:9", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.9781562043547263, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -1.372875959474386, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.22415497626932335, role: 'align' },
    ],
    rotation: 5.197030935743712,
  }],
  ["warm-up:10", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.5882496193148399, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.7461010752322315, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.41597605874279386, role: 'align' },
    ],
    rotation: 3.9159760587427956,
  }],
  ["traps:1", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.658062789394613, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.414488517353309, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.44785145591739184, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.800000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3350861384808812, role: 'align' },
    ],
    rotation: 4.582937594398275,
  }],
  ["traps:2", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 2.2689280275926285, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9365436464758039, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.7271041362364845, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 1, rotation: -0.6260835678973077, role: 'align' },
    ],
    rotation: 1.3531877041337923,
  }],
  ["traps:3", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: -1.710422666954443, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.0535543677521746, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: -0.3431317007977315, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.700000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3395806677317612, role: 'align' },
    ],
    rotation: 4.382712368529495,
  }],
  ["traps:4", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.9024088846738199, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.6223843811168245, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4066883689034899, role: 'align' },
    ],
    rotation: 3.806688368903491,
  }],
  ["traps:5", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.3962634015954634, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.1578514559173914, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: -0.238411945678072, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.8000000000000025, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.5414403410038213, role: 'align' },
    ],
    rotation: 4.579852286681896,
  }],
  ["traps:6", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.7568483949131388, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: -1.7568483949131388, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 1, rotation: 0.7300587003685526, role: 'align' },
    ],
    rotation: 2.4869070952816914,
  }],
  ["traps:7", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.5882496193148399, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.0361010752322315, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.700000000000001, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.35670661883288357, role: 'align' },
    ],
    rotation: 4.056706618832885,
  }],
  ["traps:8", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.9539969389957472, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.9539969389957471, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.027529695534956, role: 'align' },
    ],
    rotation: 3.981526634530703,
  }],
  ["traps:9", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 1.9024088846738199, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.5422465583105867, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 1.1578514559173907, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.918069025594244, role: 'align' },
    ],
    rotation: 4.075920481511635,
  }],
  ["traps:10", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 2.303834612632515, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -3.135658503988659, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.6000000000000023, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.44966015503973633, role: 'align' },
    ],
    rotation: 4.049660155039739,
  }],
  ["against-the-clock:1", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.658062789394613, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.2276646259971646, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: -0.4303981633974483, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.5000000000000018, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0, role: 'align' },
    ],
    rotation: 3.93039816339745,
  }],
  ["against-the-clock:2", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: 2.4085543677521746, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1459831567151233, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.700000000000001, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0, role: 'align' },
    ],
    rotation: 3.700000000000001,
  }],
  ["against-the-clock:3", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: 0.6806784082777879, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.1110765716752369, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 4, rotation: 0.7389724354387529, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.6000000000000014, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.24060090406680867, role: 'align' },
    ],
    rotation: 4.579573339505563,
  }],
  ["against-the-clock:4", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.9547687622336491, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.6814502315156905, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: -0.5700245035569944, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0, role: 'align' },
    ],
    rotation: 4.170024503556997,
  }],
  ["against-the-clock:5", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.5882496193148399, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.6295130209103035, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.5223280158993546, role: 'align' },
    ],
    rotation: 4.122328015899356,
  }],
  ["against-the-clock:6", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.9547687622336491, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.0479693744344996, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.599346095279206, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3183727317189715, role: 'align' },
    ],
    rotation: 4.3177188269981785,
  }],
  ["against-the-clock:7", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: -2.111848394913139, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.7620107212763709, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000017, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.651112809295364, role: 'align' },
    ],
    rotation: 4.051112809295366,
  }],
  ["against-the-clock:8", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 1.2740903539558608, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.367713633111154, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: 0.9999999999999998, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.700000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.4449379392487858, role: 'align' },
    ],
    rotation: 5.144937939248788,
  }],
  ["against-the-clock:9", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: -1.6231562043547265, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.5997687622336492, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 4, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.300000000000001, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.17205685015666994, role: 'align' },
    ],
    rotation: 3.472056850156671,
  }],
  ["against-the-clock:10", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.6929693744344996, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.9956094968746694, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.6040534858759463, role: 'align' },
    ],
    rotation: 4.204053485875948,
  }],
  ["dense:1", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.3788101090755203, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.9729938779914944, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.3000000000000016, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3239475836495642, role: 'align' },
    ],
    rotation: 3.623947583649566,
  }],
  ["dense:2", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: -2.0361010752322315, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 1.454557428756428, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -1.2638675973869873, role: 'align' },
    ],
    rotation: 2.7184250261434153,
  }],
  ["dense:3", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 2.2340214425527414, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.821076571675237, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.40263605271833813, role: 'align' },
    ],
    rotation: 3.8026360527183396,
  }],
  ["dense:4", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: -1.7219418098732522, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: -1.7219418098732522, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 1, rotation: -1.651441395247791, role: 'align' },
    ],
    rotation: 3.3733832051210433,
  }],
  ["dense:5", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: -1.361356816555577, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 2, rotation: -2.420073510670984, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: -0.48275804095727826, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -1.1743877504255824, role: 'align' },
    ],
    rotation: 1.6571457913828607,
  }],
  ["dense:6", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.9896753472735362, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: -0.6747442586766544, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: -0.6049310885968819, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 1.203700994968402, role: 'align' },
    ],
    rotation: 1.808632083565284,
  }],
  ["dense:7", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.2217304763960306, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.8841837689159739, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.45751533684127255, role: 'align' },
    ],
    rotation: 3.857515336841274,
  }],
  ["dense:8", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.798460952792061, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: -0.6049310885968813, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.6765188959864556, role: 'align' },
    ],
    rotation: 4.881449984583338,
  }],
  ["dense:9", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -1.3089969389957472, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.8564058236695664, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.600000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.2713751110339535, role: 'align' },
    ],
    rotation: 3.8713751110339554,
  }],
  ["dense:10", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.0995574287564276, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.402620218151041, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: -0.587477796076938, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.2009911513093927, role: 'align' },
    ],
    rotation: 4.1884689473863315,
  }],
  ["ramps:1", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: -1.3439035240356336, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.350260340591211, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4024962794536133, role: 'align' },
    ],
    rotation: 3.4024962794536133,
  }],
  ["ramps:2", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.2042771838760873, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.245540585471551, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.2319490662060484, role: 'align' },
    ],
    rotation: 2.2319490662060484,
  }],
  ["ramps:3", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 0.9424777960769379, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.2629938779914944, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 2.845064948909968, role: 'align' },
    ],
    rotation: 2.845064948909968,
  }],
  ["ramps:4", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 1.7104226669544431, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 2, rotation: 1.297477796076938, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.4129448708775054, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -1.7913066250241003, role: 'align' },
    ],
    rotation: 2.2042514959016057,
  }],
  ["ramps:5", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 0.5061454830783552, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 1, rotation: -2.2106340004316642, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 0.49462634015954665, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 1.446010670557179, role: 'align' },
    ],
    rotation: 1.9406370107167255,
  }],
  ["ramps:6", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: 0.9599310885968815, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 2, rotation: 2.6064747350726853, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -1.8497007795275389, role: 'align' },
    ],
    rotation: 1.8497007795275389,
  }],
  ["ramps:7", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: -2.2689280275926285, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.5596998508305306, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: -0.2907718232379022, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.700000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.3385826403190588, role: 'align' },
    ],
    rotation: 4.329354463556963,
  }],
  ["ramps:8", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 2, rotation: -2.9436722862692832, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: 1.297477796076938, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0.34036661825184744, role: 'align' },
    ],
    rotation: 1.6378444143287854,
  }],
  ["ramps:9", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 1, rotation: 0.5585053606381853, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.135235837034216, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0.9658652381980154, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.4000000000000012, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 0, role: 'align' },
    ],
    rotation: 4.365865238198016,
  }],
  ["ramps:10", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.7393951023931953, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 1.0705849933176754, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -3.500000000000002, role: 'carry' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: 1.518313257250886, role: 'align' },
    ],
    rotation: 6.088898250568564,
  }],
  ["black-hole:1", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.9083430342749534, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 3, rotation: 0.9999999999999998, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.1300046730955753, role: 'align' },
    ],
    rotation: 3.1300046730955753,
  }],
  ["black-hole:2", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 1.6406094968746698, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.955540585471551, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: 1.2999999999999998, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.200000000000001, role: 'align' },
    ],
    rotation: 3.500000000000001,
  }],
  ["black-hole:3", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 2, rotation: -1.3962634015954636, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.6695819323134222, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: -0.27331853071795864, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.300000000000001, role: 'align' },
    ],
    rotation: 2.57331853071796,
  }],
  ["black-hole:4", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.1693705988362009, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -0.6747442586766544, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 0.4946263401595463, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.200000000000001, role: 'align' },
    ],
    rotation: 2.694626340159547,
  }],
  ["black-hole:5", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: -1.5707963267948966, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.419650843716541, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: -0.3431317007977319, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.4396460795157866, role: 'align' },
    ],
    rotation: 2.7827777803135185,
  }],
  ["black-hole:6", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: 0.6632251157578448, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.6346753472735356, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 4, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.4368842711662824, role: 'align' },
    ],
    rotation: 2.4368842711662824,
  }],
  ["black-hole:7", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 3, rotation: -1.8151424220741026, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 2.431941809873252, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 1, rotation: -0.39549157835756166, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.2135709850875354, role: 'align' },
    ],
    rotation: 2.609062563445097,
  }],
  ["black-hole:8", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -2.8214992386296798, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 2, rotation: 1.018225115757845, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.3000000000000016, role: 'align' },
    ],
    rotation: 3.318225115757847,
  }],
  ["black-hole:9", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: -1.3728759594743862, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 4, rotation: -0.7271041362364844, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.2856136421294053, role: 'align' },
    ],
    rotation: 3.01271777836589,
  }],
  ["black-hole:10", {
    steps: [
        { ring: 'outer', wall: 'entry', gateIndex: 4, rotation: -1.0821041362364843, role: 'align' },
        { ring: 'inner', wall: 'transfer', gateIndex: 0, rotation: 1.2276646259971646, role: 'align' },
        { ring: 'outer', wall: 'moat', gateIndex: 0, rotation: 0, role: 'align' },
        { ring: 'inner', wall: 'home', gateIndex: 0, rotation: -2.4177105508880623, role: 'align' },
    ],
    rotation: 2.4177105508880623,
  }],
])

/** The played set, built from Maze files' raw texts. */
export interface PlayedSet {
  /** The curated entries, in progression order. */
  readonly PLAYED_MAZES: readonly CuratedMaze[]
  /** The Route checked in for a Maze; every played Maze has one. */
  readonly routeFor: (curated: CuratedMaze) => Route
  /** The file for a Maze; every played Maze ships as one. */
  readonly mazeFileFor: (curated: CuratedMaze) => MazeFile
  /**
   * The played Mazes, each built from its Maze file (ADR 0020: the file
   * is the definition; parsing it is the only way a Maze exists).
   * Deterministic: the same list every call.
   */
  readonly playedMazes: () => PlayedMaze[]
  /** The first played Maze: where a fresh install begins. */
  readonly firstPlayedMaze: () => PlayedMaze
}

/**
 * Build the played set from the Maze files' raw texts. Keyed by path;
 * every file states its own Tier and number. Throws unless all sixty
 * ship (ten per Tier).
 */
export function buildPlayedSet(mazeTexts: Readonly<Record<string, string>>): PlayedSet {
  /** Every Maze file's text, parsed once, keyed `tier:number`. */
  const MAZE_FILES: ReadonlyMap<string, MazeFile> = new Map(
    Object.entries(mazeTexts).map(([, text]) => {
      const file = parseMazeFile(text)
      // The played set's contract stays curated-only (ADR 0022): a
      // custom-marked file never joins it, so no solve ever runs at
      // launch. Refused before the count check, so the specific error
      // is the one that surfaces. A Day Maze is refused too (ADR 0025):
      // it is not progression content — it answers to the Day registry,
      // never to a Tier.
      if (file.meta.customId !== undefined) {
        throw new Error(
          `${file.meta.tier}:${file.meta.number} is custom-marked ("custom ${file.meta.customId}") — the played set is the curated sixty and never contains custom Mazes`,
        )
      }
      if (file.meta.collection !== undefined) {
        throw new Error(
          `${dayKey((file as DayMazeFile).meta.number)} is a Day Maze — the played set is the curated sixty; a Day Maze is not progression content and never joins a Tier (ADR 0025)`,
        )
      }
      return [`${file.meta.tier}:${file.meta.number}`, file]
    }),
  )

  if (MAZE_FILES.size !== TIERS.length * MAZES_PER_TIER) {
    throw new Error(
      `expected ${TIERS.length * MAZES_PER_TIER} Maze files, found ${MAZE_FILES.size} — every played Maze ships as a file`,
    )
  }

  /**
   * The played Mazes in progression order: Warm-Up 1–10, Traps 1–10,
   * Against the Clock 1–10 (GLOSSARY: Tier — Maze numbering is
   * positional within its Tier). Each Timer is derived from its entry's
   * pars by the pipeline's own rule (`timerFor`), never restated.
   */
  const PLAYED_MAZES: readonly CuratedMaze[] = TIERS.flatMap((tier: Tier) =>
    Array.from({ length: MAZES_PER_TIER }, (_, index) => {
      const number = index + 1
      const pars = CURATED_PARS.get(`${tier}:${number}`)
      if (pars === undefined) {
        throw new Error(`no checked-in pars for ${tier}:${number}`)
      }
      return {
        tier,
        number,
        contentVersion: MAZE_FILE_VERSION,
        pars,
        timerMs: timerFor(tier, pars),
      }
    }),
  )

  /** The Route checked in for a Maze; every played Maze has one. */
  const routeFor = (curated: CuratedMaze): Route => {
    const route = CURATED_ROUTES.get(`${curated.tier}:${curated.number}`)
    if (route === undefined) {
      throw new Error(`no checked-in route for ${curated.tier}:${curated.number}`)
    }
    return route
  }

  /** The file for a Maze; every played Maze ships as one. */
  const mazeFileFor = (curated: CuratedMaze): MazeFile => {
    const file = MAZE_FILES.get(`${curated.tier}:${curated.number}`)
    if (file === undefined) {
      throw new Error(`no Maze file for ${curated.tier}:${curated.number}`)
    }
    return file
  }

  const playedMazes = (): PlayedMaze[] =>
    PLAYED_MAZES.map((curated) => ({
      curated,
      maze: mazeFileFor(curated).maze,
      route: routeFor(curated),
    }))

  const firstPlayedMaze = (): PlayedMaze => {
    const first = playedMazes()[0]
    if (first === undefined) {
      throw new Error('the played set is empty')
    }
    return first
  }

  return { PLAYED_MAZES, routeFor, mazeFileFor, playedMazes, firstPlayedMaze }
}
