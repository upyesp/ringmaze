import { createHandmadeMaze } from '../src/content/maze'
import { GameSession } from '../src/session/game-session'

const session = new GameSession(createHandmadeMaze())
for (let i = 0; i < 10; i++) session.tick(1000 / 60)
console.log('PROBE ball state:', session.snapshot.ball.state, 'phase:', session.snapshot.phase)
