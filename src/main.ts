import './style.css'
import { createGame } from './game'

const mount = document.querySelector<HTMLElement>('#game')
if (!mount) {
  throw new Error('#game mount point missing from index.html')
}
createGame(mount)
