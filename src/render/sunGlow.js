// The sun's glow, soft beams and a horizontal streak in one sprite, for presets without the effect
// chain of postfx.js. It sits far behind everything, so hills and clouds cover it by themselves.
import { AdditiveBlending, Color, Mesh, PlaneGeometry, ShaderMaterial } from 'three'
import { SKY } from '../config.js'

export function createSunGlow(scene, sun) {
  const mesh = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { color: { value: new Color(SKY.sunColor) }, time: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = position.xy * 2.0;
        vec4 c = viewMatrix * vec4(modelMatrix[3].xyz, 1.0);
        c.xy += position.xy * vec2(9000.0, 5200.0);
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float time;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * vec2(1.73, 1.0);
        float r = length(p), a = atan(p.y, p.x);
        float beams = 0.5 + 0.5 * sin(a * 7.0 + time * 0.05) * sin(a * 11.0 - time * 0.08 + 1.0);
        float glow = 0.34 * exp(-r * 4.2) + 0.16 * beams * exp(-r * 2.6);
        float streak = 0.42 * exp(-abs(p.y) * 95.0) * exp(-abs(p.x) * 2.3);
        float edge = smoothstep(1.0, 0.6, abs(vUv.x)) * smoothstep(1.0, 0.6, abs(vUv.y));
        gl_FragColor = vec4((color * glow + vec3(0.62, 0.8, 1.0) * streak) * edge, 1.0);
        #include <colorspace_fragment>
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = -5 // after the sky, before the clouds
  scene.add(mesh)
  return {
    mesh,
    update(time, camera) {
      mesh.position.copy(camera.position).addScaledVector(sun, 8000)
      mesh.material.uniforms.time.value = time % 1000
    },
  }
}
