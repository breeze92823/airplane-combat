// What moves and reacts in the world: balloons, tanks and cargo to shoot, flocks of birds, the crew and
// hangar door of every base. Only the targets matter to the server; the rest is for show.
import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, MeshBasicMaterial, MeshLambertMaterial, Object3D } from 'three'
import { baseToWorld, BASE_PARTS } from '../shared/map.js'
import { clamp, mulberry32, wrapAngle } from '../shared/math.js'
import { targetAt } from '../shared/targets.js'
import { BASE } from '../shared/tuning.js'
import { Builder } from './builder.js'
import { platedMaterial } from './places.js'

const CLOTH = ['#ff5a4a', '#ffd23f', '#4f8fd9', '#35c46a', '#ff8f3a', '#a35bff']

function balloonShape() {
  const b = new Builder()
  // Twelve gores, light and coloured in turn; the light ones take the balloon's own colour.
  const rows = [[-13, 1.6], [-10.5, 4.2], [-5, 8.6], [1, 10.6], [6, 9.6], [10, 6], [12, 2.4], [12.6, 0.1]]
  for (let r = 1; r < rows.length; r++) for (let k = 0; k < 16; k++) {
    const [y0, r0] = rows[r - 1], [y1, r1] = rows[r], a = (k / 16) * 6.283, c = ((k + 1) / 16) * 6.283
    const P = (y, q, w) => [Math.cos(w) * q, y, Math.sin(w) * q]
    b.quad(P(y0, r0, a), P(y0, r0, c), P(y1, r1, c), P(y1, r1, a), k % 4 < 2 ? '#ffffff' : '#8f8f8f', [0, 0, 0])
  }
  b.box([0, -19.5, 0], [3.4, 2.6, 3.4], '#a97b50')
  for (const [x, z] of [[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]]) b.pole([x, -18.4, z], [x * 0.9, -12.8, z * 0.9], 0.09, 0.09, '#6b4a2e', 3)
  return b.build()
}
function tankShape() {
  const b = new Builder()
  b.pole([0, -3.5, 0], [0, 3, 0], 4.6, 4.6, '#ffffff', 16)
  b.pole([0, 3, 0], [0, 4.2, 0], 4.6, 1.2, '#dfe6f0', 16)
  b.pole([0, 0.4, 0], [0, 1.6, 0], 4.68, 4.68, '#ff5a4a', 16)
  b.pole([4.9, -3.5, 0], [4.9, 3.6, 0], 0.14, 0.14, '#8e9bb0', 4)
  b.pole([0, -3, 4.4], [0, -3, 7], 0.5, 0.5, '#ffb720', 6)
  return b.build()
}
function cargoShape() {
  const b = new Builder()
  b.box([0, -1.2, 0], [9, 1, 9], '#a97b50')
  for (const [x, y, z, c, s] of [[-2, 0.8, -1.6, '#d9a45c', 3], [2, 0.8, 1.2, '#c98a45', 3.2], [1.6, 0.6, -2.6, '#e8b56d', 2.6], [-1.6, 3.4, -0.6, '#4f8fd9', 2.4], [-2.4, 0.6, 2.4, '#ff5a4a', 2.6]]) {
    b.box([x, y, z], [s, s, s], c, { rot: [0, x, 0] })
    b.box([x, y, z], [s * 1.02, s * 0.14, s * 1.02], '#5f4326', { rot: [0, x, 0] })
  }
  b.pole([3.6, -1, 3.6], [3.6, 5.4, 3.6], 0.12, 0.12, '#ffffff', 4)
  b.quad([3.6, 5.3, 3.6], [3.6, 3.9, 3.6], [6, 4.6, 3.6], [6, 4.6, 3.6], '#ff8f3a')
  return b.build()
}

