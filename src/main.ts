import { registerSW } from 'virtual:pwa-register'
import './style.css'
import { mountRotatePrompt } from './presentation/rotate-screen'
import { createGame } from './game'

// AutoUpdate: the generated worker precaches the build and replaces itself
// (and the legacy hand-written caches) without prompting.
registerSW({ immediate: true })

const mount = document.querySelector<HTMLElement>('#game')
if (!mount) {
  throw new Error('#game mount point missing from index.html')
}
const gallery = document.querySelector<HTMLElement>('#gallery')
if (!gallery) {
  throw new Error('#gallery mount point missing from index.html')
}
const rotate = document.querySelector<HTMLElement>('#rotate')
if (!rotate) {
  throw new Error('#rotate mount point missing from index.html')
}
const coach = document.querySelector<HTMLElement>('#coach')
if (!coach) {
  throw new Error('#coach mount point missing from index.html')
}
// Phones held landscape see the rotate prompt instead of the game (#15);
// it is app-shell chrome, independent of the game and gallery beneath it.
mountRotatePrompt(rotate)
createGame(mount, gallery, coach)
