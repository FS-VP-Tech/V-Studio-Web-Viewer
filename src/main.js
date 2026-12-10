// Studio Viewer: sets everything up, loads the room, and runs the keyboard shortcuts and
// the render loop. The rest lives in its own files:
//   core.js      renderer, scene, cameras list, gizmo and shared state
//   blender.js   Blender <-> three.js axes, locations and rotations
//   cameras.js   shot cameras, lens, view switching, the preview window
//   props.js     the models you can add (cars, stand-ins ...)
//   outliner.js  the Scene list, selecting, the + menu and Delete
//   history.js   undo / redo
//   panels.js    lens and Transform panels
//   stills.js    Save still
import * as THREE from 'three'
import './style.css'
import { loader, renderer, scene, state, views, cineCams, gizmo, gizmoHelper, requestRender } from './core.js'
import { getCameraTransform, placeCamera } from './blender.js'
import { clip, initCameras, resetCam, setView, inset, insetRect, placeInset, shotRect, FRUSTUM_COLOR, FRUSTUM_SHOT_COLOR } from './cameras.js'
import { addStartProps } from './props.js'
import { initOutliner, deleteSelected } from './outliner.js'
import { initHistory, undo, redo, recordChange, rollKeyPressed, finishCineCamSettling } from './history.js'
import { initPanels, updateTransformPanels } from './panels.js'
import { initStills, saveStill } from './stills.js'

// Lights
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2))
const sun = new THREE.DirectionalLight(0xffffff, 2)
scene.add(sun)

// Build the page, in this order
initCameras()     // preview window, view buttons, first CineCam
addStartProps()   // the car and stand-in the scene starts with
initOutliner()    // key hints, Scene list (selects the first camera)
initHistory()     // undo for gizmo drags
initPanels()      // lens and Transform panels
initStills()      // Save still buttons in the lens panel

// Load the room model from public/VStudio_Model_V2.glb
loader.load(
  'VStudio_Model_V2.glb',
  (gltf) => {
    const room = gltf.scene
    scene.add(room)

    // Measure the model so the cameras suit it, whatever its size or position
    const box = new THREE.Box3().setFromObject(room)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const radius = size.length() / 2

    clip.near = radius / 100
    clip.far = radius * 100
    for (const { camera } of [views[0], ...cineCams]) {
      camera.near = clip.near
      camera.far = clip.far
      camera.updateProjectionMatrix()
    }

    // Perspective start, in Blender axes: location in metres, rotation in degrees.
    // It orbits around a point straight ahead, as far away as the middle of the room.
    placeCamera(views[0].camera, { location: [-4, 0, 2], rotation: [80, 0, -90] })
    const perspForward = new THREE.Vector3(0, 0, -1).applyQuaternion(views[0].camera.quaternion)
    const perspOrbitDistance = Math.max(1, views[0].camera.position.distanceTo(center))
    views[0].controls.target.copy(views[0].camera.position).addScaledVector(perspForward, perspOrbitDistance)

    // First camera (CineCam) starts at CAMERA_START (cameras.js)
    resetCam(cineCams[0])

    for (const { controls } of [views[0], ...cineCams]) controls.update()

    // Shine the main light down onto the model from above one corner
    sun.position.copy(center).add(new THREE.Vector3(radius, radius * 2, radius * 0.5))
    sun.target.position.copy(center)
    scene.add(sun.target)
    requestRender()
  },
  undefined,
  (error) => console.error('Could not load VStudio_Model_V2.glb:', error)
)

// Keep things sized correctly when the window changes
window.addEventListener('resize', () => {
  views[0].camera.aspect = window.innerWidth / window.innerHeight
  views[0].camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
  placeInset()
})

