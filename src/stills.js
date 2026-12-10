// --- Stills: a PNG of the shot camera's view, framed exactly as the preview shows it ---
// STILL_WIDTH is the picture's width in pixels; it's 16:9, so 1920 gives 1920 x 1080.
// In Chrome / Edge stills go to a folder you pick once (the folder button changes it);
// other browsers download them to the usual Downloads folder.
import * as THREE from 'three'
import { renderer, scene, views, cineCams, gizmoHelper, requestRender } from './core.js'
import { SHOT_ASPECT } from './cameras.js'
import { focalPanel } from './panels.js'

const STILL_WIDTH = 1920
const canPickFolder = 'showDirectoryPicker' in window
let stillFolder = null   // the picked folder, kept until the page is reloaded
let stillStatus = null   // the note under the buttons (made by initStills)

let stillStatusTimer = null
function showStillStatus(text) {
  stillStatus.textContent = text
  clearTimeout(stillStatusTimer)
  stillStatusTimer = setTimeout(() => { stillStatus.textContent = '' }, 8000)
}

async function pickStillFolder() {
  stillFolder = await window.showDirectoryPicker({ id: 'stills', mode: 'readwrite' })
  showStillStatus(`Saving to: ${stillFolder.name}`)
}

// Writes the lens and the camera's height above the floor in the bottom-left corner of a still
function labelStill(ctx, cc, width, height) {
  const lift = cc.camera.getWorldPosition(new THREE.Vector3()).y   // three's Y is Blender's Z (up)
  const text = `${cc.focal} mm   ·   Height ${lift.toFixed(2)} m`
  const size = Math.round(height * 0.03)   // about 32 px on a 1080 still
  const pad = Math.round(size * 0.5)
  const margin = Math.round(size * 0.8)
  ctx.font = `600 ${size}px system-ui, sans-serif`
  ctx.textBaseline = 'middle'
  const boxWidth = ctx.measureText(text).width + pad * 2
  const boxHeight = size + pad * 2
  const y = height - margin - boxHeight
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)'
  ctx.beginPath()
  ctx.roundRect(margin, y, boxWidth, boxHeight, pad * 0.6)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.fillText(text, margin + pad, y + boxHeight / 2)
}

// Draws the shot camera's view at STILL_WIDTH, adds the label, and returns it as a PNG blob
function renderStill() {
  const cc = views[1]
  const width = STILL_WIDTH
  const height = Math.round(width / SHOT_ASPECT)
  const pixelRatio = renderer.getPixelRatio()
  renderer.setPixelRatio(1)
  renderer.setSize(width, height, false)   // false: leave the page layout alone
  renderer.setViewport(0, 0, width, height)
  renderer.setScissor(0, 0, width, height)
  for (const other of cineCams) other.body.visible = other !== cc
  gizmoHelper.visible = false
  renderer.render(scene, cc.camera)
  // Copy the picture straight away, before the canvas is cleared, then label it
  const still = document.createElement('canvas')
  still.width = width
  still.height = height
  const ctx = still.getContext('2d')
  ctx.drawImage(renderer.domElement, 0, 0, width, height, 0, 0, width, height)
  labelStill(ctx, cc, width, height)
  const dataUrl = still.toDataURL('image/png')
  renderer.setPixelRatio(pixelRatio)
  renderer.setSize(window.innerWidth, window.innerHeight)
  requestRender()   // put the normal view back
  const bytes = Uint8Array.from(atob(dataUrl.split(',')[1]), (ch) => ch.charCodeAt(0))
  return new Blob([bytes], { type: 'image/png' })
}

// e.g. CineCam.001_35mm_2026-12-07_14-05-09.png
function stillFileName() {
  const d = new Date()
  const two = (n) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`
  return `${views[1].camera.name}_${views[1].focal}mm_${stamp}.png`
}

// Hands the picture to the browser as a download. The link has to stay valid while a
// "Save as" box may be open, so the last one is only released when the next still is saved.
let lastStillUrl = null
function downloadStill(blob, name) {
  if (lastStillUrl) URL.revokeObjectURL(lastStillUrl)
  lastStillUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = lastStillUrl
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
}

async function writeStillToFolder(blob, name) {
  if (!stillFolder) await pickStillFolder()
  if (await stillFolder.queryPermission({ mode: 'readwrite' }) !== 'granted' &&
      await stillFolder.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('no permission to write to that folder')
  const file = await stillFolder.getFileHandle(name, { create: true })
  const out = await file.createWritable()
  await out.write(blob)
  await out.close()
}

// Save still button and the S key
export async function saveStill() {
  const blob = renderStill()
  const name = stillFileName()
  if (canPickFolder) {
    try {
      await writeStillToFolder(blob, name)
      showStillStatus(`Saved ${stillFolder.name}/${name}`)
      return
    } catch (err) {
      if (err.name === 'AbortError') { showStillStatus('Not saved'); return }   // picker cancelled
      // Couldn't write there: say why, forget that folder, and download it instead
      console.error('Save still:', err)
      stillFolder = null
      downloadStill(blob, name)
      showStillStatus(`Couldn't save to the folder (${err.message}), so it was downloaded instead: ${name}`)
      return
    }
  }
  downloadStill(blob, name)
  showStillStatus(`Downloaded ${name}`)
}

// Adds the Save still and folder buttons to the bottom of the lens panel
export function initStills() {
  const tools = document.createElement('div')
  tools.className = 'still-tools'
  tools.innerHTML = `
    <button type="button" class="still-save" title="Save a picture of the shot camera's view (S)">Save still</button>
    <button type="button" class="still-folder" title="Choose the folder stills are saved to" hidden>
      <svg viewBox="0 0 16 16" width="13" height="13"><path d="M1.5 3.5h4.5l1.5 1.5h7v8h-13z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>
    </button>`
  stillStatus = document.createElement('div')
  stillStatus.className = 'still-status'
  focalPanel.append(tools, stillStatus)

  const folderButton = tools.querySelector('.still-folder')
  folderButton.hidden = !canPickFolder
  tools.querySelector('.still-save').addEventListener('click', () => saveStill())
  folderButton.addEventListener('click', () => pickStillFolder().catch(() => {}))
}
