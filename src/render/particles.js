// Smoke, fire, sparks, debris and spray. The graphics chip moves them: a particle is written once when
// it is born, and where it is now follows from its age. All kinds are one draw call.
import {
  Color, CustomBlending, DataTexture, DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, LinearFilter,
  LinearMipmapLinearFilter, Mesh, OneFactor, OneMinusSrcAlphaFactor, BufferAttribute, RGFormat, RepeatWrapping, ShaderMaterial, Vector3,
} from 'three'
import { SKY } from '../config.js'
import { mulberry32 } from '../shared/math.js'

// smoke: soft, lit by the sun. fire: glows, then turns to smoke. spark: a bright streak along its
// flight. chip: a tumbling solid bit. glow: light only.
export const KIND = { SMOKE: 0, FIRE: 1, SPARK: 2, CHIP: 3, GLOW: 4 }
const FLOATS = 20

function puffTexture(n = 128) {
  const rand = mulberry32(3)
  const layer = (c) => { const v = Array.from({ length: c * c }, rand); return (x, y) => {
    const fx = x * c, fy = y * c, ix = Math.floor(fx), iy = Math.floor(fy)
    let near = 9
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const k = ((iy + b + c) % c) * c + ((ix + a + c) % c)
      near = Math.min(near, Math.hypot(ix + a + v[k] - fx, iy + b + v[(k * 7 + 3) % (c * c)] - fy))
    }
    return 1 - Math.min(1, near)
  } }
  const a = layer(5), b = layer(11), c = layer(23)
  const data = new Uint8Array(n * n * 2)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i / n, y = j / n
    data[(j * n + i) * 2] = 255 * Math.min(1, a(x, y) * 0.55 + b(x, y) * 0.3 + c(x, y) * 0.15 + 0.1)
    data[(j * n + i) * 2 + 1] = 255 * Math.min(1, b(x, y) * 0.6 + c(x, y) * 0.5)
  }
  const t = new DataTexture(data, n, n, RGFormat)
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

