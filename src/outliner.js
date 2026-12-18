// Outliner (top-left, under the camera buttons). Its Scene tab lists the objects; click a row
// to select it. Its Saved tab holds the saved scenes (filled in by scenes.js).
// Also selecting by clicking in the view, the + menu (adding) and Delete, and the key hints.
import * as THREE from 'three'
import { app, renderer, scene, state, views, cineCams, gizmo, requestRender } from './core.js'
import { setFromBlenderLocation } from './blender.js'
import { PROP_TYPES, ADD_MENU_CATEGORIES, NEW_PROP_LOCATION, props, createProp, propItem } from './props.js'
import { createCineCam, resetCam, setShotCam } from './cameras.js'
import { busy, pushStep } from './history.js'

// Selecting: what each clickable thing is called, and what the gizmo should hold
// (objects are added to this list as they're created, and taken out when deleted)
export const selectables = []

const OUTLINER_ICONS = {
  camera: '<svg viewBox="0 0 16 16" width="14" height="14"><rect x="1.5" y="4.5" width="9" height="7" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M10.5 7l4-2v6l-4-2z" fill="currentColor"/></svg>',
  person: '<svg viewBox="0 0 16 16" width="14" height="14"><circle cx="8" cy="4" r="2.3" fill="currentColor"/><path d="M4 15v-4.5a4 4 0 0 1 8 0V15" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  car: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M1.5 10.5V8.5l2-3.5h8l3 3.5v2z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><circle cx="4.5" cy="11.5" r="1.5" fill="currentColor"/><circle cx="11.5" cy="11.5" r="1.5" fill="currentColor"/></svg>',
  wall: '<svg viewBox="0 0 16 16" width="14" height="14"><rect x="2" y="1.5" width="12" height="10" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4 11.5v3M12 11.5v3M2.5 14.5h3M10.5 14.5h3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  personSitting: '<svg viewBox="0 0 16 16" width="14" height="14"><circle cx="6" cy="3" r="2.1" fill="currentColor"/><path d="M6 6.5v4h5V15M6 10.5L3.5 15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
}

// One collapsible heading of the + menu (starts collapsed). entries: [type, name, icon]. Empty groups are left out.
function addMenuGroup(title, entries) {
  if (!entries.length) return ''
  return `<button type="button" class="outliner-add-heading" aria-expanded="false"><span class="chevron">▾</span>${title}</button>
    <div class="outliner-add-group" hidden>${entries.map(([type, name, icon]) =>
      `<button type="button" class="outliner-row" data-type="${type}"><span class="icon">${OUTLINER_ICONS[icon]}</span><span>Add ${name}</span></button>`).join('')}</div>`
}

// Filled in by initOutliner
let hints, outlinerList, addButton, addMenu, deleteButton

function showAddMenu(open) {
  addMenu.hidden = !open
  addButton.classList.toggle('open', open)
  addButton.setAttribute('aria-expanded', open)
}

function addOutlinerRow(item) {
  const row = document.createElement('button')
  row.type = 'button'
  row.className = 'outliner-row'
  row.innerHTML = `<span class="icon">${OUTLINER_ICONS[item.icon] || ''}</span><span>${item.name}</span>`
  row.addEventListener('click', () => select(state.selectedItem === item ? null : item))   // click again to deselect
  outlinerList.appendChild(row)
  item.outlinerRow = row
}

export function select(item) {
  state.selectedItem = item
  if (item && item.isCamera) setShotCam(item.cam)   // selecting a camera makes it the shot camera
  if (item) gizmo.attach(item.gizmoTarget)
  else gizmo.detach()
  for (const s of selectables) {
    s.outlinerRow.classList.toggle('selected', s === item)
    s.outlinerRow.classList.toggle('shot', !!s.isCamera && s.cam === views[1])   // dot = shot camera
  }
  deleteButton.disabled = !canDelete(item)
  requestRender()
  const selected = item ? item.name : 'nothing'
  hints.textContent = `Selected: ${selected}  ·  click an object to select  ·  W move · E rotate · Q world/local · G hide · F frustums · O shading · H hide UI · Del delete  |  Camera roll:  [ ]  · R level  ·  S save still  |  Ctrl+Z undo · Ctrl+Y redo`
}

