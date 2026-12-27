// Draws what people built: villages, harbours, lighthouses, radar stations, turbines, ruins and ships.
// The solid boxes come from shared/places.js and shared/ships.js; everything here stays close to them.
import {
  AdditiveBlending, BatchedMesh, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D,
  PlaneGeometry, Quaternion, ShaderMaterial, UniformsLib, UniformsUtils, Vector3,
} from 'three'
import { mulberry32 } from '../shared/math.js'
import { createCity } from './city.js'
import { BREAKS, BROKEN, fallAngle, FALL_TIME } from '../shared/breakables.js'
import { shipAt } from '../shared/ships.js'
import { Builder } from './builder.js'
import { createDetailMap } from './detailMap.js'

const WHITE = '#f7f9ff', STEEL = '#8e9bb0', DARK = '#3b4358', RED = '#ff5a4a', WOOD = '#a97b50', GLASS = '#5fb6d9'

// Plates, seams and rivets of the jets' texture on flat-coloured geometry, laid on from three sides.
const plates = { value: null }
export function platedMaterial(params) {
  const m = new MeshLambertMaterial({ vertexColors: true, ...params })
  m.onBeforeCompile = (shader) => {
    plates.value ||= createDetailMap(512)
    shader.uniforms.plates = plates
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vOwn, vSide;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOwn = position;\nvSide = abs(normal);')
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform sampler2D plates;\nvarying vec3 vOwn, vSide;\nvoid main() {')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec2 lay = vSide.y > 0.6 ? vOwn.xz : vSide.x > vSide.z ? vOwn.zy : vOwn.xy;
        vec4 plate = texture2D(plates, lay / 11.0);
        diffuseColor.rgb *= mix(plate.b * 1.25, 1.0, smoothstep(500.0, 1100.0, vFogDepth)) * (1.0 - plate.a * 0.12);`)
  }
  return m
}

// Moves what is drawn next: a Builder whose shapes land turned and shifted.
function placed(b, x, y, z, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const at = ([px, py, pz]) => [x + px * c + pz * s, y + py, z + pz * c - px * s]
  return {
    box: (p, size, color, o = {}) => b.box(at(p), size, color, { ...o, rot: [0, yaw + (o.turn ?? 0), 0] }),
    pole: (p, q, r1, r2, color, sides) => b.pole(at(p), at(q), r1, r2, color, sides),
    quad: (p, q, r, t, color) => b.quad(at(p), at(q), at(r), at(t), color),
  }
}

// --- Houses ------------------------------------------------------------------------------------------
const WALLS = ['#fff4dc', '#ffe0c2', '#e9f3ff', '#ffd9d2', '#f3ffd9'], ROOFS = ['#ff6f61', '#e8894a', '#4f8fd9', '#d95f76', '#58b08a']
function house(p, rand) {
  const w = 7 + rand() * 4, d = 6 + rand() * 3, h = rand() < 0.3 ? 8.5 : 5
  const wall = WALLS[Math.floor(rand() * 5)], roof = ROOFS[Math.floor(rand() * 5)]
  p.box([0, h / 2 - 1.5, 0], [w, h + 3, d], wall)
  // Gable roof.
  const e = 0.9, t = h + 3 + rand() * 1.4, a = w / 2 + e, c = d / 2 + e
  p.quad([-a, h - 0.2, c], [a, h - 0.2, c], [a, t, 0], [-a, t, 0], roof)
  p.quad([a, h - 0.2, -c], [-a, h - 0.2, -c], [-a, t, 0], [a, t, 0], roof)
  p.quad([-a + e, h, d / 2], [-a + e, h, -d / 2], [-a + e, t - 0.4, 0], [-a + e, t - 0.4, 0], wall)
  p.quad([a - e, h, -d / 2], [a - e, h, d / 2], [a - e, t - 0.4, 0], [a - e, t - 0.4, 0], wall)
  p.box([0, 1.2, d / 2 + 0.05], [1.5, 2.6, 0.2], '#7a5236')
  for (const x of [-w * 0.3, w * 0.3]) p.box([x, 2.2, d / 2 + 0.05], [1.3, 1.3, 0.2], GLASS)
  if (h > 6) for (const x of [-w * 0.3, 0, w * 0.3]) p.box([x, 6, d / 2 + 0.05], [1.3, 1.3, 0.2], GLASS)
  if (rand() < 0.5) p.box([w * 0.25, t, d * 0.15], [1, 2.4, 1], '#b9806a')
}
// A chapel for the middle of a village.
function chapel(p) {
  p.box([0, 4, 0], [7, 11, 11], WHITE)
  p.box([0, 8, 7], [5, 20, 5], WHITE)
  p.pole([0, 17.5, 7], [0, 25, 7], 4, 0.1, '#4f8fd9', 4)
}
function column(p, h) {
  p.pole([0, -4, 0], [0, h, 0], 1.5, 1.3, '#d9cdb4', 8)
  if (h > 8) p.box([0, h + 0.5, 0], [4, 1, 4], '#e6dcc6')
}
// The altars of the ruins stay.
function ruins(b, map) {
  for (const [x, z] of [[-890, 1090], [960, -900], [40, 1400]]) {
    const y = map.heightAt(x, z)
    if (y < 1) continue
    b.box([x, y, z], [9, 3, 9], '#cfc2a6', { rot: [0, 0.5, 0] })
    b.pole([x, y, z], [x, y + 7, z], 1.4, 0.7, '#e6dcc6', 5)
  }
}
// What a harbour is made of, each around its own foot.
function crane(p, tone) {
  const color = tone ? '#ffb720' : RED
  for (const [x, z] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) p.pole([x, 0, z], [x * 0.6, 26, z * 0.6], 0.6, 0.45, color, 5)
  p.box([0, 28, -10], [3.4, 3.4, 46], color)
  p.box([0, 27, 5], [6, 5, 6], WHITE)
  p.pole([0, 27, -22], [0, 11, -22], 0.12, 0.12, DARK, 4)
  p.box([0, 9.5, -22], [3, 3, 7], '#4f8fd9')
}
function warehouse(p, tone) {
  const w = tone ? 30 : 26
  p.box([0, 6, 0], [w, 12, 15], tone ? '#f0dcc2' : '#e8edf5')
  p.box([0, 12.6, 0], [w + 2, 1.4, 17], tone ? '#d95f76' : '#4f8fd9')
  for (const x of tone ? [-9, 0, 9] : [-6, 6]) p.box([x, 4, -7.6], [6, 7, 0.4], DARK)
}
function containers(p, tone) {
  const colors = [RED, '#4f8fd9', '#ffb720', '#58b08a', WHITE]
  for (let k = 0; k < 3; k++) p.box([0, 2 + k * 3, 0], [5, 3, 12], colors[(tone + k * 3) * 7 % 5])
}
// Blackened blocks where something stood, about 1 m around.
function rubble(p) {
  const rand = mulberry32(9)
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, r = Math.sqrt(i / 9) * 0.8, h = 0.1 + rand() * 0.22
    p.box([Math.cos(a) * r, h * 0.3, Math.sin(a) * r], [0.2 + rand() * 0.3, h, 0.2 + rand() * 0.3], ['#4a4650', '#6b625c', '#2f2d35', '#857a70'][i % 4], { rot: [rand() * 0.6, rand() * 3, rand() * 0.6] })
  }
}
const DRAW = {
  lighthouse(p) {
    p.pole([0, -6, 0], [0, 4, 0], 7, 6, '#b9a58c', 10)
    for (let i = 0; i < 6; i++) p.pole([0, 4 + i * 5, 0], [0, 9 + i * 5, 0], 4.3 - i * 0.26, 4.04 - i * 0.26, i % 2 ? RED : WHITE, 14)
    p.pole([0, 34, 0], [0, 35, 0], 4.4, 4.4, DARK, 14)
    p.pole([0, 35, 0], [0, 38.4, 0], 2.1, 2.1, '#ffe9a0', 10)
    p.pole([0, 38.4, 0], [0, 41, 0], 3, 0.3, RED, 12)
    p.box([8, 0, 4], [7, 7, 7], WHITE)
  },
  radar(p) {
    p.box([0, 4, 6], [22, 16, 14], '#dfe6f0')
    p.box([0, 12.4, 6], [23, 1, 15], '#4f8fd9')
    for (let i = -3; i <= 3; i++) p.box([i * 2.9, 7, -1.05], [1.8, 2.4, 0.2], GLASS)
    p.pole([0, 12, 6], [0, 21, 6], 2.6, 1.8, STEEL, 8)
    p.pole([-8, 12, 10], [-8, 27, 10], 0.3, 0.1, RED, 4)
  },
  turbine(p) {
    p.pole([0, -6, 0], [0, 48, 0], 1.7, 1.0, WHITE, 10)
    p.box([0, 48.5, 1], [2.6, 2.6, 6.5], WHITE)
  },
  harbour(p) {
    p.box([0, 0, -14], [96, 7, 52], '#b7bcc8')
    p.box([0, 3.2, -39], [97, 1.4, 3], '#ffd23f')
    for (let i = -4; i <= 4; i++) p.pole([i * 11, -10, -39], [i * 11, 4.6, -39], 1, 1, DARK, 6)
  },
}

// --- Ships, bow to -z -------------------------------------------------------------------------------------
function hull(b, w, h, d, y, color, band) {
  // Straight sides, a pointed bow, a square stern.
  const ring = (z, k, low) => ({ at: [0, y, z], points: [[-w / 2 * k, y + h / 2, z], [w / 2 * k, y + h / 2, z], [w / 2 * k * low, y - h / 2, z], [-w / 2 * k * low, y - h / 2, z]] })
  b.tube([ring(-d / 2, 0.06, 0.4), ring(-d * 0.38, 0.6, 0.6), ring(-d * 0.25, 1, 0.82), ring(d * 0.44, 1, 0.85), ring(d / 2, 0.86, 0.8)], () => color)
  if (band) b.tube([ring(-d / 2 - 0.2, 0.07, 1), ring(-d * 0.38, 0.612, 1), ring(-d * 0.25, 1.015, 1), ring(d * 0.44, 1.015, 1), ring(d / 2 + 0.1, 0.875, 1)].map((r) => ({ at: [0, y + h / 2 - 0.9, r.at[2]], points: r.points.map(([px, py, pz]) => [px, py > y ? y + h / 2 - 0.4 : y + h / 2 - 1.7, pz]) })), () => band)
}
const SHIP = {
  carrier(b) {
    hull(b, 34, 18, 150, 7, '#7c89a0', '#4d5870')
    b.box([0, 16.3, 0], [40, 1, 146], '#5b6780')
    for (let z = -60; z <= 60; z += 12) b.box([-3, 16.85, z], [0.8, 0.2, 6], WHITE)
    for (const x of [-18, 12]) b.box([x, 16.85, -4], [0.5, 0.2, 130], '#ffd23f')
    b.box([13, 23, 12], [8, 13, 24], '#8e9bb0')
    b.box([13, 31, 10], [7, 5, 14], '#a7b3c6')
    b.box([13, 31.6, 2.8], [7.2, 2, 0.4], GLASS)
    b.pole([13, 33, 12], [13, 46, 12], 0.7, 0.25, STEEL, 5)
    b.box([13, 40, 12], [6, 0.4, 0.4], STEEL)
    for (const [x, z, y] of [[-12, 30, 0.2], [-12, 44, 0.2], [-12, 58, 0.2], [10, 48, -0.3]]) {
      // Parked jets, wings folded.
      b.box([x, 18.2, z], [1.8, 1.6, 9], '#e8edf5', { rot: [0, y, 0], top: 0.7 })
      b.box([x, 18.4, z + 1], [6, 0.3, 3.4], '#c9d3e2', { rot: [0, y, 0] })
      b.box([x, 19.6, z + 3.6], [0.3, 2.2, 2], RED, { rot: [0, y, 0] })
    }
  },
  cargo(b) {
    hull(b, 19, 12, 96, 4, '#c8483d', '#ffffff')
    const colors = ['#4f8fd9', '#ffb720', '#58b08a', '#e8edf5', '#d95f76', '#8f6fd0']
    const rand = mulberry32(8)
    for (let z = -34; z <= 20; z += 6.6) for (let x = -5.6; x <= 5.7; x += 5.6) {
      const high = 1 + Math.floor(rand() * 3)
      for (let k = 0; k < high; k++) b.box([x, 11.4 + k * 3.1, z], [5.2, 2.9, 6], colors[Math.floor(rand() * 6)])
    }
    b.box([0, 17, 37], [16, 15, 11], WHITE)
    b.box([0, 22, 31.3], [14, 2.4, 0.4], GLASS)
    b.box([0, 26, 37], [19, 1.4, 7], WHITE)
    b.pole([0, 24, 41], [0, 31, 41], 2, 1.7, '#ffb720', 8)
    b.pole([0, 9, -42], [0, 20, -42], 0.4, 0.3, WHITE, 5)
  },
  patrol(b) {
    hull(b, 8, 6, 38, 2, '#5d6b84', '#ff8f3a')
    b.box([0, 7, 3], [6, 5, 11], '#c9d3e2', { top: 0.85 })
    b.box([0, 8, -2.6], [5, 1.5, 0.3], GLASS)
    b.pole([0, 9, 5], [0, 16, 5], 0.3, 0.15, STEEL, 5)
    b.box([0, 6, -9], [2.6, 1.8, 2.6], DARK)
    b.pole([0, 6.4, -10], [0, 7, -14.5], 0.3, 0.22, DARK, 5)
  },
  sail(b) {
    hull(b, 5, 3.4, 16, 1.2, '#f7f9ff', '#2f8bff')
    b.box([0, 3, 1.5], [3, 1.2, 5], WOOD)
    b.pole([0, 2, -1], [0, 20, -1], 0.22, 0.12, WOOD, 5)
    for (const s of [1, -1]) {
      b.tri([0.1 * s, 4, -0.8], [0.1 * s, 19, -0.8], [1.6 + 0.02 * s, 4, 7.4], '#ffffff')
      b.tri([0.1 * s, 4, -1.4], [0.1 * s, 17, -1.2], [-0.9 + 0.02 * s, 3.4, -7.6], '#ff8f5a')
    }
  },
}

// Everything that stands and can break: one draw call, each thing with its own place in it.
const HOUSES = 9 // different ones
function createStructures(scene, map) {
  const drawn = map.breakables.filter((o) => o.ship < 0 && o.arch < 0 && o.kind !== 'tower')
  const rand = mulberry32(404)
  const shapes = new Map() // name -> geometry
  const shape = (name, draw) => {
    if (!shapes.has(name)) {
      const b = new Builder()
      draw(placed(b, 0, 0, 0, 0))
      shapes.set(name, b.build())
    }
    return name
  }
  const nameOf = (o) => {
    if (o.kind === 'house') return shape(`house${o.index % HOUSES}`, (p) => house(p, rand))
    if (o.kind === 'column') return shape(`column${o.index}`, (p) => column(p, o.tall))
    if (o.kind === 'chapel') return shape('chapel', chapel)
    if (o.kind === 'radar') return shape('radar', (p) => DRAW.radar({ box: ([x, y, z], ...a) => p.box([x, y, z - 6], ...a), pole: (q, r, ...a) => p.pole([q[0], q[1], q[2] - 6], [r[0], r[1], r[2] - 6], ...a) }))
    if (DRAW[o.kind]) return shape(o.kind, DRAW[o.kind])
    return shape(`${o.kind}${o.tone}`, (p) => ({ crane, warehouse, containers })[o.kind](p, o.tone))
  }
  const names = drawn.map(nameOf)
  shape('rubble', rubble)
  let points = 0
  for (const g of shapes.values()) points += g.attributes.position.count
  const mesh = new BatchedMesh(drawn.length * 2, points, 1, platedMaterial({ side: DoubleSide }))
  mesh.sortObjects = false
  const ids = new Map([...shapes].map(([name, g]) => [name, mesh.addGeometry(g)]))
  const m = new Matrix4(), q = new Quaternion(), turn = new Quaternion(), p = new Vector3(), s = new Vector3(), axis = new Vector3(), UP = new Vector3(0, 1, 0), color = new Color()
  const rows = []
  function pose(o, lean, yaw, high, grow) {
    axis.set(-Math.cos(yaw), 0, Math.sin(yaw))
    q.setFromAxisAngle(axis, lean).multiply(turn.setFromAxisAngle(UP, o.yaw))
    return m.compose(p.set(o.x, o.y, o.z), q, s.set(grow, high * grow, grow))
  }
  drawn.forEach((o, k) => {
    const id = mesh.addInstance(ids.get(names[k])), rest = mesh.addInstance(ids.get('rubble'))
    mesh.setMatrixAt(id, pose(o, 0, 0, 1, 1))
    mesh.setColorAt(id, color.set('#ffffff'))
    mesh.setColorAt(rest, color)
    const wide = Math.min(16, Math.max(3.5, (o.boxes ?? []).reduce((w, b) => Math.max(w, Math.min(b.w, b.d)), 0) * 0.75))
    mesh.setMatrixAt(rest, m.compose(p.set(o.x, o.y + 0.2, o.z), q.setFromAxisAngle(UP, o.index), s.setScalar(wide)))
    mesh.setVisibleAt(rest, false)
    rows[o.index] = { id, rest }
  })
  mesh.computeBoundingSphere()
  mesh.frustumCulled = false
  scene.add(mesh)
  for (const g of shapes.values()) g.dispose()
  return {
    mesh,
    // stage: see breakables.js. grown: 0..1 while it is built again.
    dress(i, stage, grown) {
      const r = rows[i], o = map.breakables[i]
      if (!r) return
      const t = map.since[i], fall = BREAKS[o.kind].fall
      let shown = stage < BROKEN
      if (stage < BROKEN) mesh.setMatrixAt(r.id, pose(o, 0, 0, 1, Math.max(0.01, grown)))
      else if (fall && t < FALL_TIME) {
        shown = true
        mesh.setMatrixAt(r.id, pose(o, fallAngle(t), map.turned[i], 1, 1))
      } else if ((o.kind === 'warehouse' || o.kind === 'chapel' || o.kind === 'radar') && t < 0.6) {
        shown = true
        mesh.setMatrixAt(r.id, pose(o, t * 0.12, map.turned[i], 1 - (t / 0.6) ** 2 * 0.95, 1))
      }
      mesh.setVisibleAt(r.id, shown)
      mesh.setVisibleAt(r.rest, stage === BROKEN && !shown)
      mesh.setColorAt(r.id, color.setScalar([1, 0.8, 0.5, 0.45][stage]))
    },
  }
}

export function createPlaces(scene, map, foamMap) {
  const material = platedMaterial({ side: DoubleSide })
  const b = new Builder()
  ruins(b, map)
  const city = createCity(scene, map)
  const structures = createStructures(scene, map)
  for (const p of map.places) if (p.kind === 'harbour') DRAW[p.kind](placed(b, p.x, p.y0, p.z, p.yaw))
  const still = new Mesh(b.build(), material)
  still.matrixAutoUpdate = false
  scene.add(still)

  // What turns: radar dishes and turbine blades.
  const o = new Object3D()
  o.rotation.order = 'YXZ'
  const moving = (geometry, count) => {
    const mesh = new InstancedMesh(geometry, material, count)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  }
  const dish = new Builder()
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * 6.283, c = ((i + 1) / 10) * 6.283
    dish.quad([0, 0, 0.4], [0, 0, 0.4], [Math.cos(c) * 7, Math.sin(c) * 5, -2.6], [Math.cos(a) * 7, Math.sin(a) * 5, -2.6], i % 2 ? '#ffffff' : '#dbe5f2')
  }
  dish.pole([0, 0, 0], [0, 0, -5], 0.25, 0.15, DARK, 5)
  dish.box([0, 0, 1.2], [3, 4, 2], STEEL)
  const blade = new Builder()
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * 6.283, c = Math.cos(a), s = Math.sin(a), P = (r, w, z) => [c * r - s * w, s * r + c * w, z]
    blade.quad(P(0.5, -0.5, 0), P(0.5, 0.5, 0.2), P(6, 1.3, 0.5), P(6, -0.6, -0.1), WHITE)
    blade.quad(P(6, -0.6, -0.1), P(6, 1.3, 0.5), P(20, 0.35, 0.1), P(20, -0.25, 0), WHITE)
    blade.quad(P(20, -0.25, 0), P(20, 0.35, 0.1), P(21.6, 0.2, 0), P(21.6, -0.2, 0), RED)
  }
  blade.pole([0, 0, 0.6], [0, 0, -1.4], 1.2, 0.3, WHITE, 8)
  // Gone with what carries them.
  const itemOf = (p) => p.items[0]
  const alive = (p) => (map.gone[itemOf(p)] === BROKEN ? 0.0001 : 1)
  const radars = map.places.filter((p) => p.kind === 'radar'), turbines = map.places.filter((p) => p.kind === 'turbine')
  const dishes = moving(dish.build(), radars.length), blades = moving(blade.build(), turbines.length)

  // The beams of the lighthouses.
  const lamps = map.places.filter((p) => p.kind === 'lighthouse')
  const beam = new InstancedMesh(
    new CylinderGeometry(1.4, 17, 190, 12, 1, true).translate(0, -95, 0).rotateX(Math.PI / 2),
    new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
      vertexShader: /* glsl */ `
        varying float vLong, vEdge;
        void main() {
          vLong = -position.z / 190.0;
          vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vEdge = abs(dot(normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal), normalize(p.xyz)));
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        varying float vLong, vEdge;
        void main() {
          gl_FragColor = vec4(vec3(1.0, 0.9, 0.6) * pow(max(vEdge, 0.0), 1.6) * pow(clamp(1.0 - vLong, 0.0, 1.0), 2.0) * 0.38, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), lamps.length * 2)
  beam.instanceMatrix.setUsage(DynamicDrawUsage)
  beam.frustumCulled = false
  beam.renderOrder = 1
  scene.add(beam)

  // Ships: one draw call per kind, and one for all their wakes.
  const kinds = {}
  for (const s of map.ships) (kinds[s.kind] ||= []).push(s)
  const fleets = Object.entries(kinds).map(([kind, list]) => {
    const g = new Builder()
    SHIP[kind](g)
    return { list, mesh: moving(g.build(), list.length), size: { carrier: 1, cargo: 0.62, patrol: 0.42, sail: 0.16 }[kind], bob: { carrier: 0.15, cargo: 0.35, patrol: 0.8, sail: 1.2 }[kind] }
  })
  const wake = new InstancedMesh(
    new PlaneGeometry(1, 1, 1, 6).rotateX(-Math.PI / 2).translate(0, 0, 0.5),
    new ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      uniforms: { ...UniformsUtils.clone(UniformsLib.fog), foamMap, time: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vAt, vUv;
        #include <fog_pars_vertex>
        void main() {
          vec4 p = instanceMatrix * vec4(position, 1.0);
          vAt = p.xz;
          vUv = vec2(position.x * 2.0, position.z);
          vec4 mvPosition = viewMatrix * p;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D foamMap;
        uniform float time;
        varying vec2 vAt, vUv;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          float wide = 0.22 + vUv.y * 0.78, x = abs(vUv.x) / wide;
          float lace = texture2D(foamMap, vAt / 17.0).r + texture2D(foamMap, vAt / 41.0).r * 0.7;
          float arms = smoothstep(0.62, 0.9, x) * (1.0 - smoothstep(0.9, 1.0, x)), wash = (1.0 - smoothstep(0.2, 0.55, x)) * 0.8;
          float a = (arms + wash) * pow(1.0 - vUv.y, 1.2) * (0.3 + lace) * (1.0 - smoothstep(1200.0, 2400.0, vFogDepth));
          if (a < 0.02) discard;
          gl_FragColor = vec4(vec3(0.96, 1.0, 1.0), min(a, 0.9));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), map.ships.length)
  wake.instanceMatrix.setUsage(DynamicDrawUsage)
  wake.frustumCulled = false
  wake.renderOrder = 1
  scene.add(wake)

  const m = new Matrix4(), at = { x: 0, z: 0, yaw: 0 }
  return {
    material,
    dress(i, stage, grown) {
      if (map.breakables[i].kind === 'tower') city?.dress(i, stage)
      else structures.dress(i, stage, grown)
    },
    // time: seconds for show. clock: the server's, for the ships.
    update(time, clock) {
      radars.forEach((p, i) => {
        o.position.set(p.x + Math.sin(p.yaw) * 6, p.y0 + 24, p.z + Math.cos(p.yaw) * 6)
        o.rotation.set(0.25, time * 0.9 + i, 0)
        o.scale.setScalar(alive(p))
        o.updateMatrix()
        dishes.setMatrixAt(i, o.matrix)
      })
      dishes.instanceMatrix.needsUpdate = true
      turbines.forEach((p, i) => {
        o.position.set(p.x - Math.sin(p.yaw) * 3, p.y0 + 48.5, p.z - Math.cos(p.yaw) * 3)
        o.rotation.set(0, p.yaw, time * 1.5 + i * 0.7)
        o.scale.setScalar(alive(p))
        o.updateMatrix()
        blades.setMatrixAt(i, o.matrix)
      })
      blades.instanceMatrix.needsUpdate = true
      lamps.forEach((p, i) => {
        for (let k = 0; k < 2; k++) {
          o.position.set(p.x, p.y0 + 36.7, p.z)
          o.rotation.set(-0.02, time * 0.5 + i * 2 + k * Math.PI, 0)
          o.scale.setScalar(alive(p))
          o.updateMatrix()
          beam.setMatrixAt(i * 2 + k, o.matrix)
        }
      })
      beam.instanceMatrix.needsUpdate = true
      let w = 0
      for (const f of fleets) {
        f.list.forEach((s, i) => {
          shipAt(s, clock, at)
          o.position.set(at.x, Math.sin(time * 0.9 + i * 2) * 0.3 * f.bob, at.z)
          o.rotation.set(Math.sin(time * 0.8 + i) * 0.014 * f.bob, at.yaw, Math.sin(time * 0.7 + i * 3) * 0.05 * f.bob)
          o.scale.setScalar(1)
          const item = map.shipItems[map.ships.indexOf(s)], t = map.gone[item] === BROKEN ? map.since[item] : -1
          if (t >= 0) {
            // Rolls over and goes down by the stern; small ones are gone at once.
            if (f.size < 0.2 || t > 17) o.scale.setScalar(0.0001)
            o.rotation.z += Math.min(0.55, t * 0.075)
            o.rotation.x += Math.min(0.32, t * 0.04)
            o.position.y -= Math.max(0, t - 1.5) ** 1.6 * (0.3 + f.size * 0.45)
          }
          o.updateMatrix()
          f.mesh.setMatrixAt(i, o.matrix)
          // The wake starts at the stern and trails behind.
          const long = 230 * f.size * (0.6 + Math.abs(s.speed) / 16), wide = 90 * f.size
          const c = Math.cos(at.yaw), k = Math.sin(at.yaw), back = 60 * f.size
          const wash = t >= 0 ? 0.0001 : 1
          m.set(c * wide * wash, 0, k * long * wash, at.x + k * back, 0, 1, 0, 1.32, -k * wide * wash, 0, c * long * wash, at.z + c * back, 0, 0, 0, 1)
          wake.setMatrixAt(w++, m)
        })
        f.mesh.instanceMatrix.needsUpdate = true
      }
      wake.instanceMatrix.needsUpdate = true
    },
  }
}
