// Shot cameras (Cam A, Cam B ...), the lens, switching views and the preview window.
// Each camera carries a body (public/CineCam_Model.glb) so you can see it from other views.
// A camera's body is hidden while you look through that camera, so it never blocks the shot.
import * as THREE from 'three'
import { app, scene, state, views, cineCams, gizmo, makeCamera, addModel, requestRender } from './core.js'
import { placeCamera } from './blender.js'
import { cameraColor } from './colors.js'
import { beginChange, endChange, settleAfterDrag } from './history.js'
import { refreshLensPanel } from './panels.js'

// Shot cameras always frame 16:9, whatever shape the window is: looking through one shows
// the frame with black bars, and the preview and saved stills are 16:9 too.
export const SHOT_ASPECT = 16 / 9

// Sensor sizes to choose from in the lens panel: width and height in mm. To add one, give it
// its own id (the part before the colon): saved scenes remember the id, so don't change those.
export const SENSORS = {
  s16: { name: 'Super 16', width: 12.52, height: 7.41 },
  mft: { name: 'Micro 4/3', width: 17.3, height: 13 },
  s35: { name: 'Super 35', width: 24.89, height: 18.66 },
  ff: { name: 'Full frame', width: 36, height: 24 },
  large65: { name: '65 mm', width: 54.12, height: 25.58 },
}
const DEFAULT_SENSOR = 's35'

// Lens, in mm
export const FOCAL_MIN = 10
export const FOCAL_MAX = 200
export const FOCAL_PRESETS = [18, 25, 35, 50, 85, 135]

// Where the first camera starts, and where new ones are added, in the same values as the
// Transform panel (Blender axes): location in metres, rotation in degrees, lens in mm
const CAMERA_START = { location: [0, 0, 1], rotation: [90, 0, -90], focal: 20 }

// Near / far drawing limits for new cameras: main.js sets them to suit the room once it has loaded
export const clip = { near: 0.1, far: 100 }

// Frustum lines: show what each shot camera sees, as a pyramid out from the lens.
// FRUSTUM_LENGTH is how far they reach, in metres. They match the camera's colour
// on the floorplan (colors.js); the shot camera's are solid and the others are fainter.
// They're only drawn in Perspective, never through a camera (see renderView in ao.js).
// F shows / hides them all.
const FRUSTUM_LENGTH = 2
export const FRUSTUM_FAINT = 0.45   // how solid the other cameras' lines are (1 = fully)

function makeFrustum(color) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 3), 3))   // 8 lines
  const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: true }))
  lines.raycast = () => {}   // clicking near the lines shouldn't select the camera
  return lines
}

// Fits a camera's frustum lines to its current lens
function updateFrustum(cc) {
  const d = FRUSTUM_LENGTH
  const h = d * Math.tan(THREE.MathUtils.degToRad(cc.camera.fov) / 2)
  const w = h * cc.camera.aspect
  const corners = [[-w, h], [w, h], [w, -h], [-w, -h]].map(([x, y]) => [x, y, -d])
  const points = []
  corners.forEach((c, i) => points.push(0, 0, 0, ...c, ...c, ...corners[(i + 1) % 4]))   // lens -> corner, then the edge
  const position = cc.frustum.geometry.attributes.position
  position.array.set(points)
  position.needsUpdate = true
  cc.frustum.geometry.computeBoundingSphere()
}

// Puts a camera's sensor and focal length (cc.sensor, cc.focal) on the camera itself.
// The shot is the biggest 16:9 area that fits on the sensor.
export function applyLens(cc) {
  const { width, height } = SENSORS[cc.sensor]
  cc.camera.filmGauge = Math.min(width, height * SHOT_ASPECT)   // the width in use
  cc.camera.setFocalLength(cc.focal)
  updateFrustum(cc)
}

