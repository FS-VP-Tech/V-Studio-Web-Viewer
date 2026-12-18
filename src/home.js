// Homepage: lists the scenes under the Open 3D Viewer button. Each opens in the viewer.
// Presets are the same for everyone (presets.js). Saved scenes are this browser's own:
// they're saved and deleted in the viewer, on the Saved tab.
import { PRESETS } from './presets.js'
import { readScenes, sceneLink, presetLink, sceneSummary } from './storage.js'

// Fills one list; it's hidden while there's nothing in it
function showList(id, scenes, link, detail) {
  const menu = document.getElementById(id)
  menu.hidden = !scenes.length
  menu.querySelector('ul').replaceChildren(...scenes.map((scene) => {
    const row = document.createElement('li')
    row.innerHTML = '<a><span class="name"></span><span class="detail"></span></a>'
    row.querySelector('a').href = link(scene)
    row.querySelector('.name').textContent = scene.name
    row.querySelector('.detail').textContent = detail(scene)
    return row
  }))
}

const savedDate = (scene) => new Date(scene.saved).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

// Also runs when you come back with the browser's Back button, so the saved list is up to date
window.addEventListener('pageshow', () => {
  showList('presets', PRESETS, presetLink, sceneSummary)
  showList('saved-scenes', readScenes().reverse(), sceneLink, (scene) => `${sceneSummary(scene)} · ${savedDate(scene)}`)   // newest first
})
