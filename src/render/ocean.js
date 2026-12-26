// The sea: waves from waveSpectrum.js on a round grid that travels with the camera, the sky mirrored in
// them, and on stronger devices the picture itself (screen-space reflections). The reflections read
// the previous frame (postfx.js `last`), so they need no extra pass over the scene.
import {
  BufferAttribute, BufferGeometry, Color, DataTexture, DynamicDrawUsage, LinearFilter, LinearMipmapLinearFilter, Mesh, RedFormat, RepeatWrapping,
  RGBAFormat, ShaderMaterial, UniformsLib, UniformsUtils,
} from 'three'
import { SEA, SKY } from '../config.js'
import { GRID } from '../shared/map.js'
import { mulberry32 } from '../shared/math.js'
import { createWaves, WAVES } from './waveSpectrum.js'

const HALF = GRID.half
const color = (hex) => ({ value: new Color(hex) })

// A net of soft lines: foam, and the light on the ground of shallow water.
function foamTexture(n = 128) {
  const rand = mulberry32(5), cells = 9
  const px = Array.from({ length: cells * cells }, rand), py = Array.from({ length: cells * cells }, rand)
  const data = new Uint8Array(n * n)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const fx = (i / n) * cells, fy = (j / n) * cells, ix = Math.floor(fx), iy = Math.floor(fy)
      let first = 9, second = 9
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const k = ((iy + b + cells) % cells) * cells + ((ix + a + cells) % cells)
        const d = Math.hypot(ix + a + px[k] - fx, iy + b + py[k] - fy)
        if (d < first) { second = first; first = d } else if (d < second) second = d
      }
      data[j * n + i] = 255 * Math.max(0, 1 - (second - first) * 2.2) ** 1.6
    }
  }
  const t = new DataTexture(data, n, n, RedFormat)
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

// How shallow the water is around the islands: 1 = land, 0 = 40 m deep.
function shoalTexture(map) {
  const N = 384
  const data = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const h = map.heightAt(((i + 0.5) / N) * 2 * HALF - HALF, ((j + 0.5) / N) * 2 * HALF - HALF)
      data[(j * N + i) * 4] = Math.max(0, Math.min(255, (1 + h / 40) * 255))
    }
  }
  const t = new DataTexture(data, N, N, RGBAFormat)
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  return t
}

