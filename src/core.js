// Shared pieces every part of the viewer uses: the renderer, the scene, the cameras, the
// gizmo, and the bits of state that change as you work. Nothing here imports the other
// viewer files, so any of them can import this one safely.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { clone as cloneModel } from 'three/addons/utils/SkeletonUtils.js'

// One model loader for everything. It can read Draco-compressed models too
// (decoder files are in public/draco/). Model names are files in public/; BASE_URL finds that
// folder wherever the site is hosted (GitHub Pages puts it in a subfolder).
const dracoLoader = new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`)
export const loader = new GLTFLoader().setDRACOLoader(dracoLoader).setPath(import.meta.env.BASE_URL)

// Renderer: fills the #app div.
// Pixel ratio is capped at 2: on very high-density screens it looks the same, with far less GPU work.
export const app = document.querySelector('#app')
export const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.setSize(window.innerWidth, window.innerHeight)
app.appendChild(renderer.domElement)

// Scene
export const scene = new THREE.Scene()
scene.background = new THREE.Color(0x202025)

// Things that change as you work. Kept in one object so every file sees the same values.
export const state = {
  needsRender: true,    // see requestRender
  active: 0,            // the view filling the window: 0 = Perspective, 1 = the shot camera
  gizmoShown: true,     // G toggles this
  insetOn: true,        // V toggles the small shot-camera preview (it only shows in Perspective)
  frustumsShown: true,  // F toggles the shot cameras' frustum lines
  uiHidden: false,      // H toggles hiding the panels and gizmo (hideui.js)
  aoOn: true,           // O toggles ambient occlusion (ao.js)
  selectedItem: null,   // what's selected (an outliner entry), or null
}

// Drawing only happens when something may have changed (see the render loop in main.js),
// so the graphics card rests while the view is still. Call this after any visible change.
export const requestRender = () => { state.needsRender = true }

// Any mouse, keyboard or wheel input may change something on screen
for (const type of ['pointerdown', 'pointerup', 'click', 'wheel', 'keydown', 'keyup', 'input', 'resize']) {
  window.addEventListener(type, requestRender, { capture: true, passive: true })
}
// Mouse moves only matter while a button is held (dragging); gizmo hover is handled by the gizmo
window.addEventListener('pointermove', (e) => { if (e.buttons) requestRender() }, { capture: true, passive: true })

// Each model file is downloaded once; every copy after that reuses its meshes and materials.
// addModel(file, parent) puts a copy inside parent once it has loaded.
// With recenter, the copy is shifted so it stands on the floor, centred on parent's origin
// (for model files whose own origin is somewhere else).
const modelCache = new Map()
function loadModel(file) {
  if (!modelCache.has(file)) modelCache.set(file, loader.loadAsync(file))
  return modelCache.get(file)
}
export function addModel(file, parent, { recenter = false } = {}) {
  loadModel(file).then(
    (gltf) => {
      const model = cloneModel(gltf.scene)
      if (recenter) {
        const box = new THREE.Box3().setFromObject(model)
        const center = box.getCenter(new THREE.Vector3())
        model.position.sub(new THREE.Vector3(center.x, box.min.y, center.z))
      }
      parent.add(model)
      requestRender()
    },
    (error) => console.error(`Could not load ${file}:`, error)
  )
}

// Blender-style names: Car, Car.001, Car.002 ...
const nameCounts = {}
export function nextName(base) {
  const n = (nameCounts[base] = (nameCounts[base] || 0) + 1)
  return n === 1 ? base : `${base}.${String(n - 1).padStart(3, '0')}`
}

// Makes one camera with its own mouse controls (drag to orbit, scroll to zoom)
export function makeCamera() {
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 100)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true

  // Sensitivity (default for each speed is 1: lower = slower)
  controls.rotateSpeed = 0.5     // dragging to orbit
  controls.zoomSpeed = 0.8       // scroll wheel
  controls.panSpeed = 0.5        // right-drag to move sideways
  controls.dampingFactor = 0.05  // smaller = longer, smoother glide after letting go

  // Limits (uncomment to use)
  // controls.minDistance = 1                 // how close you can zoom in
  // controls.maxDistance = 20                // how far you can zoom out
  // controls.maxPolarAngle = Math.PI / 2     // stop the camera going below the floor

  return { camera, controls }
}

// Shot cameras (Cam A, Cam B ...): each has its own orbit controls, roll and lens.
// The last one you selected is the "shot camera": it's the one you look through with the
// second view button / key 2, and the one the lens panel, Transform panel and preview show.
//   cc = { camera, controls, body, frustum (lines), roll (radians), focal (mm), sensor (an id from SENSORS), item (its outliner entry) }
// See cameras.js.
export const cineCams = []

// views[0] is Perspective (the working view), views[1] is the current shot camera
export const views = [makeCamera(), null]

// Transform gizmo: move and rotate the selected object while looking through Perspective.
// Click an object to select it (a camera, car or stand-in); click empty space to deselect.
// W = move, E = rotate, Q = toggle world / local axes, G = show / hide the gizmo
export const gizmo = new TransformControls(views[0].camera, renderer.domElement)
gizmo.setSize(0.8)
gizmo.addEventListener('change', requestRender)   // hover highlight, dragging
export const gizmoHelper = gizmo.getHelper()
scene.add(gizmoHelper)

// Stop Perspective orbiting while you drag the gizmo
gizmo.addEventListener('dragging-changed', (e) => {
  views[0].controls.enabled = !e.value && state.active === 0
})
