// Draws a map from shared/map.js: land (terrain.js), rocks, palms, huts, stunt rings, sea and clouds.
import {
  CircleGeometry, Color, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D, TorusGeometry,
} from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { archPoints, GRID } from '../shared/map.js'
import { mulberry32 } from '../shared/math.js'
import { buildBases } from './base.js'
import { Builder } from './builder.js'
import { createFoliage } from './foliage.js'
import { createOcean } from './ocean.js'
import { createTerrain } from './terrain.js'

const HALF = GRID.half
const C = (hex) => new Color(hex)

function still(o) {
  o.updateMatrix()
  o.matrixAutoUpdate = false
  return o
}

function buildRocks(scene, map, material) {
  const b = new Builder()
  const rand = mulberry32(21)
  const tint = (hex) => () => C(hex).multiplyScalar(0.86 + rand() * 0.24)
  map.arches.forEach((a, index) => {
    const pts = archPoints(a, 14)
    const colour = tint(index === 0 ? '#ff7f7a' : '#ff9d5c')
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
  })
  for (const s of map.stacks) {
    const colour = tint('#e8a070')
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
    b.tube(rings, (i, k) => (i === 6 ? C('#7bd455') : colour(i, k)))
  }
  scene.add(still(new Mesh(toCreasedNormals(b.build(), 0.75), material)))
}

function buildHuts(scene, map) {
  const hut = (() => {
    const b = new Builder()
    b.box([0, 2, 0], [9, 8, 8], '#fff4dc')
    b.pole([0, 6, 0], [0, 12, 0], 8, 0.3, '#ff6f61', 4)
    b.box([0, 1, 4.1], [2.4, 5, 0.3], '#7a5236')
    return b.build()
  })()
  const rand = mulberry32(99)
  const o = new Object3D()
  const scatter = (geometry, count, ok, scale) => {
    const mesh = new InstancedMesh(geometry, plantMaterial, count)
    let n = 0
    for (let tries = 0; n < count && tries < count * 60; tries++) {
      const isl = map.islands[Math.floor(rand() * map.islands.length)]
      const a = rand() * Math.PI * 2
      const d = Math.sqrt(rand()) * isl.r * 1.1
      const x = isl.x + Math.cos(a) * d
      const z = isl.z + Math.sin(a) * d
      const y = map.heightAt(x, z)
      const slope = Math.max(Math.abs(map.heightAt(x + 8, z) - y), Math.abs(map.heightAt(x, z + 8) - y)) / 8
      if (!ok(y, slope)) continue
      o.position.set(x, y, z)
      o.rotation.set(0, rand() * 7, 0)
      o.scale.setScalar(scale * (0.8 + rand() * 0.5))
      o.updateMatrix()
      mesh.setMatrixAt(n++, o.matrix)
    }
    mesh.count = n
    mesh.computeBoundingSphere()
    scene.add(still(mesh))
  }
  const plantMaterial = new MeshLambertMaterial({ vertexColors: true, side: 2 })
  scatter(hut, 26, (y, s) => y > 5 && y < 40 && s < 0.12, 1.3)
}

// Yellow rings mark the stunt routes.
function buildRings(scene, map) {
  const rings = map.routes.flatMap((r) => r.gates.map((g) => new TorusGeometry(g.r * 0.62, 1.1, 5, 40).rotateY(g.yaw).translate(g.x, g.y, g.z)))
  const mesh = new Mesh(mergeGeometries(rings), new MeshBasicMaterial({ color: '#ffe14d', transparent: true, opacity: 0.55 }))
  scene.add(still(mesh))
  return mesh
}

function buildClouds(scene, map) {
  const puff = new IcosahedronGeometry(1, 1)
  const material = new MeshLambertMaterial({ color: '#ffffff', emissive: '#d3e4ff', emissiveIntensity: 0.62, flatShading: true })
  const PER = 9
  const FAR = 16
  const mesh = new InstancedMesh(puff, material, (map.clouds.length + FAR) * PER)
  const rand = mulberry32(5)
  const o = new Object3D()
  let n = 0
  const bank = (x, y, z, r, flat) => {
    for (let i = 0; i < PER; i++) {
      const a = (i / PER) * Math.PI * 2 + rand()
      const d = i === 0 ? 0 : r * (0.35 + rand() * 0.4)
      const s = r * (i === 0 ? 0.72 : 0.3 + rand() * 0.28)
      o.position.set(x + Math.cos(a) * d * flat, y + (rand() - 0.4) * r * 0.3, z + Math.sin(a) * d)
      o.rotation.set(rand() * 6, rand() * 6, 0)
      o.scale.set(s * flat, s * 0.68, s)
      o.updateMatrix()
      mesh.setMatrixAt(n++, o.matrix)
    }
  }
  for (const c of map.clouds) bank(c.x, c.y, c.z, c.r, 1)
  // Scenery only, outside the arena.
  for (let i = 0; i < FAR; i++) {
    const a = (i / FAR) * Math.PI * 2 + rand() * 0.3
    const d = 3400 + rand() * 900
    bank(Math.cos(a) * d, 180 + rand() * 520, Math.sin(a) * d, 190 + rand() * 170, 1.5)
  }
  mesh.frustumCulled = false
  scene.add(still(mesh))
}

// sun: direction towards it. rich: the versions for stronger devices. last: postfx.js, the frame before.
export function createMapView(scene, map, renderer, sun, rich, last) {
  const terrain = createTerrain(scene, map, sun, rich)
  buildRocks(scene, map, terrain.rock)
  buildBases(scene, map)
  buildHuts(scene, map)
  const foliage = createFoliage(scene, map, renderer, sun, terrain.light, rich)
  const rings = buildRings(scene, map)
  const ocean = createOcean(scene, map, sun, rich, last)
  buildClouds(scene, map)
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
    vent, // where the volcano smokes
    gust: foliage.gust,
    wake: ocean.wake,
    update(time, camera, detail) {
      terrain.update(camera, detail)
      foliage.update(time, camera, detail)
      ocean.update(time, camera)
      rings.material.opacity = 0.42 + Math.sin(time * 2.4) * 0.16
    },
  }
}