// Lens panel and undo: sets a camera's focal length (mm)
export function setCamFocal(cc, mm) {
  cc.focal = THREE.MathUtils.clamp(Math.round(mm), FOCAL_MIN, FOCAL_MAX)
  applyLens(cc)
  if (cc === views[1]) refreshLensPanel()
  requestRender()
}

// Lens panel, undo and saved scenes: sets a camera's sensor (an id from SENSORS)
export function setCamSensor(cc, id) {
  cc.sensor = SENSORS[id] ? id : DEFAULT_SENSOR
  applyLens(cc)
  if (cc === views[1]) refreshLensPanel()
  requestRender()
}

// A camera's lens, sensor and height above the floor, as shown on the preview, stills and floorplan
export function describeCamera(cc, gap = ' ') {
  const height = cc.camera.getWorldPosition(new THREE.Vector3()).y   // three's Y is Blender's Z (up)
  return [`${cc.focal} mm`, SENSORS[cc.sensor].name, `Height ${height.toFixed(2)} m`].join(`${gap}·${gap}`)
}

// Switches the view filling the window: 0 = Perspective, 1 = the shot camera
export function setView(index) {
  state.active = index
  views[0].controls.enabled = index === 0
  for (const cc of cineCams) cc.controls.enabled = index === 1 && cc === views[1]
  const viewButtons = buttons.querySelectorAll('button')
  viewButtons.forEach((b, i) => b.classList.toggle('active', i === index))
  viewButtons[1].textContent = views[1].camera.name
  inset.querySelector('.name').textContent = views[1].camera.name
  inset.hidden = !(state.insetOn && index === 0)   // shot-camera preview only while in Perspective
  // The gizmo is only used from Perspective
  gizmo.enabled = state.gizmoShown && !state.uiHidden && index === 0
}

// Small picture-in-picture window (bottom-right) previewing the shot camera while you work
// in Perspective. Click it to look through that camera; press V to show or hide it.
// (The picture itself is drawn by the render loop in main.js; this is its frame and label.)
const INSET_WIDTH = 0.28   // fraction of the window width
const INSET_MARGIN = 12    // pixels from the edge
export const inset = document.createElement('div')
inset.id = 'inset'
inset.innerHTML = '<span class="name"></span><span class="settings"></span>'
inset.title = 'Click to look through this camera'
inset.addEventListener('click', () => setView(1))

// The shot camera's lens, sensor and height above the floor, along the bottom of the preview.
// Called whenever the preview is drawn, so it follows the camera as it moves.
export function updateInsetSettings() {
  const text = describeCamera(views[1])
  const label = inset.querySelector('.settings')
  if (label.textContent !== text) label.textContent = text
}

export function insetRect() {
  const width = Math.round(window.innerWidth * INSET_WIDTH)
  const height = Math.round(width / SHOT_ASPECT)
  return { x: window.innerWidth - width - INSET_MARGIN, y: INSET_MARGIN, width, height }
}

export function placeInset() {
  const r = insetRect()
  Object.assign(inset.style, { width: `${r.width}px`, height: `${r.height}px`, right: `${INSET_MARGIN}px`, bottom: `${INSET_MARGIN}px` })
}

// The biggest 16:9 area that fits in the window, centred (for looking through a shot camera)
export function shotRect() {
  const w = window.innerWidth
  const h = window.innerHeight
  const width = Math.min(w, Math.round(h * SHOT_ASPECT))
  const height = Math.min(h, Math.round(w / SHOT_ASPECT))
  return { x: Math.round((w - width) / 2), y: Math.round((h - height) / 2), width, height }
}

// Buttons to switch camera (keys 1 and 2 also work). hideui.js adds Hide UI to the end.
export const buttons = document.createElement('div')
buttons.id = 'camera-buttons'
buttons.innerHTML = '<button type="button">Perspective</button><button type="button"></button>'   // 2nd = shot camera's name
buttons.querySelectorAll('button').forEach((b, i) => b.addEventListener('click', () => setView(i)))

