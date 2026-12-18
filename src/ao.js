// Ambient occlusion: soft shading in corners, under objects and where things meet, which gives
// the scene depth. It's worked out on screen each time a view is drawn (three.js's GTAO).
// O turns it on / off. The gizmo is drawn afterwards, so it isn't shaded.
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { renderer, scene, state, views, cineCams, gizmoHelper } from './core.js'
import { updateWallBoxes } from './wallframes.js'

// How it looks (sizes in metres)
const AO_SETTINGS = {
  radius: 0.1,            // how far out from a corner or contact the shading reaches
  distanceExponent: 1,    // higher = tighter, darker contact shadows
  thickness: 0.1,         // how deep surfaces are assumed to be (lower = no dark halos behind things)
  scale: 1.6,             // higher = darker
  samples: 16,            // quality (more = smoother, slower)
}
const AO_STRENGTH = 1     // 0 = none, 1 = full

// One set of passes per kind of picture ('main', 'inset', 'still'), each kept at its own size
const composers = new Map()
function composerFor(key, camera, width, height) {
  let c = composers.get(key)
  if (!c) {
    const composer = new EffectComposer(renderer)
    const renderPass = new RenderPass(scene, camera)
    const aoPass = new GTAOPass(scene, camera, width, height, undefined, AO_SETTINGS)
    aoPass.blendIntensity = AO_STRENGTH
    composer.addPass(renderPass)
    composer.addPass(aoPass)
    composer.addPass(new OutputPass())
    c = { composer, renderPass, aoPass, width: 0, height: 0, pixelRatio: 0 }
    composers.set(key, c)
  }
  const pixelRatio = renderer.getPixelRatio()
  if (c.width !== width || c.height !== height || c.pixelRatio !== pixelRatio) {
    c.composer.setPixelRatio(pixelRatio)
    c.composer.setSize(width, height)
    Object.assign(c, { width, height, pixelRatio })
  }
  c.renderPass.camera = camera
  c.aoPass.camera = camera
  return c.composer
}

// Draws the scene through camera into rect ({ x, y, width, height }, from the bottom left,
// in page pixels), with ambient occlusion when it's on. The cameras' frustum lines, and their boxes on the LED wall, are only
// drawn in Perspective, never through a shot camera (its view, the preview and stills).
export function renderView(camera, rect, key) {
  renderer.setViewport(rect.x, rect.y, rect.width, rect.height)
  renderer.setScissor(rect.x, rect.y, rect.width, rect.height)
  const showFrustums = state.frustumsShown && camera === views[0].camera
  for (const cc of cineCams) cc.frustum.visible = showFrustums
  updateWallBoxes(showFrustums, renderer.getPixelRatio())
  if (!state.aoOn) {
    renderer.render(scene, camera)
    return
  }
  const gizmoShown = gizmoHelper.visible
  gizmoHelper.visible = false
  composerFor(key, camera, rect.width, rect.height).render()   // ends by drawing into rect
  gizmoHelper.visible = gizmoShown
  if (gizmoShown) {
    renderer.autoClear = false
    renderer.clearDepth()
    renderer.render(gizmoHelper, camera)
    renderer.autoClear = true
  }
}
