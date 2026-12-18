// Right-hand column: the lens panel (shot camera's focal length and sensor) and the Transform panels
import * as THREE from 'three'
import { app, state, views } from './core.js'
import { FOCAL_MIN, FOCAL_MAX, FOCAL_PRESETS, SENSORS, setCamFocal, setCamSensor, setCamTransform } from './cameras.js'
import { getCameraTransform, getObjectTransform, setObjectTransform } from './blender.js'
import { beginChange, continueChange, endChange, recordChange } from './history.js'

// Filled in by initPanels. stills.js adds its buttons to the bottom of focalPanel.
export let focalPanel = null
let sidePanels, sensorMenu, focalSlider, focalReadout, focalTitle, cameraPanel, propPanel

// Shows the shot camera's name and lens in the panel
export function refreshLensPanel() {
  if (!focalPanel) return
  const { focal, sensor, camera } = views[1]
  focalTitle.textContent = `${camera.name} lens`
  focalSlider.value = focal
  sensorMenu.value = sensor
  focalReadout.textContent = `${focal} mm`
  focalPanel.querySelectorAll('.presets button').forEach((b) => b.classList.toggle('active', +b.textContent === focal))
}

// --- Transform panels: Blender-style spin boxes for location and rotation ---
// Drag a box left/right to change it (hold Shift for fine control), click it to type
// a value (Enter to set, Esc to cancel), or use the arrows at each end to step it.
const SPIN_SETTINGS = {
  location: { unit: ' m', decimals: 3, step: 0.1, dragPerPixel: 0.01 },
  rotation: { unit: '°', decimals: 1, step: 5, dragPerPixel: 0.5 },
}

const formatSpin = (kind, v) => {
  const { decimals, unit } = SPIN_SETTINGS[kind]
  const n = +v.toFixed(decimals)   // rounds and trims trailing zeros
  return `${n === 0 ? 0 : n}${unit}` // avoids showing "-0"
}

// Builds one Transform panel.
//   getObject()  the three.js object it shows (or null to hide the panel)
//   read(obj)    returns { location, rotation } in Blender terms
//   write(obj, t) puts the object at those values
//   getItem()    the selectable it belongs to, for undo
function makeTransformPanel({ getObject, read, write, getItem }) {
  const panel = document.createElement('div')
  panel.className = 'transform-panel'
  panel.innerHTML = '<div class="panel-title"></div>'
  sidePanels.appendChild(panel)
  const titleEl = panel.querySelector('.panel-title')

  const spinBoxes = []   // { kind, axis, valueEl, editing }
  const lastPosition = new THREE.Vector3(NaN, 0, 0)
  const lastQuaternion = new THREE.Quaternion()
  let lastObject = null

  for (const [kind, title] of [['location', 'Location:'], ['rotation', 'Rotation:']]) {
    const group = document.createElement('div')
    group.className = 'group'
    group.innerHTML = `<div class="group-title">${title}</div>`
    panel.appendChild(group)

    ;['X', 'Y', 'Z'].forEach((axisName, axis) => {
      const row = document.createElement('div')
      row.className = 'spin-row'
      row.innerHTML = `
        <div class="spin">
          <button type="button" class="step dec" tabindex="-1" aria-label="Decrease ${title} ${axisName}">‹</button>
          <span class="axis">${axisName}</span>
          <span class="value"></span>
          <input type="text" hidden aria-label="${title} ${axisName}">
          <button type="button" class="step inc" tabindex="-1" aria-label="Increase ${title} ${axisName}">›</button>
        </div>`
      group.appendChild(row)

      const field = row.querySelector('.spin')
      const valueEl = row.querySelector('.value')
      const input = row.querySelector('input')
      const box = { kind, axis, valueEl, editing: false }
      spinBoxes.push(box)

      const { step, dragPerPixel } = SPIN_SETTINGS[kind]

      // Change one value, keeping the other five exactly as they were at the start
      let start = null
      const begin = () => {
        start = read(getObject())
        beginChange(getItem())   // undo: everything until endChange() is one step
      }
      const apply = (value) => {
        const t = structuredClone(start)
        t[kind][axis] = value
        write(getObject(), t)
      }

      // Arrows: step by a fixed amount
      for (const [cls, dir] of [['.dec', -1], ['.inc', 1]]) {
        row.querySelector(cls).addEventListener('click', () => {
          begin()
          apply(start[kind][axis] + dir * step)
          endChange()
        })
      }

      // Drag to scrub, or click without dragging to type
      field.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.step') || box.editing) return
        e.preventDefault()
        field.setPointerCapture(e.pointerId)
        begin()
        const startX = e.clientX
        let dragged = false

        const move = (ev) => {
          const dx = ev.clientX - startX
          if (Math.abs(dx) > 3) dragged = true
          if (dragged) apply(start[kind][axis] + dx * dragPerPixel * (ev.shiftKey ? 0.1 : 1))
        }
        const up = () => {
          field.removeEventListener('pointermove', move)
          field.removeEventListener('pointerup', up)
          field.removeEventListener('pointercancel', up)
          endChange()
          if (!dragged) startEditing()
        }
        field.addEventListener('pointermove', move)
        field.addEventListener('pointerup', up)
        field.addEventListener('pointercancel', up)
      })

      function startEditing() {
        box.editing = true
        field.classList.add('editing')
        begin()
        input.value = +start[kind][axis].toFixed(SPIN_SETTINGS[kind].decimals)
        input.hidden = false
        valueEl.hidden = true
        input.focus()
        input.select()
      }
      function stopEditing(commit) {
        if (!box.editing) return
        box.editing = false
        field.classList.remove('editing')
        input.hidden = true
        valueEl.hidden = false
        lastPosition.x = NaN   // make the panel refresh this box on the next frame
        const v = parseFloat(input.value)
        if (commit && Number.isFinite(v) && getObject()) apply(v)
        endChange()
      }
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') stopEditing(true)
        if (e.key === 'Escape') stopEditing(false)
        e.stopPropagation()   // typing here must not trigger the viewer's shortcut keys
      })
      input.addEventListener('blur', () => stopEditing(true))
    })
  }

  // Called every frame: shows or hides the panel, and refreshes the numbers only
  // when the object has actually moved (skips a box you're typing in)
  function update(title) {
    const obj = getObject()
    panel.hidden = !obj
    if (!obj) { lastObject = null; return }
    if (titleEl.textContent !== title) titleEl.textContent = title
    if (obj === lastObject && obj.position.equals(lastPosition) && obj.quaternion.equals(lastQuaternion)) return
    lastObject = obj
    lastPosition.copy(obj.position)
    lastQuaternion.copy(obj.quaternion)

    const t = read(obj)
    for (const box of spinBoxes) {
      if (box.editing) continue
      const text = formatSpin(box.kind, t[box.kind][box.axis])
      if (box.valueEl.textContent !== text) box.valueEl.textContent = text
    }
  }

  return { update }
}

