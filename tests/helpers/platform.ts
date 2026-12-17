/**
 * Tolerances for pins on computed physics (issue #33).
 *
 * Two platforms do not replay the same solve bit-identically: the
 * physics runs on Matter.js through `Math.sin/cos/atan2/hypot`, and
 * those are not portably rounded. V8 answers them with its own fdlibm
 * port on arm64 macOS but with the system's libm on x86 Linux (a
 * fingerprint of the same 256 inputs matches on sqrt, tan, asin, acos
 * and exp and differs on sin, cos, atan, log, pow and hypot), and a
 * 1–2 ULP difference can change which wall piece a rolling Ball meets.
 *
 * Measured on the ubuntu runner against macOS baselines, all sixty
 * Mazes re-solved (probe run 49040475998):
 *
 * - route structure: identical for 60/60 (step count, Ring, Wall, Gate,
 *   role) — every structural pin stays exact;
 * - rotations and Rotation pars: at most 1.45×10⁻³ rad, and only one
 *   Maze (warm-up:sassafras) is affected — 59 of 60 agree to ≤2.6×10⁻⁹,
 *   most exactly;
 * - Solve Time pars: at most 38.3 ms — two whole ticks — because the
 *   time par is tick-quantised rather than integrated (the shipped
 *   file content, re-solved the same way, reached 4.6 ticks — 76.7 ms
 *   — on run 49044696787).
 *
 * Earlier content drifted by only ≈3×10⁻⁸, so the window here is set by
 * the worst Maze, not by a typical one, and by how fast it can grow: a
 * pin that has to hold on every CPU is a pin on the *quantised* result.
 * Two decimals is also the game's own display precision — the pars a
 * player is shown — so anything this window would let through is a
 * change no player could see.
 *
 * What the pins must still catch, and do: a content edit that moves a
 * solution changes the discrete route or a par by ≥0.01; a generator or
 * solver change bumps a version that is pinned exactly; and a real gate
 * move is tenths of a radian, not thousandths.
 */
export const PAR_PIN_DIGITS = 2

/** Ticks of Solve Time par drift allowed between platforms (4.6 measured).
 *  The smallest real signal is one tick, so the pin cannot resolve less
 *  than the noise it is built over; eight ticks is 1.7× the worst seen
 *  and ≈1.7 % of a five-second par, where a content edit moves seconds. */
export const TIME_PIN_TICKS = 8
