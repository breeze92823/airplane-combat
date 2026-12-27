// Plants on screen. Far ones are flat pictures, taken of the real models while loading and drawn in one
// call; near ones are the models themselves. Grass exists only around a camera that is close to the
// ground. All of it sways in the wind and ducks away from jets passing low.
import {
  Color, DirectionalLight, DoubleSide, DynamicDrawUsage, HalfFloatType, HemisphereLight, InstancedBufferAttribute, InstancedMesh, LinearFilter,
  LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, Matrix4, OrthographicCamera, PlaneGeometry, Quaternion, Scene, ShaderMaterial,
  UniformsLib, UniformsUtils, Vector3, Vector4, WebGLRenderTarget,
} from 'three'
import { SKY } from '../config.js'
import { Builder } from './builder.js'
import { KINDS, moisture, scatter } from './plants.js'

const STRIDE = 6
const UP = new Vector3(0, 1, 0)
const GUSTS = 4 // jets that can bend plants at the same time

// Shared by all plant shaders: x, y, z and strength of the jets close to the ground.
const wind = { time: { value: 0 }, gusts: { value: Array.from({ length: GUSTS }, () => new Vector4()) } }
const WIND = /* glsl */ `
uniform float time;
uniform vec4 gusts[${GUSTS}];
// at: foot of the plant. high: height above it. Returns how far that point is pushed.
vec3 sway(vec3 at, float high, float soft) {
  float t = time * 1.7 + at.x * 0.031 + at.z * 0.023;
  float k = high * high * soft;
  vec3 push = vec3(sin(t) + 0.5 * sin(t * 2.3 + at.z), 0.0, cos(t * 0.8) * 0.6) * k * 0.0035;
  for (int i = 0; i < ${GUSTS}; i++) {
    vec3 d = at - gusts[i].xyz;
    float near = gusts[i].w * (1.0 - smoothstep(12.0, 75.0, length(d)));
    push += (vec3(d.x, 0.0, d.z) / (length(d.xz) + 2.0) + vec3(sin(time * 31.0 + at.x), 0.0, cos(time * 27.0 + at.z)) * 0.35) * near * k * 0.045;
  }
  push.y = -dot(push, push) / max(high * 2.0, 1.0);
  return push;
}
`
function swaying(params, soft) {
  const m = new MeshLambertMaterial(params)
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, wind)
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${WIND}void main() {`)
      .replace('#include <project_vertex>', /* glsl */ `
        vec4 placed = instanceMatrix * vec4(transformed, 1.0);
        vec3 foot = instanceMatrix[3].xyz;
        placed.xyz += sway(foot, max(0.0, placed.y - foot.y), ${soft.toFixed(2)});
        vec4 mvPosition = modelViewMatrix * placed;
        gl_Position = projectionMatrix * mvPosition;`)
  }
  m.customProgramCacheKey = () => `sway${soft}`
  return m
}

// One picture of every kind, side by side.
const S = 256
const createAlbum = () => new WebGLRenderTarget(S * KINDS.length, S, { type: HalfFloatType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, samples: 4 })
function takePictures(renderer, target, shapes, sun) {
  const scene = new Scene()
  const light = new DirectionalLight(SKY.sunColor, SKY.sunIntensity)
  light.position.set(0.5, sun.y, 0.7)
  scene.add(light, new HemisphereLight(SKY.hemiSky, SKY.hemiGround, SKY.hemiIntensity))
  const camera = new OrthographicCamera(-0.5, 0.5, 1, 0, 0.1, 100)
  const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })
  const was = { target: renderer.getRenderTarget(), color: renderer.getClearColor(new Color()), alpha: renderer.getClearAlpha(), auto: renderer.autoClear }
  // Cleared to green, so the soft edges do not darken.
  renderer.setClearColor('#3f9a48', 0)
  renderer.setRenderTarget(target)
  renderer.clear()
  renderer.autoClear = false
  KINDS.forEach((k, i) => {
    const mesh = new Mesh(shapes[i], material)
    scene.add(mesh)
    camera.left = -k.size / 2
    camera.right = k.size / 2
    camera.top = k.size - 1
    camera.bottom = -1
    camera.position.set(0, 2.5, 50)
    camera.rotation.x = 0
    camera.updateProjectionMatrix()
    camera.position.y = 0
    target.viewport.set(i * S, 0, S, S)
    target.scissor.set(i * S, 0, S, S)
    target.scissorTest = true
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    scene.remove(mesh)
  })
  renderer.setRenderTarget(was.target)
  renderer.setClearColor(was.color, was.alpha)
  renderer.autoClear = was.auto
  material.dispose()
}

function createPictures(texture, plants, starts) {
  const total = plants.reduce((s, p) => s + p.length / STRIDE, 0)
  const place = new Float32Array(total * 4), look = new Float32Array(total * 3)
  let o = 0
  plants.forEach((p, kind) => {
    starts.push(o)
    for (let i = 0; i < p.length; i += STRIDE, o++) {
      place.set([p[i], p[i + 1], p[i + 2], p[i + 4] * KINDS[kind].size], o * 4)
      look.set([kind, p[i + 5], p[i + 3] % 2 > 1 ? -1 : 1], o * 3)
    }
  })
  const material = new ShaderMaterial({
    fog: true,
    side: DoubleSide,
    uniforms: { ...UniformsUtils.clone(UniformsLib.fog), pictures: { value: texture }, cut: { value: new Vector4(300, 300, 300, 200) }, ...wind },
    vertexShader: /* glsl */ `
      attribute vec4 place;
      attribute vec3 look;
      uniform vec4 cut;
      varying vec2 vUv;
      varying float vLit;
      ${WIND}
      #include <fog_pars_vertex>
      void main() {
        int kind = int(look.x + 0.5);
        vec3 away = place.xyz - cameraPosition;
        float dist = length(away);
        // Where the model stands instead, and bushes too small to see: nothing.
        float shown = step(kind == 0 ? cut.x : kind == 1 ? cut.y : kind == 2 ? cut.z : cut.w, dist) * (kind == 3 ? step(dist, 1100.0) : 1.0);
        vec3 right = normalize(vec3(away.z, 0.0, -away.x));
        // Seen from above it leans back a little, or it would be a line.
        vec3 up = normalize(vec3(0.0, 1.0, 0.0) + normalize(vec3(away.x, 0.0, away.z)) * clamp(-away.y / dist, 0.0, 1.0) * 0.7);
        float high = position.y * place.w;
        vec3 p = place.xyz + (right * position.x * place.w + up * (high - place.w / ${KINDS[0].size.toFixed(1)}) + sway(place.xyz, high, 1.0)) * shown;
        vUv = vec2((look.x + 0.5 + position.x * look.z) / ${KINDS.length.toFixed(1)}, position.y);
        vLit = look.y;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D pictures;
      varying vec2 vUv;
      varying float vLit;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        vec4 c = texture2D(pictures, vUv);
        if (c.a < 0.4) discard;
        gl_FragColor = vec4(c.rgb / max(c.a, 0.5) * vLit, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  })
  const mesh = new InstancedMesh(new PlaneGeometry(1, 1).translate(0, 0.5, 0), material, total)
  mesh.geometry.setAttribute('place', new InstancedBufferAttribute(place, 4))
  mesh.geometry.setAttribute('look', new InstancedBufferAttribute(look, 3))
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  return mesh
}