// Cam A, Cam B, Cam C ...: the first letter no camera is using (after Cam Z: Cam 27, Cam 28 ...)
function nextCameraName() {
  for (let n = 0; ; n++) {
    const name = `Cam ${n < 26 ? String.fromCharCode(65 + n) : n + 1}`
    if (!cineCams.some((cc) => cc.camera.name === name)) return name
  }
}

// Makes a new shot camera and puts it in the scene. It takes the next free name unless
// it's given one (loading a saved scene).
export function createCineCam(name = nextCameraName()) {
  const { camera, controls } = makeCamera()
  camera.aspect = SHOT_ASPECT
  camera.near = clip.near
  camera.far = clip.far
  controls.enabled = false
  camera.name = name

  const body = new THREE.Group()
  camera.add(body)
  scene.add(camera)
  addModel('CineCam_Model.glb', body)

  const frustum = makeFrustum(cameraColor(camera.name))
  body.add(frustum)

  const cc = { camera, controls, body, frustum, roll: 0, focal: CAMERA_START.focal, sensor: DEFAULT_SENSOR }
  cc.item = { name: camera.name, icon: 'camera', hitTarget: body, gizmoTarget: camera, isCamera: true, cam: cc }
  applyLens(cc)

  // Undo: dragging or scrolling inside this camera's view moves it. Its smooth glide carries
  // on after you let go, so the step is finished once the camera has come to rest.
  controls.addEventListener('start', () => beginChange(cc.item))
  controls.addEventListener('end', () => settleAfterDrag(cc))

  cineCams.push(cc)
  return cc
}

// After a shot camera is moved or turned directly (gizmo or Transform panel), update its
// orbit point and roll to match, so its orbit controls keep it exactly where you put it.
function syncCam(cc, lookDistance) {
  const cam = cc.camera
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion)
  cc.controls.target.copy(cam.position).addScaledVector(forward, lookDistance)

  // Work out how far the camera is rolled away from level, and keep it
  const level = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().lookAt(cam.position, cc.controls.target, cam.up)
  )
  const rollOnly = level.invert().multiply(cam.quaternion)
  cc.roll = 2 * Math.atan2(rollOnly.z, rollOnly.w)
}

const lookDistanceNow = (cc) => Math.max(0.5, cc.camera.position.distanceTo(cc.controls.target))

// Moves a shot camera to a Blender-style location / rotation, keeping its orbit point and roll in step
export function setCamTransform(cc, t) {
  const lookDistance = lookDistanceNow(cc)
  placeCamera(cc.camera, t)
  syncCam(cc, lookDistance)
}

// Puts a shot camera back at CAMERA_START (used for the first camera and for new ones)
export function resetCam(cc) {
  placeCamera(cc.camera, CAMERA_START)
  syncCam(cc, 3)   // orbit point 3 m in front of the lens
  setCamSensor(cc, DEFAULT_SENSOR)
  setCamFocal(cc, CAMERA_START.focal)
}

// Makes cc the shot camera: the one the second view, the preview, lens and Transform panels use
export function setShotCam(cc) {
  if (views[1] === cc) return
  endChange()   // finish anything still in progress on the old one
  views[1] = cc
  setView(state.active)
  refreshLensPanel()
}

// Puts the preview and view buttons on the page and makes the first camera
export function initCameras() {
  app.appendChild(inset)
  app.appendChild(buttons)
  placeInset()
  views[1] = createCineCam()
  setView(state.active)

  // Only shot cameras need their orbit point and roll kept in step when the gizmo moves them
  const gizmoCam = () => (state.selectedItem && state.selectedItem.isCamera ? state.selectedItem.cam : null)
  let gizmoLookDistance = 1
  gizmo.addEventListener('mouseDown', () => {
    const cc = gizmoCam()
    if (cc) gizmoLookDistance = lookDistanceNow(cc)
  })
  gizmo.addEventListener('objectChange', () => {
    const cc = gizmoCam()
    if (cc) syncCam(cc, gizmoLookDistance)
  })
}
