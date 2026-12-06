import type { ThemeChoice } from '../session/preferences'
import type { ThemeController } from './theme'

/**
 * The settings sheet (spec: "a settings sheet from the gallery (theme,
 * sound, reset progress)"): a real dialog opened by the gallery header's
 * button. It owns no rules — the theme choice goes through the theme
 * controller (which persists and applies it) and the reset goes through
 * the app (whose store wipes exactly the right things). The sheet is
 * pure presentation: buttons, views and the confirmation sequencing.
 *
 * The reset asks first (spec: "resetting progress to ask for
 * confirmation"): the sheet swaps to a confirmation view whose Cancel
 * closes the sheet and whose Reset wipes progress, then closes.
 *
 * The sound row (ticket #14) is a single on/off button under the Theme
 * picker: pressed means on, and the click goes through the injected
 * sound adapter (which persists the preference and toggles the audio
 * engine) — the sheet decides nothing.
 */

/** What the sheet needs from the composition root. */
export interface SettingsDeps {
  /** The theme controller: choices persist and apply immediately. */
  readonly controller: ThemeController
  /** The sound toggle: reads the live state, flips it (persist + engine). */
  readonly sound: {
    readonly enabled: () => boolean
    readonly setEnabled: (on: boolean) => void
  }
  /** The reset, wired to the app (which owns the progress store). */
  readonly resetProgress: () => void
}

/** The mounted sheet's handle. */
export interface SettingsScreen {
  /** Open the sheet as a modal dialog. */
  open(): void
  /** Close the sheet (the gallery's leave does this). */
  close(): void
}

const THEME_CHOICES: readonly { readonly choice: ThemeChoice; readonly label: string }[] = [
  { choice: 'system', label: 'System' },
  { choice: 'light', label: 'Light' },
  { choice: 'dark', label: 'Dark' },
]

/** A real DOM button, keyboard focusable, with the shared class. */
function button(action: string, label: string, className: string): HTMLButtonElement {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = className
  element.dataset.settingsAction = action
  element.textContent = label
  return element
}

export function mountSettings(root: HTMLElement, deps: SettingsDeps): SettingsScreen {
  const dialog = document.createElement('dialog')
  dialog.className = 'settings-sheet'
  dialog.setAttribute('aria-label', 'Settings')
  root.appendChild(dialog)

  // The main view: the theme picker and the reset entry.
  const main = document.createElement('div')
  main.dataset.settingsView = 'main'
  dialog.appendChild(main)

  const heading = document.createElement('h2')
  heading.textContent = 'Settings'
  main.appendChild(heading)

  const themeLabel = document.createElement('p')
  themeLabel.className = 'settings-label'
  themeLabel.id = 'settings-theme-label'
  themeLabel.textContent = 'Theme'
  main.appendChild(themeLabel)

  const picker = document.createElement('div')
  picker.className = 'theme-picker'
  picker.setAttribute('role', 'group')
  picker.setAttribute('aria-labelledby', 'settings-theme-label')
  main.appendChild(picker)

  const choiceButtons = new Map<ThemeChoice, HTMLButtonElement>()
  for (const { choice, label } of THEME_CHOICES) {
    const element = document.createElement('button')
    element.type = 'button'
    element.className = 'theme-choice'
    element.dataset.themeChoice = choice
    element.setAttribute('aria-pressed', 'false')
    element.textContent = label
    element.addEventListener('click', () => {
      deps.controller.setTheme(choice)
      syncThemeButtons()
    })
    picker.appendChild(element)
    choiceButtons.set(choice, element)
  }

  const soundLabel = document.createElement('p')
  soundLabel.className = 'settings-label'
  soundLabel.textContent = 'Sound'
  main.appendChild(soundLabel)

  const soundButton = button('sound', 'On', 'settings-sound-toggle')
  soundButton.setAttribute('aria-pressed', 'false')
  soundButton.addEventListener('click', () => {
    deps.sound.setEnabled(!deps.sound.enabled())
    syncSoundButton()
  })
  main.appendChild(soundButton)

  const progressLabel = document.createElement('p')
  progressLabel.className = 'settings-label'
  progressLabel.textContent = 'Progress'
  main.appendChild(progressLabel)

  const resetButton = button('reset', 'Reset progress…', 'settings-reset')
  main.appendChild(resetButton)

  const closeButton = button('close', 'Close', 'settings-close')
  main.appendChild(closeButton)

  // The confirmation view: the reset asks first.
  const confirm = document.createElement('div')
  confirm.dataset.settingsView = 'reset-confirm'
  confirm.hidden = true
  dialog.appendChild(confirm)

  const confirmHeading = document.createElement('h2')
  confirmHeading.textContent = 'Reset all progress?'
  confirm.appendChild(confirmHeading)

  const confirmBody = document.createElement('p')
  confirmBody.className = 'settings-confirm-body'
  confirmBody.textContent =
    "Every Maze's Stars and best Solve Times are wiped and locked Mazes lock again. Your theme and other settings are kept."
  confirm.appendChild(confirmBody)

  const confirmButtons = document.createElement('div')
  confirmButtons.className = 'settings-confirm-buttons'
  confirm.appendChild(confirmButtons)
  confirmButtons.appendChild(button('reset-cancel', 'Cancel', 'settings-cancel'))
  confirmButtons.appendChild(button('reset-confirm', 'Reset', 'settings-confirm'))

  const syncThemeButtons = (): void => {
    const chosen = deps.controller.choice
    for (const [choice, element] of choiceButtons) {
      element.setAttribute('aria-pressed', choice === chosen ? 'true' : 'false')
    }
  }

  const syncSoundButton = (): void => {
    const on = deps.sound.enabled()
    soundButton.setAttribute('aria-pressed', on ? 'true' : 'false')
    soundButton.textContent = on ? 'On' : 'Off'
  }

  const showView = (view: 'main' | 'reset-confirm'): void => {
    main.hidden = view !== 'main'
    confirm.hidden = view !== 'reset-confirm'
  }

  resetButton.addEventListener('click', () => {
    showView('reset-confirm')
  })
  confirm
    .querySelector('[data-settings-action="reset-cancel"]')!
    .addEventListener('click', () => {
      // Cancelling wipes nothing: the whole sheet closes.
      dialog.close()
    })
  confirm
    .querySelector('[data-settings-action="reset-confirm"]')!
    .addEventListener('click', () => {
      deps.resetProgress()
      dialog.close()
    })
  closeButton.addEventListener('click', () => {
    dialog.close()
  })

  return {
    open(): void {
      syncThemeButtons()
      syncSoundButton()
      showView('main')
      dialog.showModal()
    },
    close(): void {
      if (dialog.open) {
        dialog.close()
      }
    },
  }
}