// Rings around the camera, close together near it and wide apart at the horizon.
function disc(rings, spokes) {
  const pos = new Float32Array((rings * spokes + 1) * 3)
  const index = []
  for (let r = 0; r < rings; r++) {
    const t = (r + 1) / rings
    const radius = 5 * t * rings * 0.35 + SEA.size * t ** 7
    for (let s = 0; s < spokes; s++) {
      const a = ((s + (r % 2) / 2) / spokes) * Math.PI * 2, o = (1 + r * spokes + s) * 3
      pos[o] = Math.cos(a) * radius
      pos[o + 2] = Math.sin(a) * radius
      const A = 1 + r * spokes + s, B = 1 + r * spokes + ((s + 1) % spokes)
      if (!r) index.push(0, B, A)
      else {
        const k = r % 2 // odd rings are turned by half a step
        const a0 = 1 + (r - 1) * spokes + s, b0 = 1 + (r - 1) * spokes + ((s + 1) % spokes)
        if (k) index.push(a0, b0, A, b0, B, A)
        else index.push(a0, B, A, a0, b0, B)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setIndex(index)
  return g
}

const WATER = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray waves;
uniform float time;
const float FRAMES = float(WAVE_FRAMES);
// The sea at a place, between two frames of the loop.
vec4 wave(vec2 p, float shift) {
  float f = fract(time / ${WAVES.seconds.toFixed(1)} + shift) * FRAMES;
  float a = floor(f);
  return mix(texture(waves, vec3(p, a)), texture(waves, vec3(p, mod(a + 1.0, FRAMES))), f - a);
}
`

// last: { color, matrix, on } of postfx.js. rich: reflections of the scene.
function waterMaterial(map, sun, rich, last) {
  const frames = rich ? 32 : 24
  return new ShaderMaterial({
    fog: true,
    defines: { WAVE_FRAMES: frames, ...(rich && { MIRROR: '' }) },
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      waves: { value: createWaves(rich ? 128 : 64, frames) }, foamMap: { value: foamTexture() }, shoal: { value: shoalTexture(map) },
      time: { value: 0 }, sun: { value: sun }, sunColor: color(SKY.sunColor), zenith: color(SKY.zenith), horizon: color(SKY.horizon),
      deep: color(SEA.deep), shallow: color(SEA.shallow), foam: color(SEA.foam),
      lastFrame: last.color, lastMatrix: last.matrix, mirror: last.on,
    },
    vertexShader: /* glsl */ `
      ${WATER}
      uniform sampler2D shoal;
      varying vec3 vAt;
      #include <fog_pars_vertex>
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        float r = length(position.xz);
        float calm = 1.0 - smoothstep(130.0, 480.0, r);
        if (calm > 0.0) {
          float s = texture(shoal, p.xz / ${(HALF * 2).toFixed(1)} + 0.5).r;
          p.y += (wave(p.xz / ${WAVES.tile.toFixed(1)}, 0.0).b * 2.0 - 1.0) * ${WAVES.height.toFixed(2)} * calm * (1.0 - smoothstep(0.45, 0.9, s));
        }
        vAt = p.xyz;
        vec4 mvPosition = viewMatrix * p;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      ${WATER}
      uniform sampler2D foamMap, shoal;
      uniform vec3 sun, sunColor, zenith, horizon, deep, shallow, foam;
      varying vec3 vAt;
      #include <common>
      #include <fog_pars_fragment>
      vec3 sky(vec3 d) {
        return mix(horizon, zenith, smoothstep(0.0, 0.6, d.y));
      }
      #ifdef MIRROR
      uniform sampler2D lastFrame; // the picture of a moment ago; its alpha is the distance
      uniform mat4 lastMatrix;
      uniform float mirror;
      // Follows the mirrored ray until it is behind something in the picture. a: how sure we are.
      vec4 reflection(vec3 from, vec3 d, float start) {
        float t = start, before = 0.0;
        for (int i = 0; i < 18; i++) {
          vec4 c = lastMatrix * vec4(from + d * t, 1.0);
          if (c.w < 1.0) return vec4(0.0);
          vec2 uv = c.xy / c.w * 0.5 + 0.5;
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y > 1.0 || uv.y < 0.0) return vec4(0.0);
          float gap = c.w - textureLod(lastFrame, uv, 0.0).a;
          if (gap > 0.0 && gap < (t - before) * 1.4 + 3.0) {
            // Between the last two steps: halve it a few times.
            float a = before, b = t;
            for (int k = 0; k < 4; k++) {
              float m = (a + b) * 0.5;
              c = lastMatrix * vec4(from + d * m, 1.0);
              uv = c.xy / c.w * 0.5 + 0.5;
              if (c.w > textureLod(lastFrame, uv, 0.0).a) b = m;
              else a = m;
            }
            vec2 e = smoothstep(vec2(0.0), vec2(0.12), uv) * smoothstep(vec2(0.0), vec2(0.12), 1.0 - uv);
            return vec4(min(textureLod(lastFrame, uv, 0.0).rgb, vec3(4.0)), e.x * e.y * (1.0 - smoothstep(500.0, 1100.0, t)));
          }
          before = t;
          t *= 1.38;
        }
        return vec4(0.0);
      }
      #endif
      void main() {
        vec3 eye = vAt - cameraPosition;
        float dist = length(eye);
        eye /= dist;
        vec2 uv = vAt.xz / ${(HALF * 2).toFixed(1)} + 0.5;
        float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        float s = texture2D(shoal, uv).r * inside;
        float open = 1.0 - smoothstep(0.5, 0.95, s);

        // Long swell, and the same sea once more: smaller, turned and at another moment.
        vec4 big = wave(vAt.xz / ${WAVES.tile.toFixed(1)}, 0.0);
        vec4 small = wave(mat2(0.8, 0.6, -0.6, 0.8) * vAt.xz / 61.0, 0.37);
        float soft = 1.0 / (1.0 + dist * 0.0012);
        vec2 slope = ((big.xy - 0.5) * (0.5 + open * 0.5) + (small.xy - 0.5) * 0.9) * ${(WAVES.slope * 2).toFixed(2)};
        vec3 n = normalize(vec3(-slope.x * 1.7 * soft, 1.0, -slope.y * 1.7 * soft));
        float high = (big.b - 0.5) * 2.0;

        // The water itself: colour by depth, brighter where the light comes through a crest.
        vec3 col = mix(deep, shallow, smoothstep(0.05, 0.95, s));
        col *= 0.9 + 0.14 * high * open + (small.b - 0.5) * 0.25;
        float through = pow(max(dot(eye, normalize(vec3(sun.x, 0.0, sun.z))), 0.0), 2.0);
        col += shallow * (max(high, 0.0) * 0.16 * open * (0.4 + through));
        // Light dancing on the sand.
        float net = texture2D(foamMap, vAt.xz / 47.0 + slope * 0.25).r;
        col += net * smoothstep(0.35, 0.9, s) * (1.0 - smoothstep(300.0, 1100.0, dist)) * 0.24;

        // What it mirrors.
        float facing = max(dot(-eye, n), 0.0);
        float fresnel = 0.03 + 0.72 * pow(1.0 - facing, 4.0);
        vec3 r = reflect(eye, n);
        r.y = abs(r.y);
        vec3 seen = sky(r);
        #ifdef MIRROR
        if (mirror > 0.5 && fresnel > 0.06) {
          // Calmer than the waves: broken up into streaks instead of sprinkled everywhere.
          vec3 flat_ = normalize(vec3(n.x * 0.45, 1.0, n.z * 0.45));
          vec3 d = reflect(eye, flat_);
          d.y = max(d.y, 0.01);
          vec4 hit = reflection(vec3(vAt.x, 0.3, vAt.z), normalize(d), 2.0 + dist * 0.02);
          seen = mix(seen, hit.rgb, hit.a);
          fresnel = min(1.0, fresnel + hit.a * 0.12);
        }
        #endif
        col = mix(col, seen, fresnel);
        // The sun: a road of glitter.
        float glint = pow(max(dot(r, sun), 0.0), 90.0) * 0.5 + pow(max(dot(normalize(reflect(eye, normalize(vec3(n.x * 2.2, 1.0, n.z * 2.2)))), sun), 0.0), 420.0) * 3.0;
        col += sunColor * glint * (0.4 + 0.6 * open);

        // Foam: on sharp crests, and in lines that roll up the beaches.
        float lace = texture2D(foamMap, vAt.xz / 19.0 + slope * 0.4).r, wide = texture2D(foamMap, vAt.xz / 83.0).r;
        float white = smoothstep(0.20, 0.5, big.a + small.a * 0.35) * open * (0.35 + lace) * 0.7 * soft;
        float roll = fract((1.0 - s) * 9.0 + time * 0.16 + wide * 0.35);
        float surf = smoothstep(0.80, 0.93, s) * smoothstep(0.55, 0.98, roll) * (0.45 + lace);
        float edge = smoothstep(0.93, 0.985, s + (lace - 0.4) * 0.05 + sin(time * 0.9 + vAt.x * 0.02 + vAt.z * 0.017) * 0.012);
        col = mix(col, foam, clamp(max(max(white, surf * 0.8), edge * 0.9), 0.0, 0.92));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  })
}