const m = new Matrix4()
const q = new Quaternion()
const p = new Vector3()
const s = new Vector3()
const c = new Color()

function createGrass(map, light, most) {
  const CELL = 5
  const b = new Builder()
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4, x = Math.cos(a) * 0.6, z = Math.sin(a) * 0.6, dx = Math.cos(a + 1.3) * 0.2, dz = Math.sin(a + 1.3) * 0.2
    b.tri([x - dx, 0, z - dz], [x + dx, 0, z + dz], [x * 1.9, 1.5 + (i % 3) * 0.4, z * 1.9], i % 2 ? '#a6e36a' : '#6cc652')
  }
  b.tri([-0.08, 0, 0], [0.08, 0, 0], [0, 1.7, 0.2], '#6cc652')
  b.box([0, 1.75, 0.2], [0.32, 0.32, 0.32], '#ffffff') // a flower; its colour follows the clump
  const mesh = new InstancedMesh(b.build(), swaying({ vertexColors: true, side: DoubleSide }, 5), most)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.setColorAt(0, c.set('#fff'))
  mesh.frustumCulled = false
  mesh.count = 0
  const reach = Math.floor(Math.sqrt(most / Math.PI)) // cells
  let ci = 1e9, cj = 1e9
  const hash = (i, j, k) => { const v = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v) }
  const { n, cell, half } = map.grid
  return {
    mesh,
    update(camera) {
      const { x, y, z } = camera.position
      const low = y - Math.max(0, map.heightAt(x, z)) < 70
      mesh.visible = low && mesh.count > 0
      if (!low) return void (ci = 1e9)
      const i0 = Math.floor(x / CELL), j0 = Math.floor(z / CELL)
      if (Math.abs(i0 - ci) < 3 && Math.abs(j0 - cj) < 3) return
      ci = i0
      cj = j0
      let k = 0
      for (let j = j0 - reach; j <= j0 + reach; j++) {
        for (let i = i0 - reach; i <= i0 + reach; i++) {
          const far = Math.hypot(i - i0, j - j0) / reach
          if (far > 1 || k >= most) continue
          const gx = (i + hash(i, j, 1)) * CELL, gz = (j + hash(i, j, 2)) * CELL
          const gy = map.heightAt(gx, gz)
          if (gy < 8 || gy > 180) continue
          if (Math.abs(map.heightAt(gx + 4, gz) - gy) + Math.abs(map.heightAt(gx, gz + 4) - gy) > 2.6 || moisture(gx, gz) < 0.3 + hash(i, j, 3) * 0.3) continue
          const size = (0.8 + hash(i, j, 4) * 0.9) * Math.min(1, (1 - far) * 4) // grows in at the edge
          mesh.setMatrixAt(k, m.compose(p.set(gx, gy - 0.1, gz), q.setFromAxisAngle(UP, hash(i, j, 5) * 6.3), s.setScalar(size)))
          const o = (Math.round((gz + half) / cell) * n + Math.round((gx + half) / cell)) * 4
          const lit = 0.55 + (light[o] / 255) * 0.45, h = hash(i, j, 6)
          mesh.setColorAt(k++, c.setRGB(lit * (h > 0.7 ? 1.25 : 1), lit, lit * (h > 0.85 ? 1.3 : 0.9)))
        }
      }
      mesh.count = k
      mesh.visible = k > 0
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor.needsUpdate = true
    },
  }
}