// Cars and stand-ins can always be deleted; cameras only while there's more than one
const canDelete = (item) => !!item && (item.isProp || (item.isCamera && cineCams.length > 1))

// --- Adding (the + in the outliner) ---
// A new prop goes at its type's addAt, or NEW_PROP_LOCATION; a new camera at CAMERA_START
// (cameras.js), and becomes the shot camera. Either way it's selected so you can move it straight away.
function addNewProp(type) {
  if (busy()) return
  const holder = createProp(type)
  setFromBlenderLocation(holder.position, PROP_TYPES[type].addAt || NEW_PROP_LOCATION)
  addItem(propItem(holder))
}

function addNewCamera() {
  if (busy()) return
  const cc = createCineCam()
  resetCam(cc)
  addItem(cc.item)
}

function addItem(item) {
  selectables.push(item)
  addOutlinerRow(item)
  pushStep({ item, added: true })
  select(item)
}

// --- Deleting (Delete key or the bin in the outliner): removes the selected object.
// Ctrl+Z brings it back. The last camera can't be deleted.
export function deleteSelected() {
  const item = state.selectedItem
  if (busy() || !canDelete(item)) return
  removeItem(item)
  pushStep({ item, deleted: true })
}

// Takes an object out of the scene and the outliner (delete, or undo of an add). It's kept
// in memory, with its place in the list, so undo / redo can put it back.
export function removeItem(item) {
  if (state.selectedItem === item) select(null)
  item.gizmoTarget.removeFromParent()
  item.listIndex = selectables.indexOf(item)
  selectables.splice(item.listIndex, 1)
  item.outlinerRow.remove()
  if (item.isCamera) {
    cineCams.splice(cineCams.indexOf(item.cam), 1)
    item.cam.controls.enabled = false
    if (views[1] === item.cam) setShotCam(cineCams[0])   // another camera takes over the shot
    select(state.selectedItem)   // refresh the outliner and the bin button
  }
  requestRender()
}
export function restoreItem(item) {
  const container = item.isCamera ? scene : props
  container.add(item.gizmoTarget)
  if (item.isCamera) cineCams.push(item.cam)
  const i = Math.min(item.listIndex, selectables.length)
  selectables.splice(i, 0, item)
  outlinerList.insertBefore(item.outlinerRow, outlinerList.children[i] || null)   // rows match selectables
  requestRender()
}

// Swaps everything in the scene for another set of objects (loading a saved scene, or undoing
// that). items: their outliner entries, in order; shot: which camera is the shot camera.
// What was there is kept in memory by the undo step.
export function replaceScene({ items, shot }) {
  select(null)
  for (const cc of cineCams) {
    cc.controls.enabled = false
    cc.camera.removeFromParent()
  }
  props.clear()
  for (const item of items) (item.isCamera ? scene : props).add(item.gizmoTarget)
  cineCams.splice(0, cineCams.length, ...items.filter((item) => item.isCamera).map((item) => item.cam))

  selectables.splice(0, selectables.length, ...items)
  outlinerList.replaceChildren()
  for (const item of items) {
    if (item.outlinerRow) outlinerList.appendChild(item.outlinerRow)
    else addOutlinerRow(item)
  }
  setShotCam(shot)
  select(shot.item)
}

