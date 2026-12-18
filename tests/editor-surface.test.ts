import { describe, expect, it } from 'vitest'
import { mazeFileFor, playedMazes, type PlayedMaze } from '../src/content/played-mazes'
import { degreeToRadians, loadMazeFile, radiansToDegrees, serializeMazeFile } from '../src/content/maze-file'
import { EditorFlow } from '../src/session/editor-flow'
import { partPositions, EditorSurface, type PartPosition } from '../src/session/editor-surface'
import { mazeStorageKey, InMemoryProgressAdapter, ProgressStore } from '../src/session/progress'
import { SaveGate } from '../src/session/save-gate'
import type { TemplateOption } from '../src/session/gallery'

/**
 * The editor surface (spec #41 stories 7–15; ticket #50): the game
 * screen's drag vocabulary applied to the editor's parts. A pointer
 * down picks the nearest part within reach (the hit-area rule — the
 * part chosen at pointer-down keeps turning until up, exactly as a
 * Ring's drag locks); every move hands the pointer's polar angle to
 * the flow, which hands it to the T8 model, which snaps to whole
 * degrees and re-loads the file — so every reachable state is
 * parse-valid and round-trips the language. No DOM here: points are
 * maze-model stage units, the same coordinates the scene speaks.
 */

const mazes = playedMazes()

/** A played Maze's canonical file text (the app's own resolver rule). */
const templateText = (played: PlayedMaze): string => serializeMazeFile(mazeFileFor(played.curated))

const flowFixture = (): { flow: EditorFlow; progress: ProgressStore } => {
  const adapter = new InMemoryProgressAdapter()
  const progress = new ProgressStore(adapter)
  const gate = new SaveGate(progress)
  const resolveTemplate = (option: TemplateOption): string => {
    if (option.kind === 'custom') {
      const entry = progress.customMaze(option.id)
      if (entry === null) throw new Error(`no Custom Maze “${option.id}” is stored`)
      return entry.fileText
    }
    const played = mazes.find((maze) => mazeStorageKey(maze.curated.tier, maze.curated.number) === option.id)
    if (played === undefined) throw new Error(`no played Maze “${option.id}”`)
    return templateText(played)
  }
  return { flow: new EditorFlow({ gate, progress, mazes, resolveTemplate }), progress }
}

type MazeModel = ReturnType<typeof loadMazeFile>['maze']

/** The editor open on Warm-Up 1, with its Maze model handy. */
const warmUpEditor = (): { flow: EditorFlow; surface: EditorSurface; maze: MazeModel } => {
  const { flow } = flowFixture()
  flow.openPicker()
  flow.pick('warm-up:1')
  const surface = new EditorSurface(flow)
  if (flow.state.phase !== 'editing') throw new Error('pick did not open the editor')
  return { flow, surface, maze: flow.state.draft.file.maze }
}

/** A stage point at polar (radius, angle) around the Maze centre. */
const pointAt = (maze: MazeModel, radius: number, angle: number): { x: number; y: number } => ({
  x: maze.centre.x + radius * Math.cos(angle),
  y: maze.centre.y + radius * Math.sin(angle),
})

const rimGate = (flow: EditorFlow, degree: number): { index: number; position: PartPosition } => {
  if (flow.state.phase !== 'editing') throw new Error('not editing')
  const index = flow.state.draft.file.content.gates.findIndex((gate) => gate.wall === 'rim' && gate.degree === degree)
  const position = partPositions(flow.state.draft).find(
    (candidate) => candidate.ref.kind === 'gate' && candidate.ref.index === index,
  )
  if (position === undefined) throw new Error(`no rim gate at ${degree}`)
  return { index, position }
}

describe('hit areas: the nearest part within reach is the drag', () => {
  it('a pointer down on a rim Gate picks that gate', () => {
    const { flow, surface, maze } = warmUpEditor()
    const gate = rimGate(flow, 93)
    surface.pointerDown(pointAt(maze, gate.position.radius, gate.position.angle))
    expect(surface.dragging).toBe(true)
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.selected).toEqual({ kind: 'gate', index: gate.index })
  })

  it('a pointer down in open water picks nothing, and moves do nothing', () => {
    const { flow, surface, maze } = warmUpEditor()
    // Just outside the rim, far from every part.
    surface.pointerDown(pointAt(maze, maze.outer.outerWall.radius + 90, 2))
    expect(surface.dragging).toBe(false)
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.selected).toBeNull()
    surface.pointerMove(pointAt(maze, maze.outer.outerWall.radius + 90, 3))
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.draft.dirty).toBe(false)
  })

  it('the nearest radius wins: at the shared 96° line, the moat-inner gate beats its moat-outer host', () => {
    const { flow, surface, maze } = warmUpEditor()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    // Warm-Up 1 hosts a Transfer passage at 96°: moat-outer and
    // moat-inner share the radial line, each on its own radius.
    const content = flow.state.draft.file.content
    const innerIndex = content.gates.findIndex((gate) => gate.wall === 'moat-inner')
    const inner = partPositions(flow.state.draft).find(
      (position) => position.ref.kind === 'gate' && position.ref.index === innerIndex,
    )
    if (inner === undefined) throw new Error('no moat-inner gate')
    surface.pointerDown(pointAt(maze, inner.radius, inner.angle))
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.selected).toEqual({ kind: 'gate', index: innerIndex })
  })

  it('a new pointer down re-picks: the old drag ends where the new part begins', () => {
    const { flow, surface, maze } = warmUpEditor()
    const first = rimGate(flow, 93)
    const second = rimGate(flow, 314)
    surface.pointerDown(pointAt(maze, first.position.radius, first.position.angle))
    surface.pointerUp()
    surface.pointerDown(pointAt(maze, second.position.radius, second.position.angle))
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.selected).toEqual({ kind: 'gate', index: second.index })
  })
})