// Foam behind jets that skim the water: ribbons that widen and dissolve, all in one mesh.
const POINTS = 30
const WAKES = 6
function createWakes(scene, foamMap, fog) {
  const verts = WAKES * POINTS * 2
  const pos = new BufferAttribute(new Float32Array(verts * 3), 3).setUsage(DynamicDrawUsage)
  const look = new BufferAttribute(new Float32Array(verts * 2), 2).setUsage(DynamicDrawUsage) // side, strength
  const index = []
  const slots = Array.from({ length: WAKES }, (_, k) => {
    for (let i = 0; i < POINTS - 1; i++) { const a = (k * POINTS + i) * 2; index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3) }
    return { key: null, idle: 9, wait: 0, pts: new Float32Array(POINTS * 5) } // x, z, across x, across z, strength
  })
  const age = new Float32Array(WAKES * POINTS).fill(99)
  const g = new BufferGeometry()
  g.setAttribute('position', pos)
  g.setAttribute('look', look)
  g.setIndex(index)
  const mesh = new Mesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, side: 2, fog: true,
    uniforms: { ...UniformsUtils.clone(UniformsLib.fog), foamMap },
    vertexShader: /* glsl */ `
      attribute vec2 look;
      varying vec2 vLook, vAt;
      #include <fog_pars_vertex>
      void main() {
        vLook = look;
        vAt = position.xz;
        vec4 mvPosition = viewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D foamMap;
      varying vec2 vLook, vAt;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        float side = abs(vLook.x);
        float lace = texture2D(foamMap, vAt / 13.0).r + texture2D(foamMap, vAt / 31.0).r * 0.6;
        // Bright along both edges, thinner in the middle.
        float a = (smoothstep(0.45, 0.85, side) * 0.9 + 0.35) * (1.0 - smoothstep(0.85, 1.0, side)) * vLook.y * (0.35 + lace);
        if (a < 0.02) discard;
        gl_FragColor = vec4(vec3(0.97, 1.0, 1.0), min(a, 0.9) * (1.0 - smoothstep(900.0, 1800.0, vFogDepth)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  scene.add(mesh)
  return {
    // Every frame for a jet over water; strength 0..1.
    feed(key, x, z, yaw, strength, dt) {
      const s = slots.find((o) => o.key === key) ?? slots.find((o) => o.idle > 3.4)
      if (!s) return
      const k = slots.indexOf(s)
      if (s.key !== key || s.idle > 0.3) {
        s.key = key
        s.wait = 0
        if (s.idle > 0.3) age.fill(99, k * POINTS, (k + 1) * POINTS)
      }
      s.idle = 0
      s.wait -= dt
      if (s.wait <= 0) {
        s.wait = 0.11
        s.pts.copyWithin(5, 0, (POINTS - 1) * 5)
        age.copyWithin(k * POINTS + 1, k * POINTS, (k + 1) * POINTS - 1)
      }
      s.pts[0] = x
      s.pts[1] = z
      s.pts[2] = Math.cos(yaw)
      s.pts[3] = -Math.sin(yaw)
      s.pts[4] = strength
      age[k * POINTS] = 0
    },
    update(dt) {
      let any = false
      for (let k = 0; k < WAKES; k++) {
        const s = slots[k]
        s.idle += dt
        if (s.idle > 3.6) {
          if (s.key === null) continue
          s.key = null
        }
        any = true
        for (let i = 0; i < POINTS; i++) {
          const o = k * POINTS + i, p = i * 5
          age[o] += dt
          const t = Math.min(1, age[o] / 3.3)
          const wide = 1.5 + 13 * Math.sqrt(t), dead = age[o] > 90
          for (let e = 0; e < 2; e++) {
            const side = e ? 1 : -1
            pos.setXYZ(o * 2 + e, s.pts[p] + s.pts[p + 2] * wide * side, 1.35, s.pts[p + 1] + s.pts[p + 3] * wide * side)
            look.setXY(o * 2 + e, side, dead ? 0 : s.pts[p + 4] * (1 - t) ** 1.3)
          }
        }
      }
      mesh.visible = any
      if (!any) return
      pos.needsUpdate = true
      look.needsUpdate = true
    },
  }
}

export function createOcean(scene, map, sun, rich, last) {
  const material = waterMaterial(map, sun, rich, last)
  const mesh = new Mesh(rich ? disc(64, 112) : disc(44, 72), material)
  mesh.frustumCulled = false
  scene.add(mesh)
  const wakes = createWakes(scene, material.uniforms.foamMap)
  let was = 0
  return {
    wake: wakes.feed,
    foamMap: material.uniforms.foamMap,
    update(time, camera) {
      material.uniforms.time.value = time % 1200 // a whole number of loops
      mesh.position.set(camera.position.x, 0, camera.position.z)
      wakes.update(Math.min(0.1, Math.max(0, time - was)))
      was = time
    },
  }
}
