// Hide UI: the button next to the view buttons, or the H key. Hides the panels, the key hints
// and the gizmo, leaving the 3D view and the shot-camera preview window.
// While hidden, a Show UI button appears when you move the mouse (or tap), then fades away.
import { state, requestRender } from './core.js'
import { buttons, setView } from './cameras.js'

const FADE_AFTER = 2000   // milliseconds the Show UI button stays after the mouse stops

const button = document.createElement('button')
button.type = 'button'
button.className = 'hide-ui'

let fadeTimer = null
function showButtonBriefly() {
  if (!state.uiHidden) return
  document.body.classList.add('ui-peek')
  clearTimeout(fadeTimer)
  fadeTimer = setTimeout(() => document.body.classList.remove('ui-peek'), FADE_AFTER)
}

function refresh() {
  button.textContent = state.uiHidden ? 'Show UI' : 'Hide UI'
  button.title = state.uiHidden ? 'Bring the panels back (H)' : 'Hide everything except the camera preview (H)'
  document.body.classList.toggle('ui-hidden', state.uiHidden)
}

export function toggleUi() {
  state.uiHidden = !state.uiHidden
  refresh()
  setView(state.active)   // turns the gizmo off / on to match
  showButtonBriefly()
  requestRender()
}

export function initHideUi() {
  buttons.appendChild(button)
  refresh()
  button.addEventListener('click', () => {
    button.blur()   // while it has the keyboard focus it wouldn't fade away
    toggleUi()
  })
  for (const type of ['pointermove', 'pointerdown']) window.addEventListener(type, showButtonBriefly, { capture: true, passive: true })
}
