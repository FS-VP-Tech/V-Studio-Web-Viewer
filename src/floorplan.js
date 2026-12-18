// --- Save floorplan: the studio's plan drawing with the cameras, people and props on top ---
// Everything is drawn true to scale, seen from above, and saved as a PNG (A3 at 300 dpi)
// the same way stills are.
import * as THREE from 'three'
import { renderer, scene, state, views, cineCams, gizmoHelper, requestRender } from './core.js'
import { describeCamera } from './cameras.js'
import { cameraColor, listColor } from './colors.js'
import { props } from './props.js'
import { canvasToPng, savePicture, showStillStatus, timeStamp } from './stills.js'

// The drawing (in public/) and how it lines up with the 3D room. The drawing is upside down
// compared with Blender's top view, so Blender's +X points left on it and +Y points down.
// If you replace the drawing, these are the numbers to change.
const PLAN_FILE = 'Film Soho VStudio Floorplan Turntable_REVC.svg'
const PLAN_WIDTH = 4961              // the drawing's own size (the viewBox in the SVG)
const PLAN_HEIGHT = 3508
const PIXELS_PER_METRE = 236.22      // 1:50 on A3 at 300 dpi
const PLAN_ORIGIN = [2450, 1688]     // where the 3D scene's 0, 0 is on the drawing (lined up by the LED wall)

// Camera views carry on past the LED wall and stop at the outside of the studio's walls:
// [left, top, right, bottom] on the drawing
const STUDIO_EDGES = [676, 623, 3634, 2740]

// Colours are in colors.js
const TINT = 0.65                    // how strongly objects are coloured in: 0 = not at all, 1 = flat colour

const KEY_TEXT = 46                  // the key (top right): text height, in pixels
const KEY_ROWS = 6                   // rows before it starts another column

const LETTER_DISC = 44               // camera letters: radius of the disc, in pixels

const OUTLINE = 6                    // outline around each object, in pixels

const toPlan = (p) => [PLAN_ORIGIN[0] - p.x * PIXELS_PER_METRE, PLAN_ORIGIN[1] - p.z * PIXELS_PER_METRE]

// Loads the drawing (once). Its size is written as "100%", which some browsers can't draw
// into a picture, so it's swapped for the real size first.
let planPromise = null
function loadPlan() {
  planPromise ??= (async () => {
    const response = await fetch(import.meta.env.BASE_URL + encodeURIComponent(PLAN_FILE))
    if (!response.ok) throw new Error(`could not load ${PLAN_FILE}`)
    const svg = (await response.text()).replace('<svg width="100%" height="100%"', `<svg width="${PLAN_WIDTH}" height="${PLAN_HEIGHT}"`)
    const image = new Image()
    image.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    await image.decode()
    return image
  })()
  planPromise.catch(() => { planPromise = null })   // try again next time
  return planPromise
}

// Everything to draw: { name, detail (for the key), color, root (scene object), box (world bounds) }
function planItems() {
  scene.updateMatrixWorld(true)
  const added = props.children.map((holder) => ({
    root: holder,
    name: holder.name,
    box: new THREE.Box3().setFromObject(holder, true),
  }))
  const byName = (a, b) => a.camera.name.localeCompare(b.camera.name, 'en', { numeric: true })
  const cameras = [...cineCams].sort(byName).map((cc) => {
    const box = new THREE.Box3()
    for (const part of cc.body.children) if (part !== cc.frustum) box.expandByObject(part, true)
    return {
      root: cc.camera,
      cc,
      name: cc.camera.name,
      detail: describeCamera(cc, '  '),
      box,
    }
  })
  const items = [...cameras, ...added].filter((item) => !item.box.isEmpty())   // empty: still loading
  // Cameras have their own colours; everything else takes the next one no camera is using
  const taken = cineCams.map((cc) => cameraColor(cc.camera.name))
  let next = 0
  for (const item of items) {
    if (item.cc) { item.color = cameraColor(item.name); continue }
    while (taken.includes(listColor(next))) next++
    item.color = listColor(next++)
  }
  return items
}

