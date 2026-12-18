// Boxes on the LED wall showing what each shot camera sees of it: its 16:9 frame, projected
// onto the wall in the camera's colour (an outline, with a light tint inside). Where the box
// runs off the edge of the wall, the camera sees past the wall.
// They're drawn along with the frustum lines: in Perspective only, and F shows / hides both.
import * as THREE from 'three'
import { scene, views, cineCams } from './core.js'
import { cameraColor } from './colors.js'

const LED_WALL_MATERIAL = 'Screen_Grid_Web'   // the wall is the part of the room model with this material
const LINE_WIDTH = 3       // outline, in screen pixels
const TINT = 0.18          // how strong the colour inside the box is (0 = outline only)
const FAINT = 0.6          // cameras other than the shot camera are drawn this strongly

const boxes = new THREE.Group()
scene.add(boxes)
let wall = null

// Finds the LED wall once the room has loaded
export function findLedWall(room) {
  room.updateMatrixWorld(true)
  room.traverse((o) => { if (o.isMesh && o.material.name === LED_WALL_MATERIAL) wall = o })
  if (!wall) console.warn(`No LED wall found: nothing in the room uses the material ${LED_WALL_MATERIAL}`)
  // The wall glows brighter than white, which would wash the boxes' colours out. Cap it at
  // white (it looks the same on screen).
  else wall.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',
      '#include <opaque_fragment>\n  gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(1.0));')
  }
}

// A see-through copy of the wall that only colours in the part inside one camera's frame
function makeBox(cc) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      color: { value: new THREE.Color(cameraColor(cc.camera.name)) },
      toFrame: { value: new THREE.Matrix4() },   // world position -> place in the camera's frame
      strength: { value: 1 },
      pixelRatio: { value: 1 },
    },
    vertexShader: `
      uniform mat4 toFrame;
      varying vec4 vFrame;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vFrame = toFrame * world;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      uniform vec3 color;
      uniform float strength;
      uniform float pixelRatio;
      varying vec4 vFrame;
      void main() {
        vec2 p = vFrame.xy / vFrame.w;              // -1 to 1 across the frame
        vec2 inside = (1.0 - abs(p)) / fwidth(p);   // distance in from the edges, in pixels
        float edge = min(inside.x, inside.y);
        if (vFrame.w <= 0.0 || edge < 0.0) discard; // behind the camera, or outside its frame
        float line = 1.0 - smoothstep(-0.5, 0.5, edge - ${LINE_WIDTH.toFixed(1)} * pixelRatio);
        gl_FragColor = vec4(color, mix(${TINT.toFixed(2)}, 1.0, line) * strength);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,   // sits just in front of the wall, so the two don't flicker
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  })
  const box = new THREE.Mesh(wall.geometry, material)
  box.matrixAutoUpdate = false
  box.matrix.copy(wall.matrixWorld)
  boxes.add(box)
  return box
}

// Called before each view is drawn (renderView in ao.js): fits the boxes to the cameras, or hides them
export function updateWallBoxes(show, pixelRatio) {
  boxes.visible = show && !!wall
  if (!boxes.visible) return
  for (const box of boxes.children) box.visible = false   // deleted cameras' boxes stay hidden
  for (const cc of cineCams) {
    cc.wallBox ??= makeBox(cc)
    cc.wallBox.visible = true
    cc.camera.updateWorldMatrix(true, false)
    const { toFrame, strength, pixelRatio: ratio } = cc.wallBox.material.uniforms
    toFrame.value.multiplyMatrices(cc.camera.projectionMatrix, cc.camera.matrixWorldInverse)
    strength.value = cc === views[1] ? 1 : FAINT
    ratio.value = pixelRatio
  }
}
