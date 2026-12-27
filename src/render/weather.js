// Snow, rain, leaves and the like: one cloud of points that travels with the camera and wraps around.
import { BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial, Vector3 } from 'three'

const BOX = 90 // m
// size (m), fall (m/s), sway (m), thin: stretched downwards, colors
const KINDS = {
  snow: { size: 0.5, fall: 5, sway: 2.2, thin: 0, colors: ['#ffffff', '#e8f4ff'] },
  rain: { size: 1.5, fall: 60, sway: 0, thin: 1, colors: ['#bcd8ff', '#9fc4f5'] },
  leaves: { size: 0.9, fall: 4, sway: 5, thin: 0, colors: ['#ff9a3c', '#e0602f', '#ffd05a'] },
  confetti: { size: 0.8, fall: 5, sway: 3.5, thin: 0, colors: ['#ff4f6d', '#ffd23f', '#3fc1ff', '#6fe06f', '#b06cff'] },
  petals: { size: 0.7, fall: 3, sway: 5, thin: 0, colors: ['#ffb7d5', '#ffe3ef', '#ff8fbf'] },
  embers: { size: 0.55, fall: -5, sway: 3, thin: 0, colors: ['#ff8a2a', '#ffcf4a'] },
}
export function createWeather(scene, most) {
  const seed = new Float32Array(most * 3)
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random()
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(seed, 3))
  const color = new BufferAttribute(new Float32Array(most * 3), 3)
  g.setAttribute('color', color)
  const u = { eye: { value: new Vector3() }, time: { value: 0 }, fall: { value: 5 }, sway: { value: 2 }, size: { value: 1 }, thin: { value: 0 }, scale: { value: 500 } }
  const mesh = new Points(g, new ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, vertexColors: true,
    vertexShader: /* glsl */ `
      uniform vec3 eye;
      uniform float time, fall, sway, size, scale;
      varying vec3 vColor;
      varying float vFade;
      void main() {
        vec3 p = position * ${BOX.toFixed(1)};
        p.y -= time * fall * (0.7 + position.x * 0.6);
        p.x += sin(time * 1.3 + position.z * 40.0) * sway;
        p.z += cos(time * 1.1 + position.x * 40.0) * sway;
        p = eye + mod(p - eye, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
        vec4 v = viewMatrix * vec4(p, 1.0);
        vColor = color;
        vFade = smoothstep(${(BOX / 2).toFixed(1)}, ${(BOX * 0.3).toFixed(1)}, -v.z) * smoothstep(2.0, 7.0, -v.z);
        gl_Position = projectionMatrix * v;
        gl_PointSize = size * scale / max(1.0, -v.z);
      }`,
    fragmentShader: /* glsl */ `
      uniform float thin;
      varying vec3 vColor;
      varying float vFade;
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        q.x *= 1.0 + thin * 14.0;
        float a = (1.0 - smoothstep(0.55, 1.0, length(q))) * vFade * mix(0.9, 0.45, thin);
        if (a < 0.02) discard;
        gl_FragColor = vec4(vColor, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.renderOrder = 3
  scene.add(mesh)
  return {
    set(kind) {
      const k = KINDS[kind]
      mesh.visible = !!k
      if (!k) return
      for (const name of ['fall', 'sway', 'size', 'thin']) u[name].value = k[name]
      const list = k.colors.map((c) => new Color(c))
      for (let i = 0; i < most; i++) list[i % list.length].toArray(color.array, i * 3)
      color.needsUpdate = true
    },
    update(time, camera, height) {
      if (!mesh.visible) return
      u.eye.value.copy(camera.position)
      u.time.value = time % 3600
      u.scale.value = height / (2 * Math.tan((camera.fov * Math.PI) / 360))
    },
  }
}
