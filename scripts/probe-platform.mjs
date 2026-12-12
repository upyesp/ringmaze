// Fingerprint the platform's floating-point answers (issue #33).
//
// A solve is replayed through Matter.js, so a pinned float only
// travels between platforms if Math.* rounds the same way there. This
// prints a digest of 256 representative answers per operation; the
// first line whose digests differ names the operation that makes a
// replay drift. Run it with `node scripts/probe-platform.mjs` on any
// two platforms (on a branch, a throwaway workflow with a push trigger
// is the quickest way to reach the ubuntu runner) and compare.

const report = (label, value) => console.log(`${label} ${value}`)

report('node', process.version)
report('platform', `${process.platform}/${process.arch}`)

/** A stable digest of a list of doubles, bit for bit. */
const digest = (values) => {
  const buffer = new ArrayBuffer(8)
  const view = new DataView(buffer)
  let hash = 0x811c9dc5
  for (const value of values) {
    view.setFloat64(0, value)
    for (let i = 0; i < 8; i++) {
      hash ^= view.getUint8(i)
      hash = Math.imul(hash, 0x01000193) >>> 0
    }
  }
  return hash.toString(16).padStart(8, '0')
}

// Inputs deliberately near the shapes the physics uses: ramp and edge
// lengths (hypot), polar angles (atan2), friction impulses (sqrt),
// rotation steps (sin/cos), pocket angles (wrapToPi with PI).
const pairs = []
const angles = []
for (let i = 0; i < 256; i++) {
  const x = Math.sin(i * 0.7) * (i % 7 === 0 ? 1e-9 : 400) + i * 0.125
  const y = Math.cos(i * 1.3) * (i % 11 === 0 ? 1e9 : 300) - i * 0.0625
  pairs.push([x, y])
  angles.push((i - 128) * 0.017453292519943295)
}

const unary = {
  sqrt: (v) => Math.sqrt(Math.abs(v) * 1e-3),
  cbrt: (v) => Math.cbrt(v),
  sin: (v) => Math.sin(v),
  cos: (v) => Math.cos(v),
  tan: (v) => Math.tan(v),
  asin: (v) => Math.asin(Math.max(-1, Math.min(1, v))),
  acos: (v) => Math.acos(Math.max(-1, Math.min(1, v))),
  atan: (v) => Math.atan(v),
  exp: (v) => Math.exp(v),
  log: (v) => Math.log(Math.abs(v) + 1),
  pow: (v) => Math.pow(Math.abs(v) + 1, 1.37),
  hypot: null,
}

for (const [name, fn] of Object.entries(unary)) {
  const values =
    fn === null
      ? pairs.map(([x, y]) => Math.hypot(x, y))
      : angles.map((angle) => fn(angle))
  report(`Math.${name}`, digest(values))
}

report('atan2', digest(pairs.map(([x, y]) => Math.atan2(y, x))))
report('plus', digest(pairs.map(([x, y]) => x + y)))
report('mulAdd', digest(pairs.map(([x, y]) => x * y + x)))
report('rem', digest(angles.map((angle) => angle % Math.PI)))
report('cosPI', digest([Math.cos(Math.PI), Math.sin(Math.PI), Math.atan2(0, -1)]))
