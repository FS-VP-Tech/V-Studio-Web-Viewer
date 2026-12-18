// Where saved scenes are kept: this browser's localStorage, separately for each web address
// (scenes saved on localhost don't appear on the live site, or in another browser).
// Used by the viewer (scenes.js) and the homepage (home.js), so it doesn't import either.
import { PRESETS } from './presets.js'

const STORAGE_KEY = 'vstudio-scenes'

// A list of { name, saved (date), shot, cameras, props }
export function readScenes() {
  try {
    const list = JSON.parse(localStorage.getItem(STORAGE_KEY))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}
export const writeScenes = (list) => localStorage.setItem(STORAGE_KEY, JSON.stringify(list))

// e.g. "2 cameras · 5 objects"
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
export const sceneSummary = (scene) => `${count(scene.cameras.length, 'camera')} · ${count(scene.props.length, 'object')}`

// The homepage opens a scene with a link like viewer.html#scene=Test1, or #preset=... for a preset
export const sceneLink = (scene) => `viewer.html#scene=${encodeURIComponent(scene.name)}`
export const presetLink = (preset) => `viewer.html#preset=${encodeURIComponent(preset.name)}`

// ... and this is what the viewer was opened with: { name, scene } (scene is undefined if it
// no longer exists), or null if it was opened normally
export function linkedScene() {
  const link = new URLSearchParams(location.hash.slice(1).replaceAll('+', '%2B'))
  for (const [kind, scenes] of [['preset', PRESETS], ['scene', readScenes()]]) {
    const name = link.get(kind)
    if (name !== null) return { name, scene: scenes.find((scene) => scene.name === name) }
  }
  return null
}
