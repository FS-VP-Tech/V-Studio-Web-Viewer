// --- Undo / redo (Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z) ---
// Keeps the last 3 changes to the cameras (position, rotation, roll, lens, sensor) and the props,
// including adding an object (undo takes it out again), deleting one (undo brings it back)
// and loading a saved scene (undo brings back the one before).
// Orbiting the Perspective view, switching cameras and selecting are not recorded.
// One action = one step: a whole gizmo drag, spin-box scrub or burst of roll key presses.
import * as THREE from 'three'
import { state, views, gizmo } from './core.js'
import { setCamFocal, setCamSensor } from './cameras.js'
import { select, removeItem, restoreItem, replaceScene } from './outliner.js'

const UNDO_LIMIT = 3
const undoStack = []
const redoStack = []
let pendingChange = null     // { item, before } while an action is in progress
let cineCamSettling = null   // a camera still gliding after you let go of its view (see finishCineCamSettling)

export function captureState(item) {
  if (item.isCamera) {
    const cc = item.cam
    return {
      position: cc.camera.position.clone(),
      target: cc.controls.target.clone(),
      roll: cc.roll,
      focal: cc.focal,
      sensor: cc.sensor,
    }
  }
  return { position: item.gizmoTarget.position.clone(), quaternion: item.gizmoTarget.quaternion.clone() }
}

function sameState(a, b) {
  const close = (x, y) => x.distanceTo(y) < 1e-6
  if (!close(a.position, b.position)) return false
  if (a.quaternion) return Math.abs(a.quaternion.dot(b.quaternion)) > 1 - 1e-9
  return close(a.target, b.target) && Math.abs(a.roll - b.roll) < 1e-9 && a.focal === b.focal && a.sensor === b.sensor
}

export function applyState(item, saved) {
  if (item.isCamera) {
    const cc = item.cam
    const { camera, controls } = cc
    // First use up any leftover orbit glide (with damping off, update() applies and clears it),
    // so it can't push the camera away from the restored position afterwards
    controls.enableDamping = false
    controls.update()
    camera.position.copy(saved.position)
    controls.target.copy(saved.target)
    controls.update()
    controls.enableDamping = true
    cc.roll = saved.roll
    setCamSensor(cc, saved.sensor)
    setCamFocal(cc, saved.focal)
  } else {
    item.gizmoTarget.position.copy(saved.position)
    item.gizmoTarget.quaternion.copy(saved.quaternion)
  }
}

// Starts an action on item: everything until endChange() is one undo step
export function beginChange(item) {
  if (!item) return
  if (pendingChange) endChange()
  pendingChange = { item, before: captureState(item) }
}

// Like beginChange, but carries on the action already in progress on item if there is one
// (a slider drag or a burst of key presses)
export function continueChange(item) {
  if (!pendingChange || pendingChange.item !== item) beginChange(item)
}

export function endChange() {
  if (!pendingChange) return
  const { item, before } = pendingChange
  pendingChange = null
  cineCamSettling = null
  const after = captureState(item)
  if (sameState(before, after)) return   // nothing actually changed
  pushStep({ item, before, after })
}

export function pushStep(step) {
  undoStack.push(step)
  if (undoStack.length > UNDO_LIMIT) undoStack.shift()
  redoStack.length = 0
}

export function recordChange(item, change) {
  beginChange(item)
  change()
  endChange()
}

// You let go of a shot camera's view: its glide carries on, so the step ends once it has
// come to rest (see finishCineCamSettling)
export function settleAfterDrag(cc) {
  if (pendingChange && pendingChange.item === cc.item) cineCamSettling = { cc, position: new THREE.Vector3(NaN, 0, 0), quaternion: new THREE.Quaternion() }
}

// A camera still gliding after a drag: apply any movement not yet drawn, then count the drag as done
function finishCineCamDragNow() {
  if (!cineCamSettling) return
  cineCamSettling.cc.controls.update()
  endChange()
}

// A camera's glide after you let go of its view: the step ends once it has come to rest
export function finishCineCamSettling() {   // called every frame
  if (!cineCamSettling) return
  const cam = cineCamSettling.cc.camera
  // The glide eases out gradually, so "at rest" means barely moving (under 0.1 mm per frame)
  const still = cam.position.distanceTo(cineCamSettling.position) < 1e-4 &&
    Math.abs(cam.quaternion.dot(cineCamSettling.quaternion)) > 1 - 1e-9
  if (still) endChange()
  else {
    cineCamSettling.position.copy(cam.position)
    cineCamSettling.quaternion.copy(cam.quaternion)
  }
}

// True while something is mid-action (a gizmo drag, a spin-box scrub ...): undo, redo, add
// and delete wait until it's done. A camera's leftover glide is finished off first.
export function busy() {
  finishCineCamDragNow()
  return !!pendingChange || gizmo.dragging
}

export function undo() {
  if (busy()) return   // don't undo in the middle of an action
  const step = undoStack.pop()
  if (!step) return
  redoStack.push(step)
  if (step.scene) return replaceScene(step.before)
  if (step.added) return removeItem(step.item)
  if (step.deleted) restoreItem(step.item)
  else applyState(step.item, step.before)
  select(step.item)   // show what changed
}

export function redo() {
  if (busy()) return
  const step = redoStack.pop()
  if (!step) return
  undoStack.push(step)
  if (step.scene) return replaceScene(step.after)
  if (step.deleted) return removeItem(step.item)
  if (step.added) restoreItem(step.item)
  else applyState(step.item, step.after)
  select(step.item)
}

// Roll keys: presses less than half a second apart count as one step
let rollGroupTimer = null
export function rollKeyPressed(change) {
  continueChange(views[1].item)
  change()
  clearTimeout(rollGroupTimer)
  rollGroupTimer = setTimeout(() => { rollGroupTimer = null; endChange() }, 500)
}

// Gizmo drags are one step each
export function initHistory() {
  gizmo.addEventListener('mouseDown', () => beginChange(state.selectedItem))
  gizmo.addEventListener('mouseUp', () => endChange())
}