// Pictures of each item from straight above, with a see-through background. Each is drawn
// on black and on white: where the two differ is background.
function renderFromAbove(items) {
  const pixelRatio = renderer.getPixelRatio()
  const background = scene.background
  const shown = [...scene.children, ...props.children].map((o) => [o, o.visible])
  const canvas = renderer.domElement
  const pad = 4
  try {
    renderer.setPixelRatio(1)
    gizmoHelper.visible = false
    for (const cc of cineCams) { cc.body.visible = true; cc.frustum.visible = false }

    for (const item of items) {
      // Only this item (and the lights) showing
      for (const [o] of shown) o.visible = o.isLight || o === item.root || (o === props && item.root.parent === props)

      const { min, max } = item.box
      const [left, top] = toPlan(max)
      const [right, bottom] = toPlan(min)
      const x = Math.floor(left) - pad
      const y = Math.floor(top) - pad
      const width = Math.min(Math.ceil(right) + pad - x, 4096)
      const height = Math.min(Math.ceil(bottom) + pad - y, 4096)

      const halfW = width / 2 / PIXELS_PER_METRE
      const halfH = height / 2 / PIXELS_PER_METRE
      const above = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.1, max.y - min.y + 2)
      above.up.set(0, 0, 1)   // turned to match the drawing
      above.position.set(
        (PLAN_ORIGIN[0] - (x + width / 2)) / PIXELS_PER_METRE,
        max.y + 1,
        (PLAN_ORIGIN[1] - (y + height / 2)) / PIXELS_PER_METRE
      )
      above.lookAt(above.position.x, min.y, above.position.z)

      renderer.setSize(width, height, false)
      renderer.setViewport(0, 0, width, height)
      renderer.setScissor(0, 0, width, height)
      const picture = document.createElement('canvas')
      picture.width = width
      picture.height = height
      const ctx = picture.getContext('2d', { willReadFrequently: true })
      const shoot = (color) => {
        scene.background = new THREE.Color(color)
        renderer.render(scene, above)
        ctx.drawImage(canvas, 0, 0)
        return ctx.getImageData(0, 0, width, height)
      }
      const onWhite = shoot(0xffffff).data
      const onBlack = shoot(0x000000)
      const d = onBlack.data
      for (let i = 0; i < d.length; i += 4) {
        const alpha = Math.max(0, 255 - (onWhite[i + 1] - d[i + 1]))
        for (let k = 0; k < 3; k++) d[i + k] = alpha ? Math.min(255, d[i + k] * 255 / alpha) : 0
        d[i + 3] = alpha
      }
      ctx.putImageData(onBlack, 0, 0)
      Object.assign(item, { picture, x, y, width, height })
    }
  } finally {
    // Put the normal view back
    for (const [o, visible] of shown) o.visible = visible
    for (const cc of cineCams) cc.frustum.visible = state.frustumsShown
    scene.background = background
    renderer.setPixelRatio(pixelRatio)
    renderer.setSize(window.innerWidth, window.innerHeight)
    requestRender()
  }
}

// What a camera sees from above, as a see-through wedge (none if it points almost straight up or down)
function drawWedge(ctx, item) {
  const { camera } = item.cc
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion)
  if (Math.hypot(forward.x, forward.z) < 0.2) return
  const half = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect
  const spread = Math.atan(half)
  const heading = Math.atan2(forward.z, forward.x)
  const [x, y] = toPlan(camera.position)
  // toPlan turns everything 180°, so the angle on the drawing is turned too
  const middle = heading + Math.PI
  const [edgeL, edgeT, edgeR, edgeB] = STUDIO_EDGES
  const inside = x > edgeL && x < edgeR && y > edgeT && y < edgeB
  const radius = inside ? 20000 : 3 * PIXELS_PER_METRE   // a camera outside the studio: just 3 m
  const ray = (angle) => [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius]
  const shot = item.cc === views[1]
  ctx.save()
  if (inside) {
    ctx.beginPath()
    ctx.rect(edgeL, edgeT, edgeR - edgeL, edgeB - edgeT)
    ctx.clip()
  }
  ctx.beginPath()
  ctx.moveTo(...ray(middle - spread))
  ctx.lineTo(x, y)
  ctx.lineTo(...ray(middle + spread))
  ctx.globalAlpha = shot ? 0.12 : 0.07
  ctx.fillStyle = item.color
  ctx.fill()
  ctx.globalAlpha = shot ? 1 : 0.75
  ctx.strokeStyle = item.color
  ctx.lineWidth = 4
  ctx.stroke()
  ctx.restore()
}