function createTargets(scene, map, fx, play) {
  const material = platedMaterial({ side: DoubleSide }), cloth = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })
  const kinds = { balloon: [balloonShape(), cloth], tank: [tankShape(), material], cargo: [cargoShape(), material] }
  const groups = Object.entries(kinds).map(([kind, [shape, mat]]) => {
    const list = map.targets.filter((t) => t.kind === kind)
    const mesh = new InstancedMesh(shape, mat, list.length)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    list.forEach((t, i) => mesh.setColorAt(i, new Color(kind === 'balloon' ? CLOTH[i % CLOTH.length] : '#ffffff')))
    mesh.frustumCulled = false
    scene.add(mesh)
    return { list, mesh }
  })
  const size = map.targets.map(() => 1) // 0 while it is gone, growing when it comes back
  const at = map.targets.map((t) => ({ t, index: t.index, kind: t.kind, x: t.x, y: t.y, z: t.z, seen: true }))
  const shake = map.targets.map(() => 0)
  const o = new Object3D()
  let mask = -1
  return {
    alive: [], // what can be shot now, with its place; reused every frame
    setMask: (m) => (mask = m | 0),
    hit: (i) => (shake[i] = 1),
    where: (i) => at[i],
    pop(i) {
      const p = at[i]
      size[i] = 0
      if (p.kind === 'balloon') {
        fx.confetti(p.x, p.y, p.z, new Color(CLOTH[i % CLOTH.length]).toArray())
        play.pop(p.x, p.y, p.z)
      } else if (p.kind === 'tank') {
        fx.explosion(p.x, p.y, p.z, 1.5, p.y - 4, false)
        play.explosion(p.x, p.y, p.z, 1.5)
      } else {
        fx.crates(p.x, p.y, p.z)
        play.crack(p.x, p.y, p.z)
      }
    },
    update(dt, time, clock) {
      this.alive.length = 0
      for (const g of groups) {
        g.list.forEach((t, i) => {
          const k = t.index, p = at[k], on = (mask >>> k) & 1
          targetAt(t, clock, p)
          size[k] = on ? Math.min(1, size[k] + dt * 0.8) : 0
          if (on && size[k] > 0.6) this.alive.push(p)
          shake[k] = Math.max(0, shake[k] - dt * 4)
          const s = size[k] * (1 + shake[k] * 0.06)
          o.position.set(p.x, p.y + (t.kind === 'cargo' ? Math.sin(time * 1.1 + k) * 0.45 : 0), p.z)
          if (t.kind === 'tank') o.rotation.set(0, k, 0)
          else o.rotation.set(Math.sin(time * 0.8 + k) * 0.05 + shake[k] * 0.12 * Math.sin(time * 40), time * 0.06 + k, Math.cos(time * 0.7 + k) * 0.05)
          o.scale.setScalar(Math.max(0.0001, s))
          o.updateMatrix()
          g.mesh.setMatrixAt(i, o.matrix)
        })
        g.mesh.instanceMatrix.needsUpdate = true
      }
    },
  }
}

