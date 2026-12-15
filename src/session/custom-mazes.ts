import type { Pars } from '../content/pars'
import type { Route } from '../content/solver'
import { CUSTOM_ID_PATTERN, loadTierMazeFile, MazeFileError, parseMazeFileContent, serializeMazeFile, type MazeFile } from '../content/maze-file'

/**
 * Custom Maze identity and file-text rules (ADR 0022; ticket #45): the
 * pure half of the Custom Maze store. The persisted half — the versioned
 * payload behind the injected adapter — lives in `progress.ts`, which is
 * the single writer (one payload, one persist); everything here is
 * headless string-and-id arithmetic the store calls.
 *
 * The rules of identity: a Custom Maze's id is minted on-device at
 * creation and carried in its file's `custom` line; results key off it,
 * so renames and edits never orphan them, and a shared file carries its
 * identity with it. A clone never inherits its Template's id or name
 * (spec stories 19–21): the id is minted fresh, the name defaults.
 */

/** The minted id's length: well inside the grammar's 6–16 window, and
 * long enough that two devices minting independently collide only once
 * in ~36⁸ — the very accident the import flow's Replace / Keep-both
 * choice exists to resolve. */
const MINTED_ID_LENGTH = 8

/**
 * A new Custom Maze before it is saved (spec stories 2–5): minted id,
 * default name, and the Template's file content in canonical text. The
 * draft is not a Custom Maze yet — it becomes one through the store's
 * save, after its verification — so the store returns drafts without
 * persisting them.
 */
export interface CustomMazeDraft {
  readonly customId: string
  readonly name: string
  readonly fileText: string
}

/**
 * One stored Custom Maze (ADR 0022): the file is the truth (ADR 0020);
 * the Route and Pars are the save verification's product, kept so
 * playing is instant — no solve at open (spec story 26). The entry is
 * stored under the file's own `custom` id, and that id is the key its
 * Stars and Bests use.
 *
 * A *null* Route and Pars is an entry that has been stored but not yet
 * verified — an imported file kept the moment it parsed (ticket #46),
 * awaiting the first-open verification that will save its Route and
 * Pars over it. Until then it cannot be played (the T10 ticket's gate
 * reads the null), but it is a whole stored Custom: it persists, is
 * named, can be renamed, shared, replaced and deleted.
 */
export interface StoredCustomMaze {
  readonly fileText: string
  readonly route: Route | null
  readonly pars: Pars | null
}

/** One try of the id alphabet (the grammar's own charset). */
const randomId = (): string =>
  Array.from({ length: MINTED_ID_LENGTH }, () => Math.floor(Math.random() * 36).toString(36)).join('')

/**
 * Mint a Custom Maze id: grammar-valid (the same window the parser
 * enforces) and unique among `taken` — the stored customs' ids, so a
 * mint never collides with the collection it joins. Cross-device
 * collisions stay possible by design; import detects them and offers
 * Replace or Keep both.
 */
export function mintCustomId(taken: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 10_000; attempt += 1) {
    const id = randomId()
    if (CUSTOM_ID_PATTERN.test(id) && !taken.has(id)) {
      return id
    }
  }
  // Unreachable in practice (36⁸ candidates); a loud failure beats a
  // silent duplicate.
  throw new Error('could not mint a unique custom id')
}

/**
 * The next default Maze name (spec story 19): "Custom 1", "Custom 2",
 * … — the smallest number no existing name has taken, so deleting
 * "Custom 2" makes the next clone "Custom 2" again. A Maze whose author
 * merely named it something containing "Custom 4" reserves nothing.
 */
export function nextDefaultCustomName(existingNames: Iterable<string>): string {
  const taken = new Set(existingNames)
  for (let number = 1; ; number += 1) {
    const name = `Custom ${number}`
    if (!taken.has(name)) {
      return name
    }
  }
}

/**
 * Clone a Template's file text into a new Custom Maze's file text (spec
 * stories 2–5, 19–20): the Template's parts, Tier rules, number and
 * header provenance carry over exactly; its identity and name never do
 * — a Custom Template's `custom` line and `name` line are replaced, a
 * played Template's file simply gains them. The result is the canonical
 * serialization of the parsed Template, so the draft shares nothing
 * mutable with its Template: strings are values, and the Template's
 * text is untouched by any later edit of the draft. A Template that is
 * not a valid Maze file throws {@link MazeFileError}, and so does an
 * empty or overlong name — one parser validates both kinds.
 */
export function cloneCustomText(templateText: string, customId: string, name: string): string {
  const file = loadTierMazeFile(templateText)
  return serializedAndValid({ ...file, meta: { ...file.meta, customId, name } })
}

/**
 * Rename a Custom Maze by rewriting its file text (spec story 21): the
 * `name` line changes, the `custom` line — the identity its results are
 * keyed by — and every other byte of placement round-trip through the
 * canonical writer. The new name is validated the only way the language
 * knows: the rewritten file must parse.
 */
export function renamedCustomText(fileText: string, name: string): string {
  const file = loadTierMazeFile(fileText)
  return serializedAndValid({ ...file, meta: { ...file.meta, name } })
}

/**
 * Serialize a file, then parse it back — twice-checked identity: the
 * written text must be a file the game can load, AND it must re-read
 * with exactly the identity that was written. A name the writer would
 * truncate (everything from a `#` is a comment, so "Sneaky #x" re-reads
 * as "Sneaky"), or any other identity drift, fails loudly here instead
 * of storing a file that lies about its own name.
 */
function serializedAndValid(file: MazeFile): string {
  const text = serializeMazeFile(file)
  const reread = loadTierMazeFile(text)
  if (reread.meta.customId !== file.meta.customId || reread.meta.name !== file.meta.name) {
    throw new MazeFileError(
      0,
      `a Maze name cannot contain "#" — everything from a hash is a comment, so "${file.meta.name}" could never survive a save-and-open round trip`,
    )
  }
  return text
}

/**
 * A candidate import text's `custom` id, or null when the text carries
 * no `custom` line — a played Maze's file is not player-authored and
 * cannot be imported as one. Grammar mistakes throw MazeFileError (the
 * "garbage or hostile paste" refusal, spec story 42); structural
 * mistakes (a missing Pocket) are not detection's question — the import
 * flow's own validation answers those.
 */
export function customIdOfText(text: string): string | null {
  return parseMazeFileContent(text).customId ?? null
}
