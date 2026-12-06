import Phaser from 'phaser'
import { APP_TITLE } from './title'

const STAGE_WIDTH = 360
const STAGE_HEIGHT = 440

/** Palette carried over from the placeholder shell. */
const COLOR_WALL = 0x3a4d55
const COLOR_ACCENT = 0x2dd4bf
const COLOR_TEXT = '#dfe7ea'

function dashedCircle(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  radius: number,
  segments: number,
  color: number,
): void {
  const step = (Math.PI * 2) / segments
  for (let i = 0; i < segments; i++) {
    g.lineStyle(5, color, 1)
    g.beginPath()
    g.arc(cx, cy, radius, i * step, i * step + step * 0.85)
    g.strokePath()
  }
}

/**
 * Placeholder scene: the ring motif and the game title, drawn by Phaser.
 * The real game scenes arrive with their own tickets; this one only proves
 * Phaser mounts and renders.
 */
export class PlaceholderScene extends Phaser.Scene {
  constructor() {
    super('placeholder')
  }

  create(): void {
    const cx = STAGE_WIDTH / 2
    const cy = 185
    const rings = [
      { radius: 140, color: COLOR_WALL },
      { radius: 112, color: COLOR_ACCENT },
      { radius: 84, color: COLOR_WALL },
      { radius: 56, color: COLOR_ACCENT },
      { radius: 30, color: COLOR_WALL },
    ]
    const g = this.add.graphics()
    for (const ring of rings) {
      dashedCircle(g, cx, cy, ring.radius, 5, ring.color)
    }
    this.add.circle(cx, cy, 12, COLOR_ACCENT)
    this.add
      .text(cx, STAGE_HEIGHT - 48, APP_TITLE, {
        fontFamily: 'sans-serif',
        fontSize: '26px',
        color: COLOR_TEXT,
      })
      .setOrigin(0.5, 0.5)
  }
}

export function createGame(parent: HTMLElement): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.AUTO,
    width: STAGE_WIDTH,
    height: STAGE_HEIGHT,
    parent,
    backgroundColor: '#0b1317',
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [PlaceholderScene],
  })
}
