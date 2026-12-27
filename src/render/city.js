// The towers of Neon City: exactly the solid boxes of shared/maps.js, in one draw call. Windows, edges and
// roofs glow by themselves.
import { BoxGeometry, Color, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshLambertMaterial } from 'three'

const NEON = ['#ff3fb4', '#3fd8ff', '#ffd23f', '#8f6bff']
export function createCity(scene, map) {
  const list = map.places.filter((p) => p.kind === 'tower')
  if (!list.length) return null
  const g = new BoxGeometry(1, 1, 1)
  const size = new Float32Array(list.length * 3)
  const neon = new Float32Array(list.length * 3)
  const material = new MeshLambertMaterial({ color: '#39406e' })
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('void main() {', 'attribute vec3 size, neon;\nvarying vec3 vAt, vSize, vNeon, vOut;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = (position + 0.5) * size;\nvSize = size;\nvNeon = neon;\nvOut = normal;')
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying vec3 vAt, vSize, vNeon, vOut;\nfloat hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }\nvoid main() {')
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        float far = smoothstep(500.0, 1500.0, vFogDepth);
        if (vNeon.x < 0.0) {
          vec2 at = vec2(abs(vOut.x) > 0.5 ? vAt.z : vAt.x, vAt.y), cell = floor(at / vec2(5.0, 7.0));
          diffuseColor.rgb *= 0.35;
          // A few embers behind the windows.
          totalEmissiveRadiance += vec3(1.2, 0.35, 0.05) * step(0.93, hash21(cell)) * step(abs(vOut.y), 0.5) * (1.0 - far);
        } else if (abs(vOut.y) < 0.5) {
          vec2 at = vec2(abs(vOut.x) > 0.5 ? vAt.z : vAt.x, vAt.y);
          float wide = abs(vOut.x) > 0.5 ? vSize.z : vSize.x;
          vec2 cell = floor(at / vec2(5.0, 7.0)), in1 = fract(at / vec2(5.0, 7.0));
          float lit = step(0.45, hash21(cell + floor(vNeon.xy * 37.0)));
          float pane = step(0.2, in1.x) * step(in1.x, 0.8) * step(0.25, in1.y) * step(in1.y, 0.75);
          vec3 warm = mix(vec3(1.0, 0.82, 0.5), vNeon, step(0.8, hash21(cell * 1.7)));
          totalEmissiveRadiance += warm * mix(lit * pane * 1.1, 0.16, far);
          float edge = min(at.x, wide - at.x), roof = vSize.y - at.y;
          totalEmissiveRadiance += vNeon * (smoothstep(1.5, 0.7, edge) + smoothstep(2.4, 1.4, abs(roof - 5.0))) * 1.9;
        } else {
          vec2 e = min(vAt.xz, vSize.xz - vAt.xz);
          totalEmissiveRadiance += vNeon * smoothstep(2.2, 1.2, min(e.x, e.y)) * 1.9;
        }`)
  }
  const mesh = new InstancedMesh(g, material, list.length)
  const m = new Matrix4()
  list.forEach((p, i) => {
    const b = p.parts[0]
    size.set([b.w, b.h, b.d], i * 3)
    new Color(NEON[p.tone % NEON.length]).toArray(neon, i * 3)
    mesh.setMatrixAt(i, m.makeScale(b.w, b.h, b.d).setPosition(p.x, p.y0 + b.y, p.z))
  })
  g.setAttribute('size', new InstancedBufferAttribute(size, 3))
  g.setAttribute('neon', new InstancedBufferAttribute(neon, 3))
  mesh.computeBoundingSphere()
  mesh.matrixAutoUpdate = false
  scene.add(mesh)
  const rows = new Map(list.map((p, i) => [p.items[0], i]))
  const c = new Color()
  return {
    // Broken: the lights are out and it is black with soot. A negative colour says so to the shader.
    dress(item, stage) {
      const i = rows.get(item)
      const out = stage === 3
      ;(out ? c.setRGB(-1, -1, -1) : c.set(NEON[list[i].tone % NEON.length])).toArray(neon, i * 3)
      g.attributes.neon.needsUpdate = true
    },
  }
}
