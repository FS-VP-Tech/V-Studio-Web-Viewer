// Props: models you can add (+ in the outliner), select and move with the gizmo
import * as THREE from 'three'
import { scene, addModel, nextName } from './core.js'
import { setFromBlenderLocation } from './blender.js'

// category: which heading of the + menu it is listed under (see ADD_MENU_CATEGORIES).
// addAt (optional): where the + menu puts a new one, in Blender axes (metres).
// Without it, new ones go at NEW_PROP_LOCATION.
// recenter (optional): for a model file whose origin isn't at its base, stand it on the floor
// centred on its own position.
export const PROP_TYPES = {
  wildWall: { name: 'Wild Wall', icon: 'wall', file: 'WildWall_5x7.glb', category: 'studio', recenter: true },   // its origin is 35 m off in the file
  standIn: { name: 'Stand-in', icon: 'person', file: 'StandIn_1.glb', category: 'standing' },
  chairSitIn: { name: 'Chair Sit-in 1', icon: 'personSitting', file: 'Chair_SitIn_1.glb', category: 'sitting' },   // chair with a seated stand-in
  chairSitIn2: { name: 'Chair Sit-in 2', icon: 'personSitting', file: 'Chair_SitIn_2.glb', category: 'sitting' },
  chairSitIn3: { name: 'Chair Sit-in 3', icon: 'personSitting', file: 'Chair_SitIn_3.glb', category: 'sitting' },
  chairSitIn4: { name: 'Chair Sit-in 4', icon: 'personSitting', file: 'Chair_SitIn_4.glb', category: 'sitting' },
  car: { name: 'Car', icon: 'car', file: 'CarModel_2.glb', category: 'props' },
}

// The + menu's headings, in order. Studio also lists Add Camera (outliner.js).
export const ADD_MENU_CATEGORIES = [
  { id: 'studio', name: 'Studio' },
  { id: 'standing', name: 'Standing People' },
  { id: 'sitting', name: 'Sitting People' },
  { id: 'props', name: 'Props' },
]

// Where the + menu puts a new prop without its own addAt (Blender axes, metres)
export const NEW_PROP_LOCATION = [3.6, 0, 0]

// What's in the scene at the start. Positions are in Blender axes (metres, Z up).
// The models have their origin at floor level, so Z 0 puts them on the floor.
// rotationZ turns them, in degrees.
const START_PROPS = [
  { type: 'chairSitIn', location: [3.213, 1.262, 0], rotationZ: 35.8 },
  { type: 'chairSitIn2', location: [3.921, 0.563, 0], rotationZ: 40 },
  { type: 'chairSitIn4', location: [3.628, -1.149, 0], rotationZ: -28.9 },
]

// Every prop sits in this group
export const props = new THREE.Group()
scene.add(props)

// The next name nothing in the scene is using (Car, Car.001, Car.002 ...)
function freeName(base) {
  let name
  do name = nextName(base)
  while (props.children.some((holder) => holder.name === name))
  return name
}

// Makes a new prop at the origin and puts it in the scene. It takes the next free name
// unless it's given one (loading a saved scene).
export function createProp(type, name = freeName(PROP_TYPES[type].name)) {
  const { icon, file, recenter } = PROP_TYPES[type]
  const holder = new THREE.Group()   // the gizmo moves this; the model sits inside it
  holder.name = name
  holder.userData.type = type        // for saving the scene (scenes.js)
  holder.userData.icon = icon        // outliner icon
  props.add(holder)
  addModel(file, holder, { recenter })
  return holder
}

// A prop's outliner entry: what it's called, and what the gizmo should hold
export const propItem = (holder) => ({ name: holder.name, icon: holder.userData.icon, hitTarget: holder, gizmoTarget: holder, isProp: true })

export function addStartProps() {
  for (const { type, location, rotationZ } of START_PROPS) {
    const holder = createProp(type)
    setFromBlenderLocation(holder.position, location)
    holder.rotation.y = THREE.MathUtils.degToRad(rotationZ)
  }
}