// rich: stronger devices. light: terrain.js bakeLight().
// mood: which kinds grow here, and whether there is grass (moods.js).
export function createFoliage(scene, map, renderer, sun, light, rich, mood) {
  const shapes = KINDS.map((k, i) => k.build(31 + i))
  const plants = KINDS.map((k, i) => (mood.plants.includes(k.name) ? scatter(map, k, 99 + i * 7, light) : new Float32Array(0)))
  const album = createAlbum()
  takePictures(renderer, album, shapes, sun)
  const starts = [] // where each kind begins in the pictures
  const pictures = createPictures(album.texture, plants, starts)
  const felled = [] // { kind, i, size, back }: gone for a while
  let clock = 0
  scene.add(pictures)
  const model = swaying({ vertexColors: true, side: DoubleSide }, 1)
  const near = KINDS.map((k, i) => {
    const most = k.near[rich ? 0 : 1]
    const mesh = new InstancedMesh(shapes[i], model, most)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.setColorAt(0, c.set('#fff'))
    mesh.instanceColor.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.count = 0
    scene.add(mesh)
    return { mesh, most, list: plants[i], found: new Float32Array(1200 * 2) }
  })
  const grass = createGrass(map, light, rich ? 1800 : 500)
  scene.add(grass.mesh)
  const at = new Vector3(1e9, 0, 0)
  const cut = pictures.material.uniforms.cut.value
  const dist = new Float32Array(1200), order = new Uint16Array(1200)

  // The nearest plants of every kind become models. Only looked at again after 15 m.
  function choose(camera, reach) {
    at.copy(camera.position)
    near.forEach((k, kind) => {
      const { list, mesh, most } = k
      const limit = kind === 3 ? reach * 0.6 : reach
      let n = 0
      for (let i = 0; i < list.length; i += STRIDE) {
        const dx = list[i] - at.x, dy = list[i + 1] - at.y, dz = list[i + 2] - at.z
        const d = dx * dx + dy * dy + dz * dz
        if (d < limit * limit && n < order.length) {
          dist[i / STRIDE] = d
          order[n++] = i / STRIDE
        }
      }
      let edge = limit
      if (n > most) {
        order.subarray(0, n).sort((a, b) => dist[a] - dist[b])
        edge = Math.sqrt(dist[order[most]])
        n = most
      }
      cut.setComponent(kind, edge)
      for (let o = 0; o < n; o++) {
        const i = order[o] * STRIDE
        mesh.setMatrixAt(o, m.compose(p.set(list[i], list[i + 1], list[i + 2]), q.setFromAxisAngle(UP, list[i + 3]), s.setScalar(list[i + 4])))
        mesh.setColorAt(o, c.setScalar(list[i + 5]))
      }
      mesh.count = n
      mesh.visible = n > 0
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor.needsUpdate = true
    })
  }

  const place = pictures.geometry.attributes.place
  function setSize(kind, i, size) {
    plants[kind][i + 4] = size
    place.setW(starts[kind] + i / STRIDE, size * KINDS[kind].size)
    place.needsUpdate = true
    at.x = 1e9 // choose again which are models
  }
  let gust = 0
  return {
    // Something went off at (x, z): what grows within r is gone, for 90 s.
    fell(x, z, r, fx) {
      if (felled.length > 400) return
      let most = rich ? 14 : 6
      for (let kind = 0; kind < plants.length; kind++) {
        const list = plants[kind]
        for (let i = 0; i < list.length && most > 0; i += STRIDE) {
          const dx = list[i] - x, dz = list[i + 2] - z
          if (dx > r || dx < -r || dz > r || dz < -r || dx * dx + dz * dz > r * r || list[i + 4] < 0.01) continue
          felled.push({ kind, i, size: list[i + 4], back: clock + 80 + Math.random() * 30 })
          fx.leaves(list[i], list[i + 1], list[i + 2], KINDS[kind].size * list[i + 4] * 0.5, dx, dz)
          setSize(kind, i, 0)
          most--
        }
      }
    },
    dispose: () => album.dispose(),
    restore: () => takePictures(renderer, album, shapes, sun),
    // A jet close to the ground bends what is around it. Called for every jet, every frame.
    gust(x, y, z, speed) {
      if (gust >= GUSTS || y > 420) return
      const high = y - map.heightAt(x, z)
      if (high < 60 && speed > 20) wind.gusts.value[gust++].set(x, y - high * 0.7, z, (1 - high / 60) * Math.min(1.6, speed / 120))
    },
    // detail: the preset's `land`.
    update(time, camera, detail) {
      for (; gust < GUSTS; gust++) wind.gusts.value[gust].w = 0
      gust = 0
      wind.time.value = time % 1000
      clock = time
      if (felled.length && felled[0].back < time) {
        const o = felled.shift()
        setSize(o.kind, o.i, o.size)
      }
      if (at.distanceToSquared(camera.position) > 225) choose(camera, 340 * detail)
      if (mood.blades) grass.update(camera)
    },
  }
}
