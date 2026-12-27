// Physically based paint and metal for the jets, one draw call per body: the vertices carry their
// surface and the number of their moving part, `motion` how far each part is turned.
import { MeshStandardMaterial, Vector3 } from 'three'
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
vec3 turned(vec3 p, vec3 axis, float a) {
  float c = cos(a), s = sin(a);
  return p * c + cross(axis, p) * s + axis * dot(axis, p) * (1.0 - c);
}
`
const FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D detailMap;
uniform float power;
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

const all = new Set()
export function setJetEnvironment(texture) {
  environment = texture
  for (const m of all) m.envMap = texture
}

// A material per jet, since each has its own `motion`. They all share one compiled program.
export function createJetMaterial(id = 'sparrow') {
  shared.detailMap.value ||= createDetailMap(512)
  const motion = new Float32Array(PARTS)
  const power = { value: 0.5 }
  const m = new MeshStandardMaterial({ vertexColors: true, envMap: environment, envMapIntensity: 0.85 })
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, hingeUniforms(id), { motion: { value: motion }, power })
    shader.vertexShader = VERTEX_HEAD + shader.vertexShader
      .replace('#include <beginnormal_vertex>', /* glsl */ `#include <beginnormal_vertex>
        int id = int(part + 0.5);
        bool petal = id == ${PART.NOZZLE_R} || id == ${PART.NOZZLE_L};
        if (id > 0 && !petal) objectNormal = turned(objectNormal, hingeAxis[id], motion[id]);
        vSurf = surf;
        vPanel = uv;`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        if (petal) transformed.xy = mix(hingeAt[id].xy, transformed.xy, 1.0 + motion[id] * (position.z - ${NOZZLE_Z.toFixed(2)}) / 1.85);
        else if (id > 0) transformed = hingeAt[id] + turned(transformed - hingeAt[id], hingeAxis[id], motion[id]);`)
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${FRAGMENT_HEAD}void main() {`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec4 panel = texture2D(detailMap, vPanel);
        float bare = smoothstep(0.42, 0.75, panel.a) * vSurf.z;
        diffuseColor.rgb *= mix(1.0, panel.b * 1.25, vSurf.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.65, 0.7), bare * 0.55);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.y + (0.8 - panel.b) * 0.7 * vSurf.z, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(vSurf.x, 0.9, bare * 0.55);')
      .replace('#include <normal_fragment_maps>', 'normal = panelNormal(normal, (panel.rg * 2.0 - 1.0) * vSurf.z);')
      // Glow: under 0.5 a steady lamp, above it the engine, as bright as it burns.
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor * (vSurf.w > 0.5 ? 0.35 + power * power * 3.4 : vSurf.w * 5.0);')
  }
  m.userData = { motion, power }
  all.add(m)
  m.addEventListener('dispose', () => all.delete(m))
  return m
}