// Builds the key hints and the outliner, lists what's in the scene and selects the first camera
export function initOutliner() {
  // On-screen key hints, with the name of whatever is selected
  hints = document.createElement('div')
  hints.id = 'hints'
  app.appendChild(hints)

  const outliner = document.createElement('div')
  outliner.id = 'outliner'
  outliner.innerHTML = `
    <div class="outliner-header">
      <span class="outliner-tabs" role="tablist">
        <button type="button" role="tab" class="outliner-tab" data-tab="scene" aria-selected="true" title="What's in the scene">Scene</button>
        <button type="button" role="tab" class="outliner-tab" data-tab="saved" aria-selected="false" title="Save the scene, or load a saved one">Saved</button>
      </span>
      <span class="outliner-tools">
        <button type="button" class="outliner-delete" title="Delete the selected object (Del)" disabled>
          <svg viewBox="0 0 16 16" width="13" height="13"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v5M9.2 6.5v5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>
        </button>
        <button type="button" class="outliner-add" title="Add an object" aria-expanded="false">+</button>
      </span>
    </div>
    <div class="outliner-page" data-page="scene" role="tabpanel">
    <div class="outliner-add-menu" hidden>
      ${ADD_MENU_CATEGORIES.map((cat) => addMenuGroup(cat.name, [
        ...(cat.id === 'studio' ? [['camera', 'Camera', 'camera']] : []),   // cameras are listed under Studio
        ...Object.entries(PROP_TYPES).filter(([, t]) => t.category === cat.id).map(([type, t]) => [type, t.name, t.icon]),
      ])).join('')}
    </div>
    <div class="outliner-list"></div>
    </div>
    <div class="outliner-page" data-page="saved" role="tabpanel" hidden></div>`
  app.appendChild(outliner)
  // Tabs: show one page at a time. The bin and + belong to the Scene tab.
  const tabs = outliner.querySelectorAll('.outliner-tab')
  tabs.forEach((tab) => tab.addEventListener('click', () => {
    tabs.forEach((t) => t.setAttribute('aria-selected', t === tab))
    outliner.querySelectorAll('.outliner-page').forEach((page) => { page.hidden = page.dataset.page !== tab.dataset.tab })
    outliner.querySelector('.outliner-tools').hidden = tab.dataset.tab !== 'scene'
  }))
  // Headings open and close their group
  outliner.querySelectorAll('.outliner-add-heading').forEach((heading) => heading.addEventListener('click', () => {
    const open = heading.getAttribute('aria-expanded') !== 'true'
    heading.setAttribute('aria-expanded', open)
    heading.nextElementSibling.hidden = !open
  }))
  outlinerList = outliner.querySelector('.outliner-list')
  addButton = outliner.querySelector('.outliner-add')
  addMenu = outliner.querySelector('.outliner-add-menu')
  deleteButton = outliner.querySelector('.outliner-delete')
  deleteButton.addEventListener('click', () => deleteSelected())

  addButton.addEventListener('click', () => showAddMenu(addMenu.hidden))
  addMenu.addEventListener('click', (e) => {
    const choice = e.target.closest('[data-type]')
    if (!choice) return
    if (choice.dataset.type === 'camera') addNewCamera()
    else addNewProp(choice.dataset.type)
    showAddMenu(false)
  })

  selectables.push(...cineCams.map((cc) => cc.item), ...props.children.map(propItem))
  selectables.forEach(addOutlinerRow)
  select(selectables[0])

  // A click (press and release without dragging) in the Perspective view picks the object under the mouse
  const raycaster = new THREE.Raycaster()
  let pressAt = null
  renderer.domElement.addEventListener('pointerdown', (e) => {
    // Ignore presses that grab the gizmo itself
    pressAt = state.active === 0 && state.gizmoShown && !state.uiHidden && !gizmo.axis && !gizmo.dragging ? { x: e.clientX, y: e.clientY } : null
  })
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!pressAt || Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 4) return
    pressAt = null
    const pointer = new THREE.Vector2((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1)
    raycaster.setFromCamera(pointer, views[0].camera)

    for (const cc of cineCams) cc.body.visible = true   // one may have been hidden for the last preview render
    const hits = raycaster.intersectObjects(selectables.map((s) => s.hitTarget), true)
    const hit = hits[0] && selectables.find((s) => s.hitTarget === hits[0].object || s.hitTarget.getObjectById(hits[0].object.id))
    select(hit || null)
  })
}
