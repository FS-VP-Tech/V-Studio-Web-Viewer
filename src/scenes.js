// Saved scenes: the outliner's Saved tab.
// A saved scene holds every prop (which model, where it is, how it's turned) and every shot
// camera (position, rotation, roll, lens, sensor), plus which one was the shot camera. Loading one
// replaces what's in the scene; Ctrl+Z brings the old one back.
// They're kept in this browser (storage.js). The homepage lists them too, and opens them here.
import * as THREE from 'three'
import { views, cineCams } from './core.js'
import { PROP_TYPES, props, createProp, propItem } from './props.js'
import { SHOT_ASPECT, createCineCam } from './cameras.js'
import { selectables, replaceScene } from './outliner.js'
import { captureState, applyState, busy, endChange, pushStep } from './history.js'
import { readScenes, writeScenes, sceneSummary, linkedScene } from './storage.js'

// --- Scene -> plain numbers and text ---
function describeScene(name) {
  return {
    name,
    saved: new Date().toISOString(),
    shot: views[1].camera.name,
    cameras: cineCams.map((cc) => {
      const { position, target, roll, focal, sensor } = captureState(cc.item)
      return { name: cc.camera.name, position: position.toArray(), target: target.toArray(), roll, focal, sensor }
    }),
    props: props.children.map((holder) => ({
      type: holder.userData.type,
      name: holder.name,
      position: holder.position.toArray(),
      quaternion: holder.quaternion.toArray(),
    })),
  }
}

// --- ... and back. Returns the names of any props whose model is no longer in PROP_TYPES ---
function loadScene(saved, { undoable = true } = {}) {
  if (busy()) endChange()   // finish anything still in progress
  const before = { items: [...selectables], shot: views[1] }
  const vector = (values) => new THREE.Vector3().fromArray(values)

  const cameras = saved.cameras.map((c) => {
    const { item } = createCineCam(c.name)
    // Scenes saved before cameras had sensors were drawn 16/9 too wide for their focal length.
    // Turn that into the true one for Super 35, so the shot looks the same as when it was saved.
    const focal = c.sensor ? c.focal : c.focal / SHOT_ASPECT
    applyState(item, { position: vector(c.position), target: vector(c.target), roll: c.roll, focal, sensor: c.sensor })
    return item
  })
  const known = saved.props.filter((p) => PROP_TYPES[p.type])
  const objects = known.map((p) => {
    const item = propItem(createProp(p.type, p.name))
    applyState(item, { position: vector(p.position), quaternion: new THREE.Quaternion().fromArray(p.quaternion) })
    return item
  })

  const shot = (cameras.find((item) => item.name === saved.shot) || cameras[0]).cam
  const after = { items: [...cameras, ...objects], shot }
  replaceScene(after)
  if (undoable) pushStep({ scene: true, before, after })
  return saved.props.filter((p) => !PROP_TYPES[p.type]).map((p) => p.name)
}

// --- The Saved tab (outliner.js makes the tab and its empty page) ---
export function initScenes() {
  const menu = document.querySelector('#outliner [data-page="saved"]')
  menu.innerHTML = `
    <form class="scenes-save">
      <input type="text" maxlength="60" placeholder="Name this scene" aria-label="Scene name" autocomplete="off">
      <button type="submit">Save</button>
    </form>
    <div class="scenes-status" role="status"></div>
    <div class="scenes-list"></div>`
  const input = menu.querySelector('input')
  const saveButton = menu.querySelector('.scenes-save button')
  const status = menu.querySelector('.scenes-status')
  const list = menu.querySelector('.scenes-list')

  // Saves are never overwritten, so each one needs a name that isn't in the list yet
  const nameTaken = () => readScenes().some((s) => s.name === input.value.trim())
  const refreshSaveButton = () => { saveButton.disabled = !input.value.trim() || nameTaken() }

  const showLoaded = (scene, missing) => {
    status.textContent = missing.length
      ? `Loaded ${scene.name}, without ${missing.join(', ')} (model no longer available)`
      : `Loaded ${scene.name}`
  }

  function refresh() {
    refreshSaveButton()
    const scenes = readScenes()
    if (!scenes.length) {
      list.innerHTML = '<div class="scenes-empty">No saved scenes yet</div>'
      return
    }
    list.replaceChildren(...scenes.map((scene) => {
      const row = document.createElement('div')
      row.className = 'scenes-row'
      row.innerHTML = `
        <button type="button" class="scenes-load"><span class="name"></span><span class="detail"></span></button>
        <button type="button" class="scenes-delete">×</button>`
      const load = row.querySelector('.scenes-load')
      const remove = row.querySelector('.scenes-delete')
      row.querySelector('.name').textContent = scene.name
      row.querySelector('.detail').textContent = sceneSummary(scene)
      load.title = `Load this scene (saved ${new Date(scene.saved).toLocaleString()})`
      remove.title = 'Delete this saved scene'
      remove.setAttribute('aria-label', `Delete ${scene.name}`)

      load.addEventListener('click', () => {
        showLoaded(scene, loadScene(scene))
      })
      // Deleting a save can't be undone, so it takes a second click
      remove.addEventListener('click', () => {
        if (!remove.classList.contains('sure')) {
          remove.classList.add('sure')
          remove.textContent = 'Delete?'
          setTimeout(() => { remove.classList.remove('sure'); remove.textContent = '×' }, 3000)
          return
        }
        writeScenes(readScenes().filter((s) => s.name !== scene.name))
        status.textContent = `Deleted ${scene.name}`
        refresh()
      })
      return row
    }))
  }

  // Opening the tab shows the latest list (another browser tab may have changed it)
  const tab = document.querySelector('#outliner [data-tab="saved"]')
  tab.addEventListener('click', () => { status.textContent = ''; refresh() })
  input.addEventListener('input', () => {
    refreshSaveButton()
    status.textContent = nameTaken() ? 'That name is already used' : ''
  })
  menu.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault()
    const name = input.value.trim()
    if (!name || nameTaken()) return
    try {
      writeScenes([...readScenes(), describeScene(name)])
      input.value = ''
      status.textContent = `Saved ${name}`
    } catch (err) {
      console.error('Save scene:', err)
      status.textContent = `Couldn't save: this browser is blocking storage, or it's full`
    }
    refresh()
  })

  // Typing a name shouldn't set off the viewer's keyboard shortcuts
  input.addEventListener('keydown', (e) => e.stopPropagation())

  // Opened from one of the homepage's lists: load that scene. The Saved tab only opens if there's
  // something to tell you.
  const linked = linkedScene()
  if (!linked) return
  const { name, scene } = linked
  const missing = scene ? loadScene(scene, { undoable: false }) : []
  if (scene && !missing.length) return
  tab.click()
  if (scene) showLoaded(scene, missing)
  else status.textContent = `Couldn't find ${name}, so this is the starting setup`
}
