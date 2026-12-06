import { registerSW } from 'virtual:pwa-register'
import './style.css'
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
createGame(mount, gallery)
