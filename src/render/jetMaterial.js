// Physically based paint and metal for the jets, one draw call per body: the vertices carry their
// surface and the number of their moving part, `motion` how far each part is turned.
import { DoubleSide, MeshStandardMaterial, Vector3, Vector4 } from 'three'
import { cutsOf } from './damage.js'
import { createDetailMap } from './detailMap.js'
import { hingesOf, NOZZLE_Z, PART, PARTS } from './jetModel.js'

const shared = { detailMap: { value: null } }
let environment = null // the sky and sea the paint mirrors
const hinges = new Map() // jet id -> uniforms
function hingeUniforms(id) {
  if (!hinges.has(id)) {
    const h = hingesOf(id)
    hinges.set(id, { hingeAt: { value: h.map((x) => new Vector3(...x.at)) }, hingeAxis: { value: h.map((x) => new Vector3(...x.axis)) } })
  }
  return hinges.get(id)
}

const VERTEX_HEAD = /* glsl */ `
attribute vec4 surf;
attribute float part;
uniform float motion[${PARTS}];
varying vec4 vSurf;
varying vec2 vPanel;
uniform vec3 hingeAt[${PARTS}];
uniform vec3 hingeAxis[${PARTS}];
uniform float lost[${PARTS}];
varying vec3 vAt;
vec3 turned(vec3 p, vec3 axis, float a) {
  float c = cos(a), s = sin(a);
  return p * c + cross(axis, p) * s + axis * dot(axis, p) * (1.0 - c);
}
`
const FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D detailMap;
uniform float power;
uniform float harm;     // share of the health that is missing
uniform vec4 wounds;    // right wing, left wing, tail, nose: 0..1
uniform vec4 gone;      // 1 = right tip, left tip, right fin, left fin
uniform vec3 cutAt;
varying vec3 vAt;
varying vec4 vSurf;
varying vec2 vPanel;
// The panel texture has no tangents: they come from how the texture lies on screen.
vec3 panelNormal(vec3 n, vec2 tilt) {
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
  vec2 ux = dFdx(vPanel), uy = dFdy(vPanel);
  vec3 a = cross(py, n), b = cross(n, px);
  vec3 t = a * ux.x + b * uy.x, w = a * ux.y + b * uy.y;
  float len = max(dot(t, t), dot(w, w));
  return len == 0.0 ? n : normalize(n + (t * tilt.x + w * tilt.y) * inversesqrt(len));
}
`

const SOOT = /* glsl */ `
float grain(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cloudy(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(grain(i), grain(i + vec2(1.0, 0.0)), f.x), mix(grain(i + vec2(0.0, 1.0)), grain(i + vec2(1.0, 1.0)), f.x), f.y);
}
`
const all = new Set()
export function setJetEnvironment(texture) {
  environment = texture
  for (const m of all) m.envMap = texture
}

// A material per jet, since each has its own `motion`. They all share one compiled program.
// burnt: for pieces of a wreck (wreck.js): scorched, and dark inside where it broke.
export function createJetMaterial(id = 'sparrow', burnt = false) {
  shared.detailMap.value ||= createDetailMap(512)
  const motion = new Float32Array(PARTS)
  const power = { value: 0.5 }
  const damage = { harm: { value: 0 }, wounds: { value: new Vector4(0, 0, 0, 0) }, gone: { value: new Vector4(0, 0, 0, 0) }, lost: { value: new Float32Array(PARTS) } }
  // Two sides: a broken wing shows its dark inside.
  const m = new MeshStandardMaterial({ vertexColors: true, envMap: environment, envMapIntensity: 0.85, side: DoubleSide })
  if (burnt) {
    m.defines.WRECK = ''
    power.value = 0.1
  }
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, hingeUniforms(id), { motion: { value: motion }, power, cutAt: { value: new Vector3(...cutsOf(id)) } }, damage)
    shader.vertexShader = VERTEX_HEAD + shader.vertexShader
      .replace('#include <beginnormal_vertex>', /* glsl */ `#include <beginnormal_vertex>
        int id = int(part + 0.5);
        bool petal = id == ${PART.NOZZLE_R} || id == ${PART.NOZZLE_L};
        if (id > 0 && !petal) objectNormal = turned(objectNormal, hingeAxis[id], motion[id]);
        vSurf = surf;
        vPanel = uv;`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        if (petal) transformed.xy = mix(hingeAt[id].xy, transformed.xy, 1.0 + motion[id] * (position.z - ${NOZZLE_Z.toFixed(2)}) / 1.85);
        else if (id > 0) transformed = hingeAt[id] + turned(transformed - hingeAt[id], hingeAxis[id], motion[id]) * (1.0 - lost[id]);
        vAt = position;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${FRAGMENT_HEAD}${SOOT}void main() {`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec4 panel = texture2D(detailMap, vPanel);
        float bare = smoothstep(0.42, 0.75, panel.a) * vSurf.z;
        diffuseColor.rgb *= mix(1.0, panel.b * 1.25, vSurf.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.65, 0.7), bare * 0.55);
        #ifdef WRECK
        float soot = cloudy(vPanel * 1.7) * 0.6 + cloudy(vPanel * 4.3 + 7.0) * 0.28 + cloudy(vPanel * 11.0) * 0.12;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.03, 0.03), smoothstep(0.3, 0.68, soot) * 0.88);
        #else
        float ember = 0.0;
        if (harm > 0.002) {
          float jag = (cloudy(vAt.zy * 2.6) + 0.5 * cloudy(vAt.zy * 7.0) - 0.75) * 0.9;
          float outer = abs(vAt.x), rightSide = step(0.0, vAt.x);
          if (mix(gone.y, gone.x, rightSide) > 0.5 && outer > cutAt.x + jag && vAt.y < 0.6) discard;
          if (mix(gone.w, gone.z, rightSide) > 0.5 && outer > 1.0 && vAt.y > cutAt.y + jag && vAt.z > 3.0 + 4.0 * (vAt.y - 0.8) / cutAt.z) discard;
          float paint = step(0.32, vSurf.z);
          float wingR = smoothstep(1.2, 3.4, vAt.x), wingL = smoothstep(1.2, 3.4, -vAt.x);
          float bad = max(max(wounds.x * wingR, wounds.y * wingL), max(wounds.z * smoothstep(2.0, 5.5, vAt.z) * (1.0 - 0.6 * max(wingR, wingL)), wounds.w * smoothstep(-1.0, -4.5, vAt.z)));
          bad = max(bad, harm * harm * 0.55);
          // Soot spreads with the damage, with bare metal at its rim.
          float soot = cloudy(vPanel * 1.7) * 0.6 + cloudy(vPanel * 4.3 + 7.0) * 0.28 + cloudy(vPanel * 11.0) * 0.12;
          float edge = 0.8 - bad * 0.46;
          float black = smoothstep(edge, edge + 0.13, soot) * paint * step(0.12, bad);
          float scraped = smoothstep(edge - 0.07, edge, soot) * (1.0 - black) * paint * step(0.12, bad);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.52, 0.56), scraped * 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.03, 0.03), black * 0.9);
          // Bullet holes: at most one per 0.8 m, dark with a bright torn rim. Gone where they would flicker.
          vec2 cell = vPanel * 5.0, spot = floor(cell);
          float size = max(fwidth(cell.x), fwidth(cell.y));
          float chance = grain(spot + 3.0);
          float d = length(cell - spot - 0.3 - 0.4 * vec2(grain(spot), grain(spot + 9.0))) * 0.8;
          float shown = step(chance, bad * 0.42) * paint * (1.0 - smoothstep(0.12, 0.4, size));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.64, 0.68), shown * (1.0 - smoothstep(0.1, 0.15, d + 0.05 * grain(floor(cell * 9.0)))));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02), shown * (1.0 - smoothstep(0.06, 0.1, d)));
          ember = smoothstep(0.75, 1.0, bad) * smoothstep(edge + 0.1, edge + 0.25, soot) * smoothstep(0.62, 0.85, cloudy(vPanel * 13.0)) * paint;
        }
        #endif
        if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.04, 0.035, 0.035);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.y + (0.8 - panel.b) * 0.7 * vSurf.z, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(vSurf.x, 0.9, bare * 0.55);')
      .replace('#include <normal_fragment_maps>', 'normal = panelNormal(normal, (panel.rg * 2.0 - 1.0) * vSurf.z);')
      // Glow: under 0.5 a steady lamp, above it the engine, as bright as it burns.
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor * (vSurf.w > 0.5 ? 0.35 + power * power * 3.4 : vSurf.w * 5.0);\n#ifndef WRECK\ntotalEmissiveRadiance += vec3(1.5, 0.33, 0.04) * ember * 1.2;\n#endif')
  }
  m.userData = { motion, power, damage }
  all.add(m)
  m.addEventListener('dispose', () => all.delete(m))
  return m
}