describe('drag: one-to-one with the pointer, snapped to whole degrees', () => {
  it('a dragged Gate lands on the whole degree under the pointer', () => {
    const { flow, surface, maze } = warmUpEditor()
    const gate = rimGate(flow, 93)
    surface.pointerDown(pointAt(maze, gate.position.radius, gate.position.angle))
    // Drag a good way round the clock — an angle no whole degree is
    // exactly (2.5 rad ≈ 143.24° on the clock, i.e. degree 233 in the
    // file's 12-o'clock convention), so the snap must round.
    surface.pointerMove(pointAt(maze, gate.position.radius, 2.5))
    surface.pointerUp()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const dragged = flow.state.draft.file.content.gates[gate.index]!
    expect(dragged.degree).toBe(radiansToDegrees(2.5))
    expect(Number.isInteger(dragged.degree)).toBe(true)
  })

  it('the dragged state is the file, always: parse-valid and byte-round-trippable mid-drag', () => {
    const { flow, surface, maze } = warmUpEditor()
    const gate = rimGate(flow, 314)
    surface.pointerDown(pointAt(maze, gate.position.radius, gate.position.angle))
    surface.pointerMove(pointAt(maze, gate.position.radius, 1.234))
    const text = flow.currentFileText()!
    expect(serializeMazeFile(loadMazeFile(text))).toBe(text)
    surface.pointerMove(pointAt(maze, gate.position.radius, 4.567))
    const text2 = flow.currentFileText()!
    expect(serializeMazeFile(loadMazeFile(text2))).toBe(text2)
    surface.pointerUp()
  })

  it('the drag locks: wandering across walls keeps moving the chosen part', () => {
    const { flow, surface, maze } = warmUpEditor()
    const gate = rimGate(flow, 93)
    surface.pointerDown(pointAt(maze, gate.position.radius, gate.position.angle))
    // The finger wanders inward, into the moat's radii.
    surface.pointerMove(pointAt(maze, maze.inner.outerWall.radius, 2.5))
    surface.pointerUp()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const dragged = flow.state.draft.file.content.gates[gate.index]!
    expect(dragged.degree).toBe(radiansToDegrees(2.5))
    expect(dragged.wall).toBe('rim')
  })

  it('after pointer-up the drag is over: later moves change nothing', () => {
    const { flow, surface, maze } = warmUpEditor()
    const gate = rimGate(flow, 93)
    surface.pointerDown(pointAt(maze, gate.position.radius, gate.position.angle))
    surface.pointerMove(pointAt(maze, gate.position.radius, 2.5))
    surface.pointerUp()
    const after = flow.currentFileText()
    surface.pointerMove(pointAt(maze, gate.position.radius, 4.0))
    expect(flow.currentFileText()).toBe(after)
  })

  it('a Transfer passage drags as one: the partner follows its host', () => {
    const { flow, surface, maze } = warmUpEditor()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const content = flow.state.draft.file.content
    const hostIndex = content.gates.findIndex((gate) => gate.wall === 'moat-outer' && gate.degree === 96)
    const partnerIndex = content.gates.findIndex((gate) => gate.wall === 'moat-inner' && gate.degree === 96)
    const host = partPositions(flow.state.draft).find(
      (position) => position.ref.kind === 'gate' && position.ref.index === hostIndex,
    )
    if (host === undefined) throw new Error('no host gate')
    surface.pointerDown(pointAt(maze, host.radius, host.angle))
    surface.pointerMove(pointAt(maze, host.radius, degreeToRadians(200)))
    surface.pointerUp()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const gates = flow.state.draft.file.content.gates
    expect(gates[hostIndex]!.degree).toBe(200)
    expect(gates[partnerIndex]!.degree).toBe(200)
  })

  it('a refused move (a Gate dragged onto the Entry Gate) keeps the draft and reports the reason', () => {
    const { flow, surface, maze } = warmUpEditor()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const refusals: string[] = []
    surface.onRefusal = (reason) => refusals.push(reason)
    // Warm-Up 1's rim Gates sit at 0° (the Entry Gate) and 93°:
    // dragging the 93° Gate onto 12 o'clock would put a second Gate
    // under the Spout, which the language refuses.
    const gate = rimGate(flow, 93)
    surface.pointerDown(pointAt(maze, gate.position.radius, gate.position.angle))
    surface.pointerMove(pointAt(maze, gate.position.radius, degreeToRadians(0)))
    surface.pointerUp()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    expect(flow.state.draft.file.content.gates[gate.index]!.degree).toBe(93)
    expect(refusals).toHaveLength(1)
  })

  it('the structural parts — the Entry Gate and the hub Pocket — take no grab: a pointer down on them is open water', () => {
    const { flow, surface, maze } = warmUpEditor()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const hub = maze.pockets[maze.pockets.length - 1]!
    // Dead centre on each structural part's own position — the
    // strongest possible grab — and still nothing is picked.
    surface.pointerDown(pointAt(maze, maze.outer.outerWall.radius, degreeToRadians(0)))
    expect(flow.state.selected).toBeNull()
    expect(surface.dragging).toBe(false)
    surface.pointerDown(pointAt(maze, (hub.innerRadius + hub.outerRadius) / 2, degreeToRadians(0)))
    expect(flow.state.selected).toBeNull()
    expect(surface.dragging).toBe(false)
    // And a wander afterwards moves nothing (the drag never started).
    surface.pointerMove(pointAt(maze, (hub.innerRadius + hub.outerRadius) / 2, degreeToRadians(90)))
    expect(flow.state.draft.dirty).toBe(false)
  })
})

