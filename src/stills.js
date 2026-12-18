// --- Stills: a PNG of the shot camera's view, framed exactly as the preview shows it ---
// STILL_WIDTH is the picture's width in pixels; it's 16:9, so 1920 gives 1920 x 1080.
// In Chrome / Edge stills go to a folder you pick once (the folder button changes it);
// other browsers download them to the usual Downloads folder.
import { renderer, views, cineCams, gizmoHelper, requestRender } from './core.js'
import { SHOT_ASPECT, describeCamera } from './cameras.js'
import { renderView } from './ao.js'
import { focalPanel } from './panels.js'
import { saveFloorplan } from './floorplan.js'

const STILL_WIDTH = 1920
const canPickFolder = 'showDirectoryPicker' in window
let stillFolder = null   // the picked folder, kept until the page is reloaded
let stillStatus = null   // the note under the buttons (made by initStills)

let stillStatusTimer = null
export function showStillStatus(text) {
  stillStatus.textContent = text
  clearTimeout(stillStatusTimer)
  stillStatusTimer = setTimeout(() => { stillStatus.textContent = '' }, 8000)
}

async function pickStillFolder() {
  stillFolder = await window.showDirectoryPicker({ id: 'stills', mode: 'readwrite' })
  showStillStatus(`Saving to: ${stillFolder.name}`)
}

// Writes the lens, sensor and the camera's height above the floor in the bottom-left corner of a still
function labelStill(ctx, cc, width, height) {
  const text = describeCamera(cc, '   ')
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
  for (const other of cineCams) other.body.visible = other !== cc
  gizmoHelper.visible = false
  renderView(cc.camera, { x: 0, y: 0, width, height }, 'still')
  // Copy the picture straight away, before the canvas is cleared, then label it
  const still = document.createElement('canvas')
  still.width = width
  still.height = height
  const ctx = still.getContext('2d')
  ctx.drawImage(renderer.domElement, 0, 0, width, height, 0, 0, width, height)
  labelStill(ctx, cc, width, height)
  const blob = canvasToPng(still)
  renderer.setPixelRatio(pixelRatio)
  renderer.setSize(window.innerWidth, window.innerHeight)
  requestRender()   // put the normal view back
  return blob
}

export function canvasToPng(canvas) {
  const bytes = Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), (ch) => ch.charCodeAt(0))
  return new Blob([bytes], { type: 'image/png' })
}

// e.g. 2026-12-07_14-05-09
export function timeStamp() {
  const d = new Date()
  const two = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`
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

// Makes sure there's a folder we may save to, asking for one if need be. This comes before
// making the picture: browsers only allow the question straight after a click or key press.
async function readyStillFolder() {
  if (!stillFolder) await pickStillFolder()
  if (await stillFolder.queryPermission({ mode: 'readwrite' }) !== 'granted' &&
      await stillFolder.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('no permission to write to that folder')
}

async function writeStillToFolder(blob, name) {
  const file = await stillFolder.getFileHandle(name, { create: true })
  const out = await file.createWritable()
  await out.write(blob)
  await out.close()
}

// Saves a picture (a still or the floorplan) to the folder, or as a download. makePicture returns it.
export async function savePicture(name, makePicture) {
  let folderError = null
  if (canPickFolder) {
    try {
      await readyStillFolder()
    } catch (err) {
      if (err.name === 'AbortError') { showStillStatus('Not saved'); return }   // picker cancelled
      folderError = err
    }
  }
  const blob = await makePicture()
  if (canPickFolder && !folderError) {
    try {
      await writeStillToFolder(blob, name)
      showStillStatus(`Saved ${stillFolder.name}/${name}`)
      return
    } catch (err) {
      folderError = err
    }
  }
  downloadStill(blob, name)
  if (folderError) {
    // Couldn't write there: say why, and forget that folder
    console.error('Save picture:', folderError)
    stillFolder = null
    showStillStatus(`Couldn't save to the folder (${folderError.message}), so it was downloaded instead: ${name}`)
  } else {
    showStillStatus(`Downloaded ${name}`)
  }
}

// Save still button and the S key
// e.g. Cam A_35mm_2026-12-07_14-05-09.png
export function saveStill() {
  return savePicture(`${views[1].camera.name}_${views[1].focal}mm_${timeStamp()}.png`, renderStill)
}

// Adds the Save still, Save floorplan and folder buttons to the bottom of the lens panel
export function initStills() {
  const tools = document.createElement('div')
  tools.className = 'still-tools'
  tools.innerHTML = `
    <button type="button" class="still-save" title="Save a picture of the shot camera's view (S)">Save still</button>
    <button type="button" class="still-folder" title="Choose the folder pictures are saved to" hidden>
      <svg viewBox="0 0 16 16" width="13" height="13"><path d="M1.5 3.5h4.5l1.5 1.5h7v8h-13z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>
    </button>`
  const planTools = document.createElement('div')
  planTools.className = 'still-tools'
  planTools.innerHTML = '<button type="button" class="still-save" title="Save the studio floorplan with the cameras, people and props on it">Save floorplan</button>'
  stillStatus = document.createElement('div')
  stillStatus.className = 'still-status'
  focalPanel.append(tools, planTools, stillStatus)

  const folderButton = tools.querySelector('.still-folder')
  folderButton.hidden = !canPickFolder
  tools.querySelector('.still-save').addEventListener('click', () => saveStill())
  planTools.querySelector('button').addEventListener('click', () => saveFloorplan())
  folderButton.addEventListener('click', () => pickStillFolder().catch(() => {}))
}
