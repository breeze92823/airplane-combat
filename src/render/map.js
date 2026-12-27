// Draws a map from shared/map.js: land (terrain.js), rocks, palms, huts, stunt rings, sea and clouds.
import { CircleGeometry, Color, Group, Mesh, MeshBasicMaterial, TorusGeometry } from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { archPoints, GRID } from '../shared/map.js'
import { mulberry32 } from '../shared/math.js'
import { buildBases } from './base.js'
import { Builder } from './builder.js'
import { createClouds } from './clouds.js'
import { createFoliage } from './foliage.js'
import { createOcean } from './ocean.js'
import { createPlaces } from './places.js'
import { createTerrain } from './terrain.js'

const HALF = GRID.half
const C = (hex) => new Color(hex)

function still(o) {
  o.updateMatrix()
  o.matrixAutoUpdate = false
  return o
}

function buildRocks(scene, map, material, colors) {
  const arches = []
  const rand = mulberry32(21)
  const tint = (hex) => () => C(hex).multiplyScalar(0.86 + rand() * 0.24)
  map.arches.forEach((a, index) => {
    const b = new Builder() // each by itself: they can come down
    const pts = archPoints(a, 14)
    const colour = tint(colors.arch[index === 0 ? 0 : 1])
    const rings = pts.map((p, i) => {
      const q = pts[Math.min(i + 1, pts.length - 1)]
      const o = pts[Math.max(i - 1, 0)]
      // Across the tube: the arch's facing direction, and the direction square to the path.
      const len = Math.hypot(q.x - o.x, q.y - o.y, q.z - o.z)
      const t = [(q.x - o.x) / len, (q.y - o.y) / len, (q.z - o.z) / len]
      const f = [Math.sin(a.yaw), 0, Math.cos(a.yaw)]
      const u = [t[1] * f[2] - t[2] * f[1], t[2] * f[0] - t[0] * f[2], t[0] * f[1] - t[1] * f[0]]
      return {
        at: [p.x, p.y, p.z],
        points: Array.from({ length: 7 }, (_, k) => {
          const w = (k / 7) * Math.PI * 2
          const r = a.r * (0.92 + rand() * 0.22) * (1.2 - Math.sin((i / (pts.length - 1)) * Math.PI) * 0.2)
          return [0, 1, 2].map((d) => [p.x, p.y, p.z][d] + (f[d] * Math.cos(w) + u[d] * Math.sin(w)) * r)
        }),
      }
    })
    b.tube(rings, colour)
    const mesh = still(new Mesh(toCreasedNormals(b.build(), 0.75), material))
    scene.add(mesh)
    arches.push(mesh)
  })
  const b = new Builder()
  for (const s of map.stacks) {
    const colour = tint(colors.stack)
    const rings = Array.from({ length: 7 }, (_, i) => {
      const y = -12 + (i / 6) * (s.h + 12)
      return {
        at: [s.x, y, s.z],
        points: Array.from({ length: 8 }, (_, k) => {
          const w = (k / 8) * Math.PI * 2
          const r = s.r * (0.9 + rand() * 0.22) * (i === 0 ? 1.35 : i === 6 ? 0.7 : 1)
          return [s.x + Math.cos(w) * r, y, s.z + Math.sin(w) * r]
        }),
      }
    })
    b.tube(rings, (i, k) => (i === 6 ? C(colors.stackTop) : colour(i, k)))
  }
  if (map.stacks.length) scene.add(still(new Mesh(toCreasedNormals(b.build(), 0.75), material)))
  return arches
}

// Yellow rings mark the stunt routes.
function buildRings(scene, map) {
  const rings = map.routes.flatMap((r) => r.gates.map((g) => new TorusGeometry(g.r * 0.62, 1.1, 5, 40).rotateY(g.yaw).translate(g.x, g.y, g.z)))
  const mesh = new Mesh(mergeGeometries(rings), new MeshBasicMaterial({ color: '#ffe14d', transparent: true, opacity: 0.55 }))
  scene.add(still(mesh))
  return mesh
}

// sun: direction towards it. rich: the versions for stronger devices. last: postfx.js, the frame before.
// mood: moods.js, already in use.
export function createMapView(world, map, renderer, sun, rich, last, mood) {
  const scene = new Group() // everything of this map, so that it can go as a whole
  scene.matrixAutoUpdate = false
  world.add(scene)
  // What is broken (stage per item), for how many s, and which way it fell. smash.js writes them.
  map.gone = new Uint8Array(map.breakables.length)
  map.since = new Float32Array(map.breakables.length).fill(-1)
  map.turned = new Float32Array(map.breakables.length)
  const terrain = createTerrain(scene, map, sun, rich, mood.ground)
  const arches = buildRocks(scene, map, terrain.rock, mood.ground)
  buildBases(scene, map)
  const foliage = createFoliage(scene, map, renderer, sun, terrain.light, rich, mood)
  const rings = buildRings(scene, map)
  const ocean = createOcean(scene, map, sun, rich, last)
  const places = createPlaces(scene, map, ocean.foamMap)
  const clouds = createClouds(scene, map, renderer, sun)
  const v = map.islands.find((i) => i.kind === 'volcano')
  let vent = null
  if (v) {
    const y = map.heightAt(v.x, v.z) + 14
    const lava = new Mesh(new CircleGeometry(95, 18).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: new Color(3, 0.75, 0.12) }))
    lava.position.set(v.x, y, v.z)
    scene.add(still(lava))
    vent = { x: v.x, y, z: v.z }
  }
  return {
    // The next map takes over: give the graphics chip its memory back.
    dispose() {
      world.remove(scene)
      scene.traverse((o) => {
        o.geometry?.dispose()
        for (const m of [o.material].flat()) {
          m?.dispose?.()
          // Its own pictures too; what belongs to a render target goes with that.
          for (const u of Object.values(m?.uniforms ?? {})) if (u.value?.isTexture && !u.value.isRenderTargetTexture) u.value.dispose()
        }
        if (o.isInstancedMesh || o.isBatchedMesh) o.dispose()
      })
      terrain.dispose()
      foliage.dispose()
      clouds.dispose()
    },
    vent, // where the volcano smokes
    gust: foliage.gust,
    fell: foliage.fell,
    // An item of map.breakables looks different now. grown: 0..1 while it is built again.
    dress(i, stage, grown) {
      const it = map.breakables[i]
      if (it.arch < 0) return void (it.ship < 0 && places.dress(i, stage, grown))
      const mesh = arches[it.arch]
      mesh.visible = stage < 3 || map.since[i] < 0.35
      // Rises out of the sea again.
      mesh.position.y = (grown - 1) * (it.r + 40)
      mesh.updateMatrix()
    },
    wake: ocean.wake,
    clouds,
    // After the graphics chip was reset: what was drawn at load has to be drawn again.
    restore() {
      clouds.restore()
      foliage.restore()
    },
    // clock: the server's time in s, which the ships sail by.
    update(time, camera, detail, clock = time) {
      places.update(time, clock)
      terrain.update(camera, detail)
      foliage.update(time, camera, detail)
      ocean.update(time, camera)
      clouds.update(time, camera)
      rings.material.opacity = 0.42 + Math.sin(time * 2.4) * 0.16
    },
  }
}