// Birds circle the shores and burst apart when a jet comes close.
const FLOCK = 11
function createBirds(scene, map) {
  const g = new BufferGeometry()
  // Body and two wings; the wing tips flap (second attribute).
  g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, -1, 0.25, 0, 0.8, -0.25, 0, 0.8, 0.1, 0, -0.35, 2.2, 0, 0.5, 0.15, 0, 0.45, -0.1, 0, -0.35, -0.15, 0, 0.45, -2.2, 0, 0.5]), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(27).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  const material = new MeshLambertMaterial({ color: '#ffffff', side: DoubleSide })
  const clock = { value: 0 }
  material.onBeforeCompile = (s) => {
    s.uniforms.flap = clock
    s.vertexShader = s.vertexShader.replace('void main() {', 'uniform float flap;\nvoid main() {')
      .replace('#include <begin_vertex>', 'vec3 transformed = position;\ntransformed.y += abs(position.x) * 0.55 * sin(flap * 9.0 + instanceMatrix[3].x * 0.7 + instanceMatrix[3].z);')
  }
  const homes = map.islands.slice(1, 7).map((v, i) => ({ x: v.x + Math.cos(i * 2.2) * v.r * 0.95, z: v.z + Math.sin(i * 2.2) * v.r * 0.95, y: 26 + (i % 3) * 14, fear: 0, phase: i }))
  const mesh = new InstancedMesh(g, material, homes.length * FLOCK)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.frustumCulled = false
  scene.add(mesh)
  const rand = mulberry32(6)
  const birds = homes.flatMap((h) => Array.from({ length: FLOCK }, () => ({ h, r: 18 + rand() * 42, w: rand() * 6.28, v: 0.22 + rand() * 0.16, y: rand() * 16, ax: rand() - 0.5, ay: rand() * 0.8, az: rand() - 0.5 })))
  const o = new Object3D()
  o.rotation.order = 'YXZ'
  return {
    // jets: places of jets close enough to matter.
    update(dt, time, jets, play) {
      clock.value = time % 1000
      for (const h of homes) {
        let close = false
        for (const j of jets) if (Math.hypot(j.x - h.x, j.y - h.y - 8, j.z - h.z) < 130) close = true
        if (close && h.fear < 0.05) play.birds(h.x, h.y, h.z)
        h.fear = clamp(h.fear + (close ? dt * 2.2 : -dt * 0.16), 0, 1)
      }
      birds.forEach((b, i) => {
        const f = b.h.fear * b.h.fear * (3 - 2 * b.h.fear)
        b.w += b.v * dt * (1 + f * 3)
        const r = b.r + f * 60
        const x = Math.cos(b.w) * r + b.ax * f * 190, z = Math.sin(b.w) * r + b.az * f * 190
        o.position.set(b.h.x + x, b.h.y + b.y + Math.sin(time * 0.7 + i) * 3 + f * (30 + b.ay * 70), b.h.z + z)
        o.rotation.set(0.1 + f * 0.4, Math.atan2(Math.sin(b.w), -Math.cos(b.w)), -0.35)
        o.scale.setScalar(1.5)
        o.updateMatrix()
        mesh.setMatrixAt(i, o.matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}

// Two deck hands and a marshal on every base, and the hangar's door. They answer to the jet parked there.
const CREW = [{ x: -17, z: 88, role: 0 }, { x: 17, z: 97, role: 1 }, { x: -14, z: 60, role: 2 }]
function createCrew(scene, map) {
  const body = new Builder()
  for (const x of [-0.45, 0.45]) body.box([x, 0.75, 0], [0.7, 1.5, 0.8], '#33405c')
  body.box([0, 2.3, 0], [1.7, 1.7, 0.95], '#ff9a2e')
  body.box([0, 2.3, 0], [1.76, 0.3, 1.0], '#fff6c8')
  body.box([0, 3.75, 0], [1.15, 1.15, 1.15], '#f2c79a')
  body.box([0, 4.25, 0], [1.3, 0.5, 1.3], '#e8edf5')
  body.box([0, 3.8, -0.6], [0.9, 0.28, 0.1], '#33405c')
  const arm = new Builder()
  arm.box([0, -0.65, 0], [0.5, 1.6, 0.6], '#ff9a2e')
  arm.box([0, -1.6, 0], [0.46, 0.45, 0.5], '#f2c79a')
  arm.box([0, -2.3, 0], [0.24, 1.1, 0.24], '#ff7a24')
  const material = new MeshLambertMaterial({ vertexColors: true })
  const people = map.bases.flatMap((base) => CREW.map((c) => ({ base, ...c, at: baseToWorld(base, c.x, c.z), wave: 0, duck: 0 })))
  const bodies = new InstancedMesh(body.build(), material, people.length), arms = new InstancedMesh(arm.build(), material, people.length * 2)
  const { hangar } = BASE_PARTS
  const door = new Builder()
  door.box([0, 0, 0], [0.5, 12, 32], '#3b4358')
  for (let i = -2; i <= 2; i++) door.box([0.3, i * 2.4, 0], [0.4, 0.4, 32], '#6c7890')
  const inside = new Builder()
  inside.box([0, 0, 0], [0.2, 12, 32], '#ffe9b8')
  for (let i = -3; i <= 3; i++) inside.box([0.12, 3.6, i * 4.4], [0.1, 0.7, 3], '#ffffff')
  for (const z of [-10, 1, 10]) inside.box([0.14, -3.6, z], [0.1, 4.6, 5], ['#c98a45', '#8e9bb0', '#4f8fd9'][Math.abs(z) % 3])
  const doors = new InstancedMesh(door.build(), platedMaterial(), map.bases.length), rooms = new InstancedMesh(inside.build(), new MeshBasicMaterial({ vertexColors: true }), map.bases.length)
  for (const mesh of [bodies, arms, doors, rooms]) {
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    scene.add(mesh)
  }
  const open = map.bases.map(() => 0)
  const o = new Object3D(), hand = new Object3D()
  o.rotation.order = hand.rotation.order = 'YXZ'
  return {
    // busy: per base, 0 nobody there, 1 a jet is parked, 2 it is taking off or landing.
    update(dt, time, camera, busy) {
      let near = false
      map.bases.forEach((b, i) => {
        if (Math.hypot(b.x - camera.position.x, b.z - camera.position.z) < 900) near = true
        open[i] = clamp(open[i] + (busy[i] ? dt : -dt) * 0.4, 0, 1)
        const s = open[i] * open[i] * (3 - 2 * open[i])
        const p = baseToWorld(b, hangar.x + hangar.w / 2 + 0.75, hangar.z), q = baseToWorld(b, hangar.x + hangar.w / 2 + 0.52, hangar.z)
        o.scale.set(1, Math.max(0.04, 1 - s * 0.94), 1)
        o.position.set(p.x, BASE.deck + 6 + s * 5.6, p.z)
        o.rotation.set(0, b.yaw, 0)
        o.updateMatrix()
        doors.setMatrixAt(i, o.matrix)
        o.scale.setScalar(1)
        o.position.set(q.x, BASE.deck + 6, q.z)
        o.updateMatrix()
        rooms.setMatrixAt(i, o.matrix)
      })
      doors.instanceMatrix.needsUpdate = rooms.instanceMatrix.needsUpdate = true
      bodies.visible = arms.visible = near
      if (!near) return
      people.forEach((p, i) => {
        const state = busy[p.base.index]
        p.wave += ((state === 1 ? 1 : state === 2 ? 0.4 : 0) - p.wave) * Math.min(1, dt * 4)
        p.duck += ((state === 2 ? 1 : 0) - p.duck) * Math.min(1, dt * 5)
        const hop = Math.abs(Math.sin(time * 2.2 + i)) * 0.12 * (1 - p.duck)
        const face = p.base.yaw + (p.role === 2 ? Math.PI : p.role ? Math.PI / 2 : -Math.PI / 2)
        o.position.set(p.at.x, BASE.deck + 0.3 + hop - p.duck * 0.8, p.at.z)
        o.rotation.set(-p.duck * 0.4, wrapAngle(face + Math.sin(time * 0.4 + i) * 0.15), 0)
        o.scale.setScalar(0.82)
        o.updateMatrix()
        bodies.setMatrixAt(i, o.matrix)
        for (const s of [-1, 1]) {
          // The marshal beckons with both arms, the others wave with one; everybody points at a launch.
          const beckon = p.role === 2 ? 2.2 + Math.sin(time * 5) * 0.7 : s > 0 ? 2.4 + Math.sin(time * 7 + i) * 0.45 : 0.15
          const lift = p.duck > 0.5 ? (s > 0 ? 1.57 : 0.4) : 0.12 + beckon * p.wave
          hand.position.set(s * 1.1, 2.9, 0)
          hand.rotation.set(p.duck > 0.5 && s > 0 ? 1.5 : 0, 0, p.duck > 0.5 ? s * 0.4 : s * lift)
          hand.updateMatrix()
          hand.matrix.premultiply(o.matrix)
          arms.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), hand.matrix)
        }
      })
      bodies.instanceMatrix.needsUpdate = arms.instanceMatrix.needsUpdate = true
    },
  }
}

export function createLife(world, map, fx, play) {
  const scene = new Group()
  world.add(scene)
  const targets = createTargets(scene, map, fx, play), birds = createBirds(scene, map), crew = createCrew(scene, map)
  return {
    targets,
    dispose() {
      world.remove(scene)
      scene.traverse((o) => {
        o.geometry?.dispose()
        if (o.isInstancedMesh) o.dispose()
      })
    },
    update(dt, time, clock, camera, jets, busy) {
      targets.update(dt, time, clock)
      birds.update(dt, time, jets, play)
      crew.update(dt, time, camera, busy)
    },
  }
}
