// Preset scenes: listed on the homepage for everyone, in every browser, because they're part
// of the site's code (people's own saves are kept in their browser: see storage.js).
// Same layout as a saved scene. Positions are in three.js axes (metres, Y up), roll is in
// radians and focal in mm. sensor is an id from
// SENSORS in cameras.js. target is the point the camera looks at and orbits around.
// Each type is a model from PROP_TYPES in props.js.
export const PRESETS = [
  {
    name: 'Three Camera Interview',
    shot: 'Cam A',
    cameras: [
      { name: 'Cam A', position: [-0.1743, 1, -0.101], target: [2.8257, 1, -0.101], roll: 0, focal: 28, sensor: 's35' },
      { name: 'Cam B', position: [1.6977, 1, 2.6771], target: [3.1019, 1, 0.0261], roll: 0, focal: 60, sensor: 's35' },
      { name: 'Cam C', position: [1.8608, 0.9649, -2.3711], target: [3.4033, 1.0432, 0.2007], roll: -0.0212, focal: 68, sensor: 's35' },
    ],
    props: [
      { type: 'chairSitIn', name: 'Chair Sit-in 1', position: [3.3379, 0, -1.1601], quaternion: [0, 0.340599, 0, 0.940209] },
      { type: 'chairSitIn2', name: 'Chair Sit-in 2', position: [3.9645, 0, -0.5661], quaternion: [0, 0.351712, 0, 0.936108] },
      { type: 'chairSitIn4', name: 'Chair Sit-in 4', position: [3.7736, 0, 1.0229], quaternion: [0, -0.249535, 0, 0.968366] },
    ],
  },
]