window.addEventListener('keydown', (e) => {
  // Undo / redo: Ctrl+Z, and Ctrl+Y or Ctrl+Shift+Z (Cmd on a Mac)
  if (e.ctrlKey || e.metaKey) {
    const k = e.key.toLowerCase()
    if (k === 'z' || k === 'y') {
      e.preventDefault()
      if (k === 'y' || e.shiftKey) redo()
      else undo()
    }
    return   // leave other Ctrl shortcuts to the browser
  }

  // Delete removes the selected object (not while typing in a box)
  if (e.key === 'Delete' && !e.target.closest?.('input, textarea')) deleteSelected()

  // 1 / 2 switch camera
  if (e.key === '1') setView(0)
  if (e.key === '2') setView(1)

  // V shows / hides the small window
  if ((e.key === 'v' || e.key === 'V') && state.active === 0) {
    state.insetOn = !state.insetOn
    setView(state.active)
  }

  // Gizmo keys
  const key = e.key.toLowerCase()
  if (key === 'w') gizmo.setMode('translate')
  if (key === 'e') gizmo.setMode('rotate')
  if (key === 'q') gizmo.setSpace(gizmo.space === 'local' ? 'world' : 'local')
  if (key === 'g') {
    state.gizmoShown = !state.gizmoShown
    gizmo.enabled = state.gizmoShown && state.active === 0
  }

  // F shows / hides the cameras' frustum lines
  if (key === 'f') {
    state.frustumsShown = !state.frustumsShown
    for (const cc of cineCams) cc.frustum.visible = state.frustumsShown
  }

  // Shot camera roll: [ and ] tilt it 2° (hold Shift for 10°), R levels it again
  const rollStep = THREE.MathUtils.degToRad(e.shiftKey ? 10 : 2)
  if (e.code === 'BracketLeft' || e.key === '[' || e.key === '{') rollKeyPressed(() => { views[1].roll += rollStep })
  if (e.code === 'BracketRight' || e.key === ']' || e.key === '}') rollKeyPressed(() => { views[1].roll -= rollStep })
  if (key === 'r') recordChange(views[1].item, () => { views[1].roll = 0 })

  // S saves a still of the shot camera (not while typing in a box)
  if (key === 's' && !e.target.closest?.('input, textarea')) saveStill()

  // P prints Perspective's and the shot camera's current views as lines you can paste over
  // the Perspective start line (room-loading code above) and CAMERA_START in cameras.js
  // (rotation includes roll)
  if (key === 'p') {
    const fmt = (values, decimals) => values.map((n) => { const v = +n.toFixed(decimals); return v === 0 ? 0 : v }).join(', ')
    const transform = (cam) => {
      const { location, rotation } = getCameraTransform(cam)
      return `{ location: [${fmt(location, 3)}], rotation: [${fmt(rotation, 1)}] }`
    }
    console.log(
      `// Perspective start\nplaceCamera(views[0].camera, ${transform(views[0].camera)})\n` +
      `// ${views[1].camera.name}\nconst CAMERA_START = ${transform(views[1].camera).replace(' }', `, focal: ${views[1].focal} }`)}`
    )
  }
})

// Render loop: active camera fills the window; in Perspective, the shot camera also draws
// into the small window
renderer.setScissorTest(true)
renderer.setAnimationLoop(() => {
  // update() reports true while a camera is moving (including its glide after you let go)
  if (views[0].controls.update()) state.needsRender = true
  for (const cc of cineCams) {
    if (cc.controls.update()) state.needsRender = true
    cc.camera.rotateZ(cc.roll)   // the orbit controls keep it level, so add its roll back on
  }
  finishCineCamSettling()
  if (!state.needsRender) return   // nothing changed: skip drawing this frame
  state.needsRender = false
  updateTransformPanels()

  const w = window.innerWidth
  const h = window.innerHeight
  renderer.setViewport(0, 0, w, h)
  renderer.setScissor(0, 0, w, h)
  if (state.active === 1) {
    // Shot camera: clear the whole window to black, then draw its 16:9 frame in the middle
    renderer.clear()
    const r = shotRect()
    renderer.setViewport(r.x, r.y, r.width, r.height)
    renderer.setScissor(r.x, r.y, r.width, r.height)
  }
  // A camera's body, and the gizmo, are hidden whenever we look through that camera
  for (const cc of cineCams) {
    cc.body.visible = !(state.active === 1 && cc === views[1])
    cc.frustum.material.color.setHex(cc === views[1] ? FRUSTUM_SHOT_COLOR : FRUSTUM_COLOR)
  }
  gizmoHelper.visible = state.gizmoShown && !!gizmo.object && state.active !== 1
  renderer.render(scene, views[state.active].camera)

  // Small shot-camera preview (only shown while in Perspective)
  if (!inset.hidden) {
    const r = insetRect()
    renderer.setViewport(r.x, r.y, r.width, r.height)
    renderer.setScissor(r.x, r.y, r.width, r.height)
    views[1].body.visible = false
    gizmoHelper.visible = false
    renderer.render(scene, views[1].camera)
  }
})