describe('part positions: where the markers and the hit areas live', () => {
  it('every gate sits on its wall at its own whole degree', () => {
    const { flow } = warmUpEditor()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const { draft } = flow.state
    const positions = partPositions(draft)
    const walls = {
      rim: draft.file.maze.outer.outerWall.radius,
      'moat-outer': draft.file.maze.outer.innerWall.radius,
      'moat-inner': draft.file.maze.inner.outerWall.radius,
      home: draft.file.maze.inner.innerWall.radius,
    } as const
    for (const gate of draft.file.content.gates) {
      const index = draft.file.content.gates.indexOf(gate)
      const position = positions.find((position) => position.ref.kind === 'gate' && position.ref.index === index)
      expect(position, `gate ${gate.wall} ${gate.degree}`).toBeDefined()
      expect(position!.radius).toBe(walls[gate.wall])
      expect(position!.angle).toBe(degreeToRadians(gate.degree))
    }
  })

  it('each blocker matches its pocket, the hub Pocket excluded', () => {
    const { flow } = warmUpEditor()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const { draft } = flow.state
    const blockerPositions = partPositions(draft).filter((position) => position.ref.kind === 'blocker')
    const pockets = draft.file.maze.pockets.slice(0, draft.file.content.blockers.length)
    expect(blockerPositions).toHaveLength(pockets.length)
    for (const [i, pocket] of pockets.entries()) {
      expect(blockerPositions[i]!.angle).toBe(pocket.angle)
      expect(blockerPositions[i]!.radius).toBe((pocket.innerRadius + pocket.outerRadius) / 2)
    }
  })

  it('the hub Pocket is a part of its own, at its whole degree', () => {
    const { flow } = warmUpEditor()
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const { draft } = flow.state
    const hub = partPositions(draft).find((position) => position.ref.kind === 'pocket')
    expect(hub).toBeDefined()
    expect(hub!.angle).toBe(degreeToRadians(draft.file.content.pocket!.degree))
  })

  it('paddles, traps and jumps sit where their entries say, at their models’ radii', () => {
    const { flow } = flowFixture()
    flow.openPicker()
    // A Ramps Maze carries a jump; a Traps Maze carries traps.
    flow.pick('ramps:1')
    if (flow.state.phase !== 'editing') throw new Error('unreachable')
    const { draft } = flow.state
    const positions = partPositions(draft)
    const paddles = positions.filter((position) => position.ref.kind === 'paddle')
    expect(paddles).toHaveLength(2)
    const outerPaddle = draft.file.maze.outer.paddles[0]!
    expect(paddles[0]!.radius).toBe((outerPaddle.innerRadius + outerPaddle.outerRadius) / 2)
    expect(paddles[0]!.angle).toBe(degreeToRadians(draft.file.content.paddles.find((paddle) => paddle.ring === 'outer')!.degree))
    const traps = positions.filter((position) => position.ref.kind === 'trap')
    expect(traps).toHaveLength(draft.file.content.traps.length)
    const jumps = positions.filter((position) => position.ref.kind === 'jump')
    expect(jumps).toHaveLength(draft.file.content.jumps.length)
    expect(jumps[0]!.angle).toBe(degreeToRadians(draft.file.content.jumps[0]!.from))
    expect(jumps[0]!.radius).toBe(draft.file.maze.jumps![0]!.floorRadius)
  })
})
