import { registerSW } from 'virtual:pwa-register'
import './style.css'
import { mountRotatePrompt } from './presentation/rotate-screen'
import { mountDemo } from './presentation/demo-screen'
import { DEMO_REEL } from './content/demo-reel'
import { playedMazes } from './content/played-mazes'
import { createGame } from './game'

// AutoUpdate: the generated worker precaches the build and replaces itself
// (and the legacy hand-written caches) without prompting.
registerSW({ immediate: true })

// A standalone PWA's window usually resumes instead of reloading, and
// the browser only re-checks the worker on a navigation — so an app
// left open can serve an old precache for days (the owner's phone
// reported the Share fix long after it shipped). Check on every
// resume. Never mid-attempt: autoUpdate reloads the page when a new
// worker takes control, and a reload must not eat a running Ball. The
// read is the app's own debug hook — same bundle, read-only.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || window.__ringmazeDebug?.getPhase() === 'running') {
    return
  }
  void navigator.serviceWorker.getRegistration().then((registration) => registration?.update())
})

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
const editor = document.querySelector<HTMLElement>('#editor')
if (!editor) {
  throw new Error('#editor mount point missing from index.html')
}
// The landing demo (GLOSSARY: Demo): Warm-Up 4 playing itself under the
// tagline, at human par speed, in the theme's colours. It rides the
// gallery (its scroll, its hidden state) and takes no input; the maze
// comes from the played set by the reel's own identity, so the film and
// the Maze it plays can never drift apart.
const demo = document.querySelector<HTMLElement>('#demo')
if (!demo) {
  throw new Error('#demo mount point missing from index.html')
}
const demoPlayed = playedMazes().find(
  (played) => played.curated.tier === DEMO_REEL.tier && played.curated.number === DEMO_REEL.number,
)
if (demoPlayed === undefined) {
  throw new Error(`no played Maze for the demo reel (${DEMO_REEL.tier} #${DEMO_REEL.number})`)
}
// Phones held landscape see the rotate prompt instead of the game (#15);
// it is app-shell chrome, independent of the game and gallery beneath it.
mountRotatePrompt(rotate)
mountDemo(demo, demoPlayed.maze, DEMO_REEL)
createGame(mount, gallery, coach, editor)
