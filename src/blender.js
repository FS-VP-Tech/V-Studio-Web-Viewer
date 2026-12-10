// Blender axes (Z up, metres, XYZ Euler degrees) <-> three.js (Y up)
// Blender (x, y, z) = three (x, -z, y). Blender's "XYZ Euler" is three.js Euler order 'ZYX'.
import * as THREE from 'three'

export const THREE_TO_BLENDER = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)
export const BLENDER_TO_THREE = THREE_TO_BLENDER.clone().invert()
export const toBlenderLocation = (p) => [p.x, -p.z, p.y]
export const setFromBlenderLocation = (p, [x, y, z]) => p.set(x, z, -y)

function toBlenderRotation(q) {   // quaternion (already in Blender axes) -> [x, y, z] degrees
  const e = new THREE.Euler().setFromQuaternion(q, 'ZYX')
  return [e.x, e.y, e.z].map(THREE.MathUtils.radToDeg)
}
function fromBlenderRotation(rotation) {   // [x, y, z] degrees -> quaternion (in Blender axes)
  const [x, y, z] = rotation.map(THREE.MathUtils.degToRad)
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'ZYX'))
}

// --- Transforms in Blender's terms (location in metres, rotation in degrees) ---
// Cameras: a level Blender camera looking forward reads Rotation X 90°, Y 0°, Z 0°, as in Blender.
export function getCameraTransform(cam) {
  return {
    location: toBlenderLocation(cam.position),
    rotation: toBlenderRotation(THREE_TO_BLENDER.clone().multiply(cam.quaternion)),
  }
}
// Puts a camera at a Blender-style location / rotation (without updating its orbit point)
export function placeCamera(cam, { location, rotation }) {
  setFromBlenderLocation(cam.position, location)
  cam.quaternion.copy(BLENDER_TO_THREE).multiply(fromBlenderRotation(rotation))
}

// Models (Car, Stand-in): their own axes are converted from Blender's Z-up as well, so an
// unrotated model reads Rotation 0°, 0°, 0°, as in Blender.
export function getObjectTransform(obj) {
  return {
    location: toBlenderLocation(obj.position),
    rotation: toBlenderRotation(THREE_TO_BLENDER.clone().multiply(obj.quaternion).multiply(BLENDER_TO_THREE)),
  }
}
export function setObjectTransform(obj, { location, rotation }) {
  setFromBlenderLocation(obj.position, location)
  obj.quaternion.copy(BLENDER_TO_THREE).multiply(fromBlenderRotation(rotation)).multiply(THREE_TO_BLENDER)
}
