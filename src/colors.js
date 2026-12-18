// Colours for cameras and objects: used on the floorplan and for the cameras' frustum lines.

// These cameras always have these colours
const CAMERA_COLORS = { 'Cam A': '#e0201b', 'Cam B': '#1769e0', 'Cam C': '#f5c400' }

// Cam D onwards take these in order; on the floorplan, other objects take the ones left over.
// After these run out, more are made up. None are close to red, blue or yellow, so they can't
// be mistaken for Cam A, B or C.
const COLORS = ['#14804a', '#7a3fb0', '#0b7f8c', '#c2258b', '#8a5a2b', '#4a5560', '#e07a1f', '#5fa83a']

export function listColor(i) {
  if (COLORS[i]) return COLORS[i]
  const turn = (i * 73) % 190
  return `hsl(${turn < 110 ? 80 + turn : 145 + turn}, 60%, 38%)`   // greens and purples
}

// A camera's colour, from its name (Cam A ... Cam Z, then Cam 27, Cam 28 ...)
export function cameraColor(name) {
  if (CAMERA_COLORS[name]) return CAMERA_COLORS[name]
  const id = name.replace('Cam ', '')
  const number = Number(id) || id.charCodeAt(0) - 64   // Cam D is 4
  return listColor(number - 4)
}
