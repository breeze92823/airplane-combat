// Vapor on a jet that turns hard or goes through the wall of sound: a small cloud marched in the jet's
// own space, on a box around it. For strong devices and jets close by; the others get wisps (fx.wisp).
import { BoxGeometry, Color, Mesh, ShaderMaterial, Vector3 } from 'three'
import { cloudNoise } from './cloudNoise.js'

const BOX = { at: [0, 0.6, 2.4], size: [19, 7.4, 21] } // m, around the jet
let noise = null
const geometry = new BoxGeometry(...BOX.size).translate(...BOX.at)
const v3 = (a) => `vec3(${a.map((x) => x.toFixed(2)).join(', ')})`

// uniforms: pull 0..1 (hard turn), cone 0..1 (through the wall of sound), sun in the jet's space.
export function createVapor() {
  noise ||= cloudNoise(24)
  const uniforms = { noise: { value: noise }, pull: { value: 0 }, cone: { value: 0 }, time: { value: 0 }, eye: { value: new Vector3() }, sun: { value: new Vector3(0, 1, 0) }, white: { value: new Color('#f4fbff') } }
  const mesh = new Mesh(geometry, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vAt;
      void main() {
        vAt = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp sampler3D;
      uniform sampler3D noise;
      uniform float pull, cone, time;
      uniform vec3 eye, sun, white;
      varying vec3 vAt;
      float thick(vec3 p) {
        vec3 flow = vec3(p.x, p.y * 1.6, p.z * 0.55 - time * 34.0) / 13.0;
        float n = texture(noise, flow).r * 0.65 + texture(noise, flow * 2.3).g * 0.35;
        float sum = 0.0;
        if (pull > 0.01) {
          // A sheet that rises off the upper side of the wings and is torn off behind them.
          float x = abs(p.x), t = clamp((x - 1.4) / 6.8, 0.0, 1.0);
          float front = mix(-1.6, 3.6, t), behind = p.z - front;
          float over = p.y - (0.45 + behind * 0.07 - t * 0.2);
          float sheet = smoothstep(0.0, 1.6, behind) * smoothstep(11.0 * (1.1 - t * 0.6), 2.0, behind);
          sheet *= exp(-over * over * 2.6) * smoothstep(8.8, 6.5, x) * smoothstep(0.9, 2.2, x);
          sum += smoothstep(0.62 - pull * 0.45, 1.0, n + 0.25) * sheet * pull * 1.5;
          // Two ropes spinning off the wing roots.
          vec2 r = vec2(x - 2.5 - max(0.0, p.z + 1.0) * 0.05, p.y - 0.75 - max(0.0, p.z) * 0.04);
          sum += exp(-dot(r, r) * 5.5) * smoothstep(-3.0, 0.5, p.z) * smoothstep(12.0, 5.0, p.z) * pull * (0.5 + n) * 1.4;
        }
        if (cone > 0.01) {
          // The cone: a thin shell, widest at its open end.
          float z = p.z + 1.6, r = length(vec2(p.x, (p.y - 0.2) * 1.25));
          float shell = r - (1.8 + max(z, 0.0) * 1.05);
          sum += exp(-shell * shell * 2.4) * smoothstep(0.0, 1.2, z) * smoothstep(7.2, 4.6, z) * cone * (0.35 + n) * 1.7;
        }
        return sum;
      }
      void main() {
        vec3 d = normalize(vAt - eye);
        vec3 lo = ${v3(BOX.at)} - ${v3(BOX.size)} * 0.5, hi = ${v3(BOX.at)} + ${v3(BOX.size)} * 0.5;
        vec3 a = (lo - vAt) / d, b = (hi - vAt) / d, c = max(a, b);
        float end = min(c.x, min(c.y, c.z));
        // Nothing below the wings: from above, the ray ends on them.
        if (d.y < -0.02) end = min(end, (-0.15 - vAt.y) / d.y);
        if (end <= 0.0) discard;
        float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + time * 7.0);
        float step_ = end / 14.0, clear = 1.0, light = 0.0;
        for (int i = 0; i < 14; i++) {
          vec3 p = vAt + d * (float(i) + j) * step_;
          float k = thick(p);
          if (k < 0.01) continue;
          float q = 1.0 - exp(-k * step_ * 0.55);
          light += clear * q * (0.82 + 0.3 * sun.y + 0.12 * p.y * 0.3);
          clear *= 1.0 - q;
          if (clear < 0.04) break;
        }
        float alpha = 1.0 - clear;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(white * light / alpha, alpha * 0.9);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.renderOrder = 3
  mesh.visible = false
  return mesh
}