export class Particles {
  constructor(scene, most, sun) {
    this.most = most
    this.next = 0
    this.first = -1 // the range written since the last upload
    this.count = 0
    this.now = 0
    this.load = 0 // about how many are alive, 0..1 of the most
    this.until = 0 // when the last one alive is gone
    this.data = new InstancedInterleavedBuffer(new Float32Array(most * FLOATS), FLOATS)
    this.data.setUsage(DynamicDrawUsage)
    for (let i = 0; i < most; i++) this.data.array[i * FLOATS + 3] = -1e6
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    ;['birth', 'speed', 'shape', 'from', 'to'].forEach((k, i) => g.setAttribute(k, new InterleavedBufferAttribute(this.data, 4, i * 4)))
    g.instanceCount = most
    this.uniforms = { now: { value: 0 }, puff: { value: puffTexture() }, sun: { value: sun ?? new Vector3(0, 1, 0) }, haze: { value: new Color(SKY.horizon) } }
    this.mesh = new Mesh(g, new ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        attribute vec4 birth; // place, time
        attribute vec4 speed; // m/s, seconds it lives
        attribute vec4 shape; // size at birth and at the end, m/s^2 downwards, drag
        attribute vec4 from;  // colour, kind
        attribute vec4 to;    // colour, a random number
        uniform float now;
        uniform vec3 sun;
        varying vec2 vUv;
        varying vec4 vColor;
        varying vec4 vInfo; // age 0..1, kind, random, distance
        varying vec3 vSun;
        void main() {
          float t = now - birth.w, k = t / speed.w;
          if (k < 0.0 || k >= 1.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
          float drag = max(shape.w, 0.001), slow = (1.0 - exp(-drag * t)) / drag;
          vec3 p = birth.xyz + speed.xyz * slow;
          p.y -= shape.z * (t - slow) / drag;
          int kind = int(from.a + 0.5);
          float size = mix(shape.x, shape.y, sqrt(k));
          vec4 c = viewMatrix * vec4(p, 1.0);
          float far = -c.z;
          // Nothing may fill the screen: close up they stay small and fade.
          size = min(size, far * 0.42);
          vec2 corner = position.xy;
          if (kind == ${KIND.SPARK}) {
            vec3 v = speed.xyz * exp(-drag * t) - vec3(0.0, shape.z * slow, 0.0);
            vec2 dir = (viewMatrix * vec4(v, 0.0)).xy;
            float len = length(dir);
            dir = len > 0.01 ? dir / len : vec2(0.0, 1.0);
            size = max(size * (1.0 - k), far * 0.0011);
            c.xy += dir * corner.y * (size + len * 0.028) + vec2(-dir.y, dir.x) * corner.x * size;
          } else {
            if (kind == ${KIND.CHIP}) size = max(size * (k > 0.8 ? (1.0 - k) * 5.0 : 1.0), far * 0.0009);
            float a = to.a * 6.28 + (kind == ${KIND.CHIP} ? t * (6.0 + to.a * 9.0) : t * (to.a - 0.5) * 0.9);
            vec2 r = vec2(cos(a), sin(a));
            if (kind == ${KIND.CHIP}) corner.y *= abs(cos(t * (5.0 + to.a * 7.0))) * 0.8 + 0.2;
            c.xy += mat2(r.x, r.y, -r.y, r.x) * corner * size;
          }
          vUv = position.xy;
          vColor = vec4(mix(from.rgb, to.rgb, k), kind == ${KIND.SMOKE} ? smoothstep(9.0, 34.0, far) : smoothstep(4.0, 16.0, far));
          vInfo = vec4(k, from.a, to.a, far);
          vSun = (viewMatrix * vec4(sun, 0.0)).xyz;
          gl_Position = projectionMatrix * c;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D puff;
        uniform vec3 haze;
        varying vec2 vUv;
        varying vec4 vColor, vInfo;
        varying vec3 vSun;
        #include <common>
        void main() {
          int kind = int(vInfo.y + 0.5);
          float k = vInfo.x, r = dot(vUv, vUv), alpha = 1.0;
          vec3 col = vColor.rgb;
          if (kind == ${KIND.CHIP}) {
            col *= 0.75 + 0.35 * vSun.y;
          } else if (kind == ${KIND.SPARK} || kind == ${KIND.GLOW}) {
            if (r > 1.0) discard;
            float a = (1.0 - r) * (1.0 - r) * (kind == ${KIND.GLOW} ? 1.0 - k : 1.0);
            col *= a;
            alpha = 0.0; // only adds light
          } else {
            if (r > 1.0) discard;
            vec2 n = texture2D(puff, vUv * 0.33 + vInfo.z * vec2(3.7, 5.3)).rg;
            // Eaten away from the rim as it gets older.
            float body = 1.0 - r + (n.r - 0.55) * 0.95 - k * 0.45;
            alpha = smoothstep(0.02, 0.42, body) * smoothstep(1.0, 0.72, k) * smoothstep(0.0, 0.06, k);
            vec3 up = vec3(vUv + (n.g - 0.5) * 0.5, sqrt(max(0.0, 1.0 - r)));
            float lit = 0.62 + 0.48 * dot(normalize(up), vSun);
            if (kind == ${KIND.FIRE}) {
              float heat = clamp((1.0 - k * 1.5) + (n.r - 0.5) * 0.9 - r * 0.25, 0.0, 1.0);
              vec3 fire = mix(vec3(0.9, 0.12, 0.02), vec3(3.6, 1.7, 0.35), smoothstep(0.15, 0.65, heat));
              fire = mix(fire, vec3(4.2, 3.6, 2.4), smoothstep(0.7, 1.0, heat));
              col = mix(vec3(0.13, 0.12, 0.14) * lit, fire, smoothstep(0.05, 0.35, heat));
            } else col *= lit * (0.85 + n.g * 0.3);
          }
          float far = smoothstep(900.0, 4600.0, vInfo.w);
          alpha *= vColor.a;
          vec3 light = kind == ${KIND.SPARK} || kind == ${KIND.GLOW} ? col * vColor.a * (1.0 - far) : mix(col, haze, far);
          gl_FragColor = vec4(light, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = kind == ${KIND.SPARK} || kind == ${KIND.GLOW} ? vec4(gl_FragColor.rgb, 0.0) : vec4(gl_FragColor.rgb * alpha, alpha);
        }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
    this.mesh.visible = false
    scene.add(this.mesh)
  }

  // late: s until it appears.
  add(kind, x, y, z, vx, vy, vz, life, from, to, c1, c2, fall = 0, drag = 1.5, late = 0) {
    const a = this.data.array, o = this.next * FLOATS
    a[o] = x
    a[o + 1] = y
    a[o + 2] = z
    a[o + 3] = this.now + late
    a[o + 4] = vx
    a[o + 5] = vy
    a[o + 6] = vz
    a[o + 7] = life
    a[o + 8] = from
    a[o + 9] = to
    a[o + 10] = fall
    a[o + 11] = drag
    a[o + 12] = c1[0]
    a[o + 13] = c1[1]
    a[o + 14] = c1[2]
    a[o + 15] = kind
    a[o + 16] = c2[0]
    a[o + 17] = c2[1]
    a[o + 18] = c2[2]
    a[o + 19] = Math.random()
    if (this.first < 0) this.first = this.next
    this.count++
    this.load += 1 / this.most
    this.next = (this.next + 1) % this.most
    this.until = Math.max(this.until, this.now + late + life)
  }

  update(dt) {
    this.now += dt
    this.load *= Math.exp(-dt / 1.4)
    this.uniforms.now.value = this.now
    this.mesh.visible = this.now < this.until
    if (!this.count) return
    // Only what is new goes to the graphics chip.
    const end = this.first + this.count
    this.data.clearUpdateRanges()
    if (this.count >= this.most) this.data.addUpdateRange(0, this.most * FLOATS)
    else {
      this.data.addUpdateRange(this.first * FLOATS, (Math.min(end, this.most) - this.first) * FLOATS)
      if (end > this.most) this.data.addUpdateRange(0, (end - this.most) * FLOATS)
    }
    this.data.needsUpdate = true
    this.first = -1
    this.count = 0
  }
}