function drawItem(ctx, item) {
  // A solid copy of its shape, nudged all round, makes the outline
  const shape = document.createElement('canvas')
  shape.width = item.width
  shape.height = item.height
  const s = shape.getContext('2d')
  s.drawImage(item.picture, 0, 0)
  s.globalCompositeOperation = 'source-in'
  s.fillStyle = item.color
  s.fillRect(0, 0, item.width, item.height)
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    ctx.drawImage(shape, item.x + Math.cos(a) * OUTLINE, item.y + Math.sin(a) * OUTLINE)
  }
  ctx.drawImage(shape, item.x, item.y)
  ctx.globalAlpha = item.cc ? 0.1 : 1 - TINT   // cameras are small, so they're nearly solid
  ctx.drawImage(item.picture, item.x, item.y)
  ctx.globalAlpha = 1
}

// The camera's letter (A, B, C ...) in a disc of its colour, just behind the camera
function drawLetter(ctx, item) {
  const { camera } = item.cc
  const back = new THREE.Vector3(0, 0, 1).applyQuaternion(camera.quaternion)
  const level = Math.hypot(back.x, back.z)
  if (level < 0.2) back.set(0, 0, -1)   // pointing straight up or down: below it on the page
  else back.divideScalar(level)
  // Far enough from the middle of the camera to clear its outline
  const distance = (Math.abs(back.x) * item.width + Math.abs(back.z) * item.height) / 2 + LETTER_DISC + 4
  const x = item.x + item.width / 2 - back.x * distance   // the drawing is turned 180°
  const y = item.y + item.height / 2 - back.z * distance
  ctx.beginPath()
  ctx.arc(x, y, LETTER_DISC, 0, Math.PI * 2)
  ctx.fillStyle = item.color
  ctx.fill()
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 5
  ctx.stroke()
  // Dark letter on light colours (Cam C's yellow), white on the rest
  const { r, g, b } = new THREE.Color(item.color)   // linear, so this is true brightness
  ctx.fillStyle = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#1d2430' : '#fff'
  ctx.font = `700 ${LETTER_DISC * 1.25}px "Segoe UI", system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  const letter = item.name.replace('Cam ', '')
  const size = ctx.measureText(letter)
  ctx.fillText(letter, x, y + (size.actualBoundingBoxAscent - size.actualBoundingBoxDescent) / 2)
  ctx.textAlign = 'left'
}

// The key in the top-right corner: each object's colour and name, with the lens and height
// for cameras. A soft white card with a light sheen, and a glossy bead for each colour.
function drawKey(ctx, items) {
  if (!items.length) return
  const margin = 90            // from the edges of the page
  const pad = KEY_TEXT * 1.1   // inside the card
  const row = KEY_TEXT * 1.6
  const bead = KEY_TEXT * 0.4  // radius
  const textStart = bead * 2 + KEY_TEXT * 0.55
  const detailGap = KEY_TEXT * 0.8
  const columnGap = KEY_TEXT * 1.6
  const face = '"Segoe UI Variable", "Segoe UI", system-ui, sans-serif'
  const nameFont = `600 ${KEY_TEXT}px ${face}`
  const detailFont = `400 ${KEY_TEXT * 0.88}px ${face}`
  const widest = (entries, font, text) => {
    ctx.font = font
    return Math.max(...entries.map((item) => ctx.measureText(text(item)).width))
  }

  const columns = []
  for (let i = 0; i < items.length; i += KEY_ROWS) {
    const entries = items.slice(i, i + KEY_ROWS)
    const cameras = entries.filter((item) => item.detail)
    // Camera values line up with each other, just past the longest camera name
    const detailStart = cameras.length ? textStart + widest(cameras, nameFont, (item) => item.name) + detailGap : 0
    const width = Math.max(
      textStart + widest(entries, nameFont, (item) => item.name),
      cameras.length ? detailStart + widest(cameras, detailFont, (item) => item.detail) : 0
    )
    columns.push({ entries, detailStart, width })
  }
  const width = columns.reduce((sum, c) => sum + c.width, 0) + columnGap * (columns.length - 1) + pad * 2
  const height = columns[0].entries.length * row + pad * 1.4
  const left = PLAN_WIDTH - margin - width
  const top = margin
  const radius = KEY_TEXT * 0.9
  const card = () => { ctx.beginPath(); ctx.roundRect(left, top, width, height, radius) }

  ctx.save()
  // Card, with a soft shadow
  const body = ctx.createLinearGradient(0, top, 0, top + height)
  body.addColorStop(0, '#ffffff')
  body.addColorStop(1, '#eceff3')
  ctx.shadowColor = 'rgba(20, 30, 50, 0.22)'
  ctx.shadowBlur = 60
  ctx.shadowOffsetY = 18
  ctx.fillStyle = body
  card()
  ctx.fill()
  ctx.shadowColor = 'transparent'

  // Sheen: a pale sweep across the card, cut off along a gentle curve
  ctx.save()
  card()
  ctx.clip()
  const sheen = ctx.createLinearGradient(left, top, left + width, top + height)
  sheen.addColorStop(0, 'rgba(206, 216, 230, 0.5)')
  sheen.addColorStop(1, 'rgba(206, 216, 230, 0.08)')
  ctx.fillStyle = sheen
  ctx.beginPath()
  ctx.moveTo(left, top + height)
  ctx.quadraticCurveTo(left + width * 0.45, top + height * 0.7, left + width, top + height * 0.15)
  ctx.lineTo(left + width, top + height)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  // Hairline edge
  ctx.strokeStyle = 'rgba(30, 40, 60, 0.14)'
  ctx.lineWidth = 2
  card()
  ctx.stroke()

  ctx.textBaseline = 'middle'
  let x = left + pad
  for (const column of columns) {
    column.entries.forEach((item, i) => {
      const y = top + pad * 0.7 + row * (i + 0.5)
      drawBead(ctx, x + bead, y, bead, item.color)
      ctx.font = nameFont
      ctx.fillStyle = '#1d2430'
      ctx.fillText(item.name, x + textStart, y)
      if (item.detail) {
        ctx.font = detailFont
        ctx.fillStyle = '#6a7484'
        ctx.fillText(item.detail, x + column.detailStart, y)
      }
    })
    x += column.width + columnGap
  }
  ctx.restore()
}

// A round, glossy dot. The middle stays the object's true colour so it's easy to match.
function drawBead(ctx, x, y, radius, color) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
  const gloss = ctx.createLinearGradient(0, y - radius, 0, y + radius * 0.1)
  gloss.addColorStop(0, 'rgba(255, 255, 255, 0.65)')
  gloss.addColorStop(1, 'rgba(255, 255, 255, 0.05)')
  ctx.beginPath()
  ctx.ellipse(x, y - radius * 0.42, radius * 0.7, radius * 0.45, 0, 0, Math.PI * 2)
  ctx.fillStyle = gloss
  ctx.fill()
}

async function renderFloorplan() {
  const plan = await loadPlan()
  const items = planItems()
  renderFromAbove(items)

  const canvas = document.createElement('canvas')
  canvas.width = PLAN_WIDTH
  canvas.height = PLAN_HEIGHT
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, PLAN_WIDTH, PLAN_HEIGHT)
  ctx.drawImage(plan, 0, 0, PLAN_WIDTH, PLAN_HEIGHT)
  for (const item of items) if (item.cc) drawWedge(ctx, item)
  for (const item of [...items].reverse()) drawItem(ctx, item)   // cameras go last, so they're on top
  for (const item of items) if (item.cc) drawLetter(ctx, item)
  drawKey(ctx, items)
  return canvasToPng(canvas)
}

// Save floorplan button
let saving = false
export async function saveFloorplan() {
  if (saving) return
  saving = true
  try {
    await savePicture(`Floorplan_${timeStamp()}.png`, renderFloorplan)
  } catch (err) {
    console.error('Save floorplan:', err)
    showStillStatus(`Couldn't make the floorplan (${err.message})`)
  } finally {
    saving = false
  }
}
