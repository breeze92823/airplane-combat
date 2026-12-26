// Draws a map from shared/map.js: land (terrain.js), rocks, palms, huts, stunt rings, sea and clouds.
import {
  CircleGeometry, Color, DataTexture, IcosahedronGeometry, InstancedMesh, LinearFilter, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  Object3D, RGBAFormat, ShaderMaterial, TorusGeometry, UniformsLib, UniformsUtils,
} from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { SEA } from '../config.js'
import { archPoints, GRID } from '../shared/map.js'
import { mulberry32 } from '../shared/math.js'
import { buildBases } from './base.js'
import { Builder } from './builder.js'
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

function buildPlants(scene, map) {
  const palm = (() => {
    const b = new Builder()
    b.pole([0, -2, 0], [1.2, 6, 0], 0.8, 0.6, '#b98352', 5)
    b.pole([1.2, 6, 0], [3.2, 13, 0], 0.6, 0.45, '#c9925d', 5)
    for (let i = 0; i < 7; i++) {
      const w = (i / 7) * Math.PI * 2
      const c = Math.cos(w)
      const s = Math.sin(w)
      const P = (r, y, side) => [3.2 + c * r - s * side, 13 + y, s * r + c * side]
      const g = i % 2 ? '#4fc552' : '#37ad49'
      b.quad(P(0, 0.3, -0.3), P(3.4, 1.5, -1.3), P(3.4, 1.5, 1.3), P(0, 0.3, 0.3), g)
      b.quad(P(3.4, 1.5, -1.3), P(7, -1.6, -0.3), P(7, -1.6, 0.3), P(3.4, 1.5, 1.3), g)
    }
    return b.build()
  })()
  const pine = (() => {
    const b = new Builder()
    b.pole([0, -3, 0], [0, 4, 0], 0.9, 0.7, '#a06d44', 5)
    b.pole([0, 3, 0], [0, 11, 0], 5, 1.4, '#2f9c4c', 7)
    b.pole([0, 9, 0], [0, 17, 0], 3.6, 0.1, '#46b858', 7)
    return b.build()
  })()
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
  scatter(palm, 230, (y, s) => y > 2.5 && y < 14 && s < 0.4, 1.35)
  scatter(pine, 200, (y, s) => y > 20 && y < 190 && s < 0.6, 1.3)
  scatter(hut, 26, (y, s) => y > 5 && y < 40 && s < 0.12, 1.3)
}

// Yellow rings mark the stunt routes.
function buildRings(scene, map) {
  const rings = map.routes.flatMap((r) => r.gates.map((g) => new TorusGeometry(g.r * 0.62, 1.1, 5, 40).rotateY(g.yaw).translate(g.x, g.y, g.z)))
  const mesh = new Mesh(mergeGeometries(rings), new MeshBasicMaterial({ color: '#ffe14d', transparent: true, opacity: 0.55 }))
  scene.add(still(mesh))
  return mesh
}

function buildSea(scene, map) {
  // How shallow the water is around the islands, baked once.
  const N = 256
  const data = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const h = map.heightAt(((i + 0.5) / N) * 2 * HALF - HALF, ((j + 0.5) / N) * 2 * HALF - HALF)
      data[(j * N + i) * 4] = Math.max(0, Math.min(255, (1 + h / 40) * 255))
      data[(j * N + i) * 4 + 3] = 255
    }
  }
  const shoal = new DataTexture(data, N, N, RGBAFormat)
  shoal.minFilter = shoal.magFilter = LinearFilter
  shoal.needsUpdate = true
  const material = new ShaderMaterial({
    fog: true,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      shoal: { value: shoal }, time: { value: 0 },
      deep: { value: C(SEA.deep) }, shallow: { value: C(SEA.shallow) }, foam: { value: C(SEA.foam) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vXZ;
      #include <fog_pars_vertex>
      void main() {
        vXZ = position.xz;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D shoal;
      uniform float time;
      uniform vec3 deep, shallow, foam;
      varying vec2 vXZ;
      #include <common>
      #include <fog_pars_fragment>
      float cell(vec2 p) { // distance to the nearest of a few drifting points: toy-like caustics
        vec2 i = floor(p), f = fract(p);
        float d = 1.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(float(x), float(y));
          float h = fract(sin(dot(i + g, vec2(127.1, 311.7))) * 43758.5453);
          vec2 o = 0.5 + 0.38 * sin(time * 0.7 + 6.2831 * vec2(h, fract(h * 57.0)));
          d = min(d, length(g + o - f));
        }
        return d;
      }
      void main() {
        vec2 uv = vXZ / ${(HALF * 2).toFixed(1)} + 0.5;
        float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        float s = texture2D(shoal, uv).r * inside;
        float near = 1.0 - smoothstep(500.0, 1700.0, vFogDepth);
        float w = near > 0.0 ? cell(vXZ / 46.0) : 0.4;
        vec3 col = mix(deep, shallow, smoothstep(0.05, 0.95, s));
        col += (smoothstep(0.62, 0.95, w)) * near * (0.12 + s * 0.3);
        float edge = smoothstep(0.9, 0.99, s + (w - 0.45) * 0.09 + sin(time * 1.1 + vXZ.x * 0.02) * 0.012);
        col = mix(col, foam, edge * 0.85);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  })
  const sea = new Mesh(new CircleGeometry(SEA.size, 64).rotateX(-Math.PI / 2), material)
  scene.add(still(sea))
  return material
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

// sun: direction towards it. rich: relief on the ground, for stronger devices.
export function createMapView(scene, map, sun, rich) {
  const terrain = createTerrain(scene, map, sun, rich)
  buildRocks(scene, map, terrain.rock)
  buildBases(scene, map)
  buildPlants(scene, map)
  const rings = buildRings(scene, map)
  const sea = buildSea(scene, map)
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
    update(time, camera, detail) {
      terrain.update(camera, detail)
      sea.uniforms.time.value = time % 1000
      rings.material.opacity = 0.42 + Math.sin(time * 2.4) * 0.16
    },
  }
}
