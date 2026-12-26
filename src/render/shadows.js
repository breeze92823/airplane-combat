// Soft shadows under the jets: one draw call, no shadow map, so every device has them. They are drawn
// from the jet's plan and get softer and paler with height. High quality adds a real shadow map around
// the own jet (lighting.js) for its own body and the decks.
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial, Vector3 } from 'three'
import { clamp } from '../shared/math.js'
import { BASE_PARTS } from '../shared/map.js'
import { BASE } from '../shared/tuning.js'

const MAX = 20
const REACH = 150 // m of height at which a shadow is gone
const SIZE = 30 // m, the drawn square

export function createShadows(scene, map, sun) {
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    vertexShader: /* glsl */ `
      attribute vec2 look; // strength, softness in m
      varying vec2 vPlan, vLook;
      void main() {
        vPlan = vec2(position.x, position.z) * ${SIZE.toFixed(1)};
        vLook = look;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vPlan, vLook;
      float swept(vec2 p, float span, float le0, float le1, float te0, float te1) {
        float t = clamp(p.x / span, 0.0, 1.0);
        return max(p.x - span, max(mix(le0, le1, t) - p.y, p.y - mix(te0, te1, t)));
      }
      void main() {
        vec2 p = vec2(abs(vPlan.x), vPlan.y);
        float body = length(vec2(p.x, p.y - clamp(p.y, -9.5, 7.8))) - mix(0.5, 1.9, smoothstep(-10.0, -3.0, p.y));
        float d = min(body, min(swept(p, 8.2, -3.0, 3.0, 5.7, 5.2), swept(p, 4.8, 5.0, 8.2, 8.8, 9.7)));
        float a = (1.0 - smoothstep(-vLook.y, vLook.y, d)) * vLook.x;
        if (a < 0.004) discard;
        gl_FragColor = vec4(0.02, 0.05, 0.12, a);
      }`,
  })
  const mesh = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material, MAX)
  const look = new InstancedBufferAttribute(new Float32Array(MAX * 2), 2).setUsage(DynamicDrawUsage)
  mesh.geometry.setAttribute('look', look)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  mesh.count = 0
  scene.add(mesh)

  const m = new Matrix4()
  const up = new Vector3()
  const right = new Vector3()
  const back = new Vector3()
  const { deck } = BASE_PARTS
  function onDeck(x, z) {
    for (const b of map.bases) {
      const dx = x - b.x, dz = z - b.z
      if (Math.abs(dx) > 160 || Math.abs(dz) > 160) continue
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw)
      if (Math.abs(dx * c - dz * s) < deck.w / 2 && Math.abs(dx * s + dz * c) < deck.d / 2) return true
    }
    return false
  }
  const surface = (x, z) => Math.max(0, map.heightAt(x, z))

  let n = 0
  return {
    begin() {
      n = 0
    },
    // mapped: this jet is already in the real shadow map, which the decks show.
    add(pose, dist, mapped) {
      if (n >= MAX || dist > 900 || pose.y > 700) return
      // Down along the sunlight to whatever is there.
      let deckHere = false
      let ground = 0
      let x = pose.x, z = pose.z
      for (let i = 0; i < 2; i++) {
        deckHere = onDeck(x, z)
        ground = deckHere ? BASE.deck + 0.4 : surface(x, z)
        const fall = Math.max(0, pose.y - ground) / sun.y
        x = pose.x - sun.x * fall
        z = pose.z - sun.z * fall
      }
      const height = pose.y - ground
      if (height > REACH || (deckHere && mapped)) return
      if (!deckHere) ground = surface(x, z)
      if (ground > 1 && !deckHere) up.set(surface(x - 6, z) - surface(x + 6, z), 12, surface(x, z - 6) - surface(x, z + 6)).normalize()
      else up.set(0, 1, 0)
      const cos = Math.cos(pose.yaw), sin = Math.sin(pose.yaw)
      back.set(sin, 0, cos)
      right.crossVectors(up, back).normalize()
      back.crossVectors(right, up)
      right.multiplyScalar(SIZE * Math.max(0.25, Math.abs(Math.cos(pose.roll))))
      back.multiplyScalar(SIZE * Math.max(0.4, Math.cos(pose.pitch)))
      const lift = ground > 0 ? 0.3 : 1.3 // above the waves
      m.makeBasis(right, up, back).setPosition(x + up.x * lift, ground + lift, z + up.z * lift)
      mesh.setMatrixAt(n, m)
      const k = clamp(height / REACH, 0, 1)
      look.setXY(n++, 0.5 * (1 - k) ** 1.5 * clamp((900 - dist) / 300, 0, 1), 0.5 + height * 0.05)
    },
    end() {
      mesh.count = n
      mesh.visible = n > 0
      mesh.instanceMatrix.needsUpdate = true
      look.needsUpdate = true
    },
  }
}