// Called by the render loop whenever it draws
export function updateTransformPanels() {
  const selected = state.selectedItem
  cameraPanel.update(`${views[1].camera.name} Transform`)
  propPanel.update(selected && selected.isProp ? `${selected.name} Transform` : '')
}

// Builds the right-hand column
export function initPanels() {
  // Lens panel: focal length (mm) and sensor of the shot camera
  focalPanel = document.createElement('div')
  focalPanel.id = 'focal-panel'
  focalPanel.innerHTML = `
    <div class="row"><span></span><strong></strong></div>
    <input type="range" min="${FOCAL_MIN}" max="${FOCAL_MAX}" step="1" aria-label="Shot camera focal length">
    <div class="presets">${FOCAL_PRESETS.map((mm) => `<button type="button">${mm}</button>`).join('')}</div>
    <label class="sensor">Sensor
      <select title="The shot camera's sensor size">${Object.entries(SENSORS).map(([id, s]) =>
        `<option value="${id}">${s.name} (${s.width} × ${s.height})</option>`).join('')}</select>
    </label>`
  sidePanels = document.createElement('div')
  sidePanels.id = 'side-panels'
  app.appendChild(sidePanels)
  sidePanels.appendChild(focalPanel)
  focalSlider = focalPanel.querySelector('input')
  focalReadout = focalPanel.querySelector('strong')
  focalTitle = focalPanel.querySelector('.row span')
  sensorMenu = focalPanel.querySelector('select')
  sensorMenu.addEventListener('change', () => {
    recordChange(views[1].item, () => setCamSensor(views[1], sensorMenu.value))
    sensorMenu.blur()   // so the next key press is a shortcut again
  })
  // Typing to pick from the list shouldn't set off the viewer's keyboard shortcuts
  sensorMenu.addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey) e.stopPropagation() })
  // Undo: a whole slider drag is one step (it starts on the first change, ends on release)
  focalSlider.addEventListener('input', () => {
    continueChange(views[1].item)
    setCamFocal(views[1], +focalSlider.value)
  })
  focalSlider.addEventListener('change', () => endChange())
  focalPanel.querySelectorAll('.presets button').forEach((b) =>
    b.addEventListener('click', () => recordChange(views[1].item, () => setCamFocal(views[1], +b.textContent)))
  )
  refreshLensPanel()

  // Shot camera's Transform panel: always shown
  cameraPanel = makeTransformPanel({
    getObject: () => views[1].camera,
    getItem: () => views[1].item,
    read: getCameraTransform,
    write: (_cam, t) => setCamTransform(views[1], t),
  })

  // Props' Transform panel (Car, Stand-in ...): only shown while one of them is selected
  propPanel = makeTransformPanel({
    getObject: () => (state.selectedItem && state.selectedItem.isProp ? state.selectedItem.gizmoTarget : null),
    getItem: () => state.selectedItem,
    read: getObjectTransform,
    write: setObjectTransform,
  })
}
