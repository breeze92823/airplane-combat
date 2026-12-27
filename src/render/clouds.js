// Clouds. They fill the same balls that hide jets from missile locks (map.clouds), so what looks like
// cover is cover.
//   High, Ultra  marched through a block of noise at a third of the screen, smoothed over time, and laid
//                into the scene with their real distance, so jets fly in and out of them.
//   others       pictures taken of the same clouds while loading. The far banks are always pictures.
import {
  Color, CustomBlending, DynamicDrawUsage, HalfFloatType, InstancedBufferAttribute, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, NearestFilter,
  OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3, Vector4, WebGLRenderTarget,
} from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { SKY } from '../config.js'
import { mulberry32 } from '../shared/math.js'
import { cloudNoise } from './cloudNoise.js'

const VARIANTS = 4
const HOLES = 5

const CLOUD = /* glsl */ `
precision highp sampler3D;
uniform sampler3D noise;
uniform vec3 sun, sunColor, skyColor;
uniform vec4 holes[${HOLES}]; // where jets flew through: place, size
uniform float time;
// b: a ball, place and size. Flat underneath, billowing on top.
float thick(vec3 p, vec4 b, bool fine) {
  vec3 q = (p - b.xyz) / b.w;
  q.y *= q.y > 0.0 ? 1.15 : 1.9;
  float d = 1.0 - length(q);
  if (d < -0.12) return 0.0;
  vec3 at = p / 210.0 + vec3(time * 0.003, 0.0, 0.0);
  float n = texture(noise, at).r;
  float a = d * 1.5 + (n - 0.62) * 1.15;
  if (fine) a -= (1.0 - texture(noise, p / 74.0 + vec3(0.0, time * 0.006, 0.0)).g) * 0.42 * (1.0 - clamp(d, 0.0, 1.0));
  for (int i = 0; i < ${HOLES}; i++) {
    if (holes[i].w <= 0.0) continue;
    vec3 h = p - holes[i].xyz;
    a -= 1.6 * (1.0 - smoothstep(holes[i].w * 0.3, holes[i].w, length(h)));
  }
  return smoothstep(0.0, 0.42, a);
}
// Marches one ball from t0 to t1. sum: light gathered so far, clear: what still shines through.
void march(vec3 from, vec3 d, vec4 b, float t0, float t1, int steps, float jitter, inout vec3 sum, inout float clear, inout float dist, inout float weight) {
  float step_ = (t1 - t0) / float(steps);
  float toward = dot(d, sun);
  // Bright rims when looking towards the sun.
  float phase = 0.75 + 0.55 * pow(max(toward, 0.0), 6.0) + 0.12 * toward;
  for (int i = 0; i < steps; i++) {
    float t = t0 + (float(i) + jitter) * step_;
    vec3 p = from + d * t;
    float k = thick(p, b, true);
    if (k <= 0.01) continue;
    float shade = thick(p + sun * b.w * 0.16, b, false) * 0.55 + thick(p + sun * b.w * 0.42, b, false) * 0.75;
    float lit = exp(-shade * 1.15) * (1.0 - exp(-k * 5.0) * 0.25);
    float up = clamp((p.y - b.y) / b.w * 0.7 + 0.55, 0.0, 1.0);
    vec3 light = sunColor * lit * phase * 1.25 + skyColor * (0.5 + 0.34 * up);
    float a = 1.0 - exp(-k * step_ * 0.05);
    sum += clear * a * light;
    dist += clear * a * t;
    weight += clear * a;
    clear *= 1.0 - a;
    if (clear < 0.02) return;
  }
}
vec2 ball(vec3 from, vec3 d, vec4 b) {
  vec3 o = from - b.xyz;
  float h = dot(o, d), c = dot(o, o) - b.w * b.w * 1.21, q = h * h - c;
  if (q <= 0.0) return vec2(1.0, -1.0);
  q = sqrt(q);
  return vec2(max(0.0, -h - q), -h + q);
}
`
const FLAT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`

export function createClouds(scene, map, renderer, sun) {
  const common = {
    noise: { value: cloudNoise(32) }, sun: { value: sun }, sunColor: { value: new Color(SKY.sunColor) }, skyColor: { value: new Color('#bcd6f5').lerp(new Color(SKY.hemiSky), 0.35).multiplyScalar(Math.min(1, 0.25 + SKY.sunIntensity * 0.3)) },
    holes: { value: Array.from({ length: HOLES }, () => new Vector4()) }, time: { value: 0 },
  }
  const quad = new FullScreenQuad()
  const balls = map.clouds.map((c) => new Vector4(c.x, c.y, c.z, c.r))
  const far = []
  const rand = mulberry32(5)
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + rand() * 0.3, d = 3300 + rand() * 1100
    far.push(new Vector4(Math.cos(a) * d, 260 + rand() * 520, Math.sin(a) * d, 260 + rand() * 240))
  }

  // --- Pictures ----------------------------------------------------------------------------------
  const S = 256
  const album = new WebGLRenderTarget(S * VARIANTS, S, { type: HalfFloatType, depthBuffer: false, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true })
  // Also after the graphics chip was reset, which empties the album.
  function takePictures() {
    const shot = new ShaderMaterial({
      uniforms: common, vertexShader: FLAT, depthTest: false, depthWrite: false, toneMapped: false,
      fragmentShader: /* glsl */ `
        ${CLOUD}
        varying vec2 vUv;
        void main() {
          float k = floor(vUv.x * ${VARIANTS.toFixed(1)});
          vec2 p = vec2(fract(vUv.x * ${VARIANTS.toFixed(1)}), vUv.y) * 2.0 - 1.0;
          vec4 b = vec4(k * 730.0 + 91.0, 300.0, k * 410.0, 110.0);
          // The picture faces halfway between the sun and sideways, so one side is lit.
          vec3 side = normalize(vec3(sun.z, 0.0, -sun.x)), d = -normalize(vec3(sun.x, 0.12, sun.z) * 0.6 + side * 0.8);
          vec3 right = normalize(cross(d, vec3(0.0, 1.0, 0.0))), up = cross(right, d);
          vec3 from = b.xyz + (right * p.x + up * p.y) * 145.0 - d * 200.0;
          vec3 sum = vec3(0.0);
          float clear = 1.0, dist = 0.0, weight = 0.0;
          march(from, d, b, 60.0, 340.0, 60, 0.5, sum, clear, dist, weight);
          gl_FragColor = vec4(sum, 1.0 - clear);
        }`,
    })
    quad.material = shot
    renderer.setRenderTarget(album)
    quad.render(renderer)
    renderer.setRenderTarget(null)
    shot.dispose()
  }
  takePictures()
  const all = [...far, ...balls]
  const place = new InstancedBufferAttribute(new Float32Array(all.length * 4), 4).setUsage(DynamicDrawUsage)
  const look = new InstancedBufferAttribute(new Float32Array(all.length * 2), 2).setUsage(DynamicDrawUsage)
  const premultiplied = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }
  const pictures = new InstancedMesh(new PlaneGeometry(1, 1), new ShaderMaterial({
    ...premultiplied, fog: true,
    uniforms: { ...UniformsUtils.clone(UniformsLib.fog), album: { value: album.texture }, haze: { value: new Color(SKY.horizon) } },
    vertexShader: /* glsl */ `
      attribute vec4 place;
      attribute vec2 look;
      varying vec2 vUv;
      varying float vFar;
      void main() {
        vec4 c = viewMatrix * vec4(place.xyz, 1.0);
        c.xy += position.xy * place.w * 2.64 * vec2(look.y, 1.0);
        vUv = vec2((uv.x + look.x) / ${VARIANTS.toFixed(1)}, uv.y);
        vFar = -c.z;
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D album;
      uniform vec3 haze;
      varying vec2 vUv;
      varying float vFar;
      #include <common>
      void main() {
        vec4 c = texture2D(album, vUv);
        if (c.a < 0.01) discard;
        c.rgb = mix(c.rgb, haze * c.a, smoothstep(700.0, 5200.0, vFar) * 0.75);
        c *= smoothstep(20.0, 130.0, vFar); // fades instead of being cut by the camera
        // Colours are converted as they are, not already mixed with their transparency.
        gl_FragColor = vec4(c.rgb / max(c.a, 0.001), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb, 1.0) * c.a;
      }`,
  }), all.length)
  pictures.geometry.setAttribute('place', place)
  pictures.geometry.setAttribute('look', look)
  pictures.frustumCulled = false
  pictures.renderOrder = -2
  scene.add(pictures)
  const order = all.map((b, i) => ({ b, i, d: 0 }))
  const seen = new Vector3(1e9, 0, 0)
  function sort(camera) {
    if (seen.distanceToSquared(camera.position) < 100) return
    seen.copy(camera.position)
    for (const o of order) o.d = (o.b.x - seen.x) ** 2 + (o.b.y - seen.y) ** 2 + (o.b.z - seen.z) ** 2
    order.sort((a, b) => b.d - a.d)
    let n = 0
    for (const { b, i } of order) {
      if (volumetric && i >= far.length) continue
      place.setXYZW(n, b.x, b.y, b.z, b.w)
      look.setXY(n++, i % VARIANTS, i % 3 ? 1.12 : -1.25)
    }
    pictures.count = n
    place.needsUpdate = look.needsUpdate = true
  }

  // --- Marched -------------------------------------------------------------------------------------
  let volumetric = false
  let targets = null
  let flip = 0
  let frame = 0
  const size = new Vector2()
  const inverse = new Matrix4()
  const marcher = new ShaderMaterial({
    uniforms: {
      ...common, balls: { value: balls }, inverse: { value: inverse }, eye: { value: new Vector3() }, jitter: { value: 0 }, steps: { value: 10 },
      before: { value: null }, beforeMatrix: { value: new Matrix4() }, trust: { value: 0 }, haze: { value: new Color(SKY.horizon) },
    },
    vertexShader: FLAT, depthTest: false, depthWrite: false, toneMapped: false, glslVersion: '300 es',
    fragmentShader: /* glsl */ `
      ${CLOUD}
      uniform vec4 balls[${balls.length}];
      uniform mat4 inverse, beforeMatrix;
      uniform vec3 eye, haze;
      uniform float jitter, trust;
      uniform int steps;
      uniform sampler2D before;
      in vec2 vUv;
      layout(location = 0) out vec4 outColor;
      layout(location = 1) out vec4 outFar;
      void main() {
        vec4 w = inverse * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
        vec3 d = normalize(w.xyz / w.w - eye);
        // The three nearest balls on this line, front to back.
        vec3 a = vec3(1e9), b = vec3(1e9), c = vec3(1e9); // start, end, number
        for (int i = 0; i < ${balls.length}; i++) {
          vec2 t = ball(eye, d, balls[i]);
          if (t.y <= t.x) continue;
          vec3 h = vec3(t, float(i));
          if (h.x < a.x) { c = b; b = a; a = h; }
          else if (h.x < b.x) { c = b; b = h; }
          else if (h.x < c.x) c = h;
        }
        vec3 sum = vec3(0.0);
        float clear = 1.0, dist = 0.0, weight = 0.0;
        float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + jitter);
        if (a.x < 1e8) march(eye, d, balls[int(a.z)], a.x, a.y, steps, j, sum, clear, dist, weight);
        if (b.x < 1e8 && clear > 0.05) march(eye, d, balls[int(b.z)], b.x, b.y, steps, j, sum, clear, dist, weight);
        if (c.x < 1e8 && clear > 0.05) march(eye, d, balls[int(c.z)], c.x, c.y, steps, j, sum, clear, dist, weight);
        float away = weight > 0.0 ? dist / weight : 9000.0;
        vec4 now = vec4(mix(sum, haze * (1.0 - clear), smoothstep(700.0, 5200.0, away) * 0.75), 1.0 - clear);
        // The same bit of cloud a frame ago.
        vec4 was = beforeMatrix * vec4(eye + d * min(away, 6000.0), 1.0);
        vec2 uv = was.xy / was.w * 0.5 + 0.5;
        float keep = trust * step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        keep *= smoothstep(25.0, 90.0, away);
        outColor = mix(now, texture(before, uv), keep);
        outFar = vec4(weight > 0.02 ? away : 9000.0);
      }`,
  })
  const layer = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    ...premultiplied, toneMapped: false,
    uniforms: { cloud: { value: null }, cloudFar: { value: null }, nearFar: { value: new Vector2() } },
    vertexShader: FLAT,
    fragmentShader: /* glsl */ `
      uniform sampler2D cloud, cloudFar;
      uniform vec2 nearFar;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(cloud, vUv);
        if (c.a < 0.004) discard;
        float z = max(texture2D(cloudFar, vUv).r, nearFar.x);
        gl_FragDepth = clamp((nearFar.y * (z - nearFar.x)) / (z * (nearFar.y - nearFar.x)), 0.0, 1.0);
        gl_FragColor = c;
      }`,
  }))
  layer.frustumCulled = false
  layer.renderOrder = -1
  layer.visible = false
  scene.add(layer)

  const hole = common.holes.value
  let holeAt = 0
  let holeWait = 0
  return {
    setVolumetric(on, steps) {
      volumetric = on
      layer.visible = on
      marcher.uniforms.steps.value = steps
      marcher.uniforms.trust.value = 0
      seen.set(1e9, 0, 0)
      if (!on && targets) {
        for (const t of targets) t.dispose()
        targets = null
      }
    },
    get volumetric() {
      return volumetric
    },
    picture: layer.material.uniforms.cloud, // of this frame; its alpha is what the clouds cover
    dispose() {
      album.dispose()
      common.noise.value.dispose()
      marcher.dispose()
      for (const t of targets ?? []) t.dispose()
    },
    restore() {
      takePictures()
      marcher.uniforms.trust.value = 0
    },
    // The own jet tears a hole that closes again.
    pierce(p, dt) {
      if (!volumetric) return
      for (const h of hole) if (h.w > 0) h.w = h.w > 46 ? 0 : h.w + dt * 11
      holeWait -= dt
      if (holeWait > 0 || !map.inCloud(p)) return
      holeWait = 0.16
      hole[holeAt].set(p.x, p.y, p.z, 20)
      holeAt = (holeAt + 1) % HOLES
    },
    update(time, camera) {
      common.time.value = time % 2000
      sort(camera)
    },
    // Before the scene is drawn.
    prepare(camera) {
      if (!volumetric) return
      renderer.getDrawingBufferSize(size)
      const w = Math.max(2, Math.ceil(size.x / 3)), h = Math.max(2, Math.ceil(size.y / 3))
      if (!targets || targets[0].width !== w || targets[0].height !== h) {
        for (const t of targets ?? []) t.dispose()
        targets = [0, 1].map(() => {
          const t = new WebGLRenderTarget(w, h, { count: 2, type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
          t.textures[1].minFilter = t.textures[1].magFilter = NearestFilter
          return t
        })
        marcher.uniforms.trust.value = 0
      }
      const u = marcher.uniforms
      const from = targets[flip], to = targets[1 - flip]
      flip = 1 - flip
      u.before.value = from.textures[0]
      inverse.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
      u.eye.value.copy(camera.position)
      u.jitter.value = (frame++ * 0.618034) % 1
      quad.material = marcher
      renderer.setRenderTarget(to)
      quad.render(renderer)
      renderer.setRenderTarget(null)
      u.beforeMatrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      u.trust.value = 0.86
      layer.material.uniforms.cloud.value = to.textures[0]
      layer.material.uniforms.cloudFar.value = to.textures[1]
      layer.material.uniforms.nearFar.value.set(camera.near, camera.far)
    },
  }
}
