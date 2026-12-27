// The boss airship: hull, turrets, engines and core. Drawn where shared/boss.js says it is; the server
// sends the health of its parts. One draw call for the body and one per part that is left.
import { Color, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, SphereGeometry } from 'three'
import { bossAt, BOSS, BOSS_PARTS, bossId, bossPartAt, CORE } from '../shared/boss.js'
import { Builder } from './builder.js'
import { platedMaterial } from './places.js'

const DARK = '#3a3352'
const MAIN = '#7b3fa0'
const TRIM = '#ffb720'

export function hullShape() {
  const b = new Builder()
  const { x: W, y: H, z: L } = BOSS.hull
  const sides = 20
  const rows = [-1, -0.96, -0.84, -0.6, -0.3, 0, 0.3, 0.6, 0.84, 0.97, 1]
  const rings = rows.map((t) => {
    const r = Math.sqrt(Math.max(0.0004, 1 - t * t)) * 0.97
    return { at: [0, 0, t * L], points: Array.from({ length: sides }, (_, k) => { const a = ((k + 0.5) / sides) * Math.PI * 2; return [Math.cos(a) * W * r, Math.sin(a) * H * r, t * L] }) }
  })
  b.tube(rings, (i, k) => (i === 1 || i === 10 ? TRIM : i === 5 || i === 6 ? (k % 5 === 0 ? TRIM : MAIN) : k % 10 < 1 ? TRIM : i % 2 ? MAIN : '#6a3590'))
  // Teeth on the bow: nobody takes it for a passenger ship.
  for (let k = 0; k < 7; k++) {
    const a = Math.PI * (1.18 + k * 0.107)
    b.pole([Math.cos(a) * W * 0.52, Math.sin(a) * H * 0.52, -L * 0.85], [Math.cos(a) * W * 0.5, Math.sin(a) * H * 0.42, -L * 0.99], 3.6, 0.2, '#ffffff', 5)
  }
  for (const s of [-1, 1]) {
    b.box([s * W * 0.52, H * 0.34, -L * 0.8], [9, 7, 3], '#ffffff', { rot: [0, s * 0.5, s * -0.35] })
    b.box([s * W * 0.52, H * 0.32, -L * 0.825], [4, 5, 3], '#ff3b30', { rot: [0, s * 0.5, s * -0.35] })
    // Tail fins and the arms that carry engines and side turrets.
    b.plate([[s * 14, 0, L * 0.68], [s * 52, 4, L * 0.98], [s * 52, 4, L * 1.14], [s * 8, 0, L * 0.98]], [0, 3, 0], TRIM)
    b.pole([s * 28, -6, 66], [s * 46, -8, 66], 4.5, 4.5, DARK, 8)
    b.pole([s * 30, -5, -14], [s * 38, -6, -14], 5, 5, DARK, 8)
  }
  b.plate([[0, 14, L * 0.68], [0, 58, L * 0.98], [0, 58, L * 1.14], [0, 8, L * 0.98]], [3, 0, 0], TRIM)
  b.plate([[0, -14, L * 0.68], [0, -46, L * 0.98], [0, -46, L * 1.1], [0, -8, L * 0.98]], [3, 0, 0], TRIM)
  // The gondola the core hangs in.
  b.box([0, -36, 4], [20, 10, 74], DARK, { top: 1.15 })
  for (let z = -26; z <= 34; z += 10) for (const s of [-1, 1]) b.box([s * 10.6, -35, z], [0.6, 4, 6], '#ffe27a')
  for (const [x, z] of [[-9, -18], [9, -18], [9, 26], [-9, 26]]) b.pole([x, -40, z], [x * 0.7, -62, z * 0.62], 1.1, 1.1, DARK, 6)
  return b.build()
}
const PARTS = {
  turret() {
    const b = new Builder()
    b.pole([0, -15, 0], [0, 1, 0], 9, 7.5, DARK, 12) // down into the hull
    b.pole([0, 1, 0], [0, 7, 0], 7, 3.5, '#ff5a4a', 12)
    for (const s of [-1, 1]) b.pole([s * 2.6, 3.4, -3], [s * 2.6, 4.6, -17], 1.2, 1, '#cfd3d8', 8)
    return b.build()
  },
  engine() {
    const b = new Builder()
    b.pole([0, 0, -15], [0, 0, -9], 5, 11, TRIM, 14)
    b.pole([0, 0, -9], [0, 0, 11], 11, 9.5, DARK, 14)
    b.pole([0, 0, 11], [0, 0, 17], 9.5, 6, '#a08f88', 14)
    for (let k = 0; k < 3; k++) b.box([0, 0, 18.5], [1.6, 27, 1.2], '#f7f9ff', { rot: [0, 0, (k * Math.PI) / 3] })
    return b.build()
  },
  core() {
    const b = new Builder()
    b.pole([0, 9, 0], [0, 14, 0], 7, 11, DARK, 12)
    for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283; b.pole([Math.cos(a) * 14, 9, Math.sin(a) * 14], [Math.cos(a) * 6, -14, Math.sin(a) * 6], 1.3, 0.8, '#cfd3d8', 5) }
    return b.build()
  },
}

export function createBossView(scene, fx, play) {
  const root = new Group()
  root.rotation.order = 'YXZ'
  root.visible = false
  scene.add(root)
  const plated = platedMaterial({})
  let built = false
  const parts = []
  const glow = new Mesh(new SphereGeometry(9, 18, 12), new MeshBasicMaterial({ color: '#ff5a1f' }))
  const shell = new Mesh(new SphereGeometry(15.5, 20, 14), new MeshBasicMaterial({ color: '#8fd8ff', transparent: true, opacity: 0.35, depthWrite: false }))
  function build() {
    built = true
    root.add(new Mesh(hullShape(), plated))
    const shapes = {}
    BOSS_PARTS.forEach((p, i) => {
      const material = new MeshLambertMaterial({ vertexColors: true })
      const mesh = new Mesh((shapes[p.kind] ||= PARTS[p.kind]()), material)
      mesh.position.set(p.x, p.y, p.z)
      if (p.kind === 'turret' && Math.abs(p.x) > 20) mesh.rotation.z = p.x > 0 ? -Math.PI / 2 : Math.PI / 2
      root.add(mesh)
      // What the HUD marks and the aim assist picks, like a jet.
      parts.push({ i, mesh, hit: 0, smoke: 0, look: 0, mark: { id: bossId(i), x: 0, y: 0, z: 0, dist: 0, name: p.name, hp: 100, maxHp: 100, boss: true, wing: false, bot: false, streak: 0, nemesis: false, lock: 0, seen: false } })
    })
    glow.position.copy(parts[CORE].mesh.position)
    shell.position.copy(parts[CORE].mesh.position)
    root.add(glow, shell)
  }
  const at = { x: 0, y: 0, z: 0, yaw: 0 }
  const spot = { x: 0, y: 0, z: 0 }
  const red = new Color('#ff2a10')
  let codes = ''
  let fall = -1 // s since it went down
  let fallFrom = null
  return {
    marks: [], // the parts that can be hurt now; reused every frame
    get here() { return !!codes },
    // Health of everything that is left, 0..1.
    get health() {
      let have = 0, all = 0
      BOSS_PARTS.forEach((p, i) => { all += p.hp; have += (p.hp * (codes ? codes.charCodeAt(i) : 0)) / 100 })
      return have / all
    },
    get left() { return [...codes].filter((c, i) => i !== CORE && c.charCodeAt(0) > 0).length },
    set(next) {
      if (next && !built) build()
      if (!next || !codes) fall = -1
      codes = next
      root.visible = !!codes
    },
    hit(i) { if (parts[i]) parts[i].hit = 1 },
    where: (i) => parts[i]?.mark,
    pop(i, at) {
      const p = bossPartAt(i, at ?? spotOf(), spot)
      if (i === CORE) {
        fall = 0
        fallFrom = null
      }
      if (document.hidden) return
      fx.explosion(p.x, p.y, p.z, i === CORE ? 4 : 2.4, -1e9, false)
      play.explosion(p.x, p.y, p.z, i === CORE ? 3 : 2)
    },
    // A shot at the player, for show: whether it hit, the server has said.
    shootAt(x, y, z) {
      let best = null
      for (const p of parts) if (BOSS_PARTS[p.i].kind === 'turret' && p.mark.hp > 0 && (!best || p.mark.dist < best.mark.dist)) best = p
      if (!best || document.hidden) return
      const m = best.mark, dx = x - m.x, dy = y - m.y, dz = z - m.z, len = Math.hypot(dx, dy, dz) || 1
      fx.shoot(m.x + (dx / len) * 18, m.y + (dy / len) * 18, m.z + (dz / len) * 18, dx / len, dy / len, dz / len)
    },
    update(dt, time, clock, eye, clear) {
      this.marks.length = 0
      if (!codes) return
      bossAt(clock, at)
      let tilt = 0
      if (fall >= 0) {
        // Down it goes: nose first, burning.
        fallFrom ||= { ...at }
        fall += dt
        Object.assign(at, fallFrom)
        at.y -= Math.min(fall * fall * 11, fallFrom.y - 20)
        at.x -= Math.sin(at.yaw) * BOSS.speed * fall
        at.z -= Math.cos(at.yaw) * BOSS.speed * fall
        tilt = -Math.min(0.5, fall * 0.12)
        if (!document.hidden && Math.random() < dt * 9) fx.explosion(at.x + (Math.random() - 0.5) * 60, at.y + (Math.random() - 0.5) * 50, at.z + (Math.random() - 0.5) * 190, 1.2 + Math.random(), -1e9, false)
      }
      root.position.set(at.x, at.y, at.z)
      root.rotation.set(tilt, at.yaw, Math.sin(time * 0.4) * 0.02)
      const shut = this.left > 0
      for (const p of parts) {
        const hp = codes.charCodeAt(p.i), m = p.mark
        bossPartAt(p.i, at, m)
        m.hp = hp
        m.dist = Math.hypot(m.x - eye.x, m.y - eye.y, m.z - eye.z)
        p.mesh.visible = hp > 0
        if ((p.look -= dt) <= 0) {
          p.look = 0.25
          m.seen = m.dist < 2600 && clear(eye, m) // not through a mountain
        }
        p.hit = Math.max(0, p.hit - dt * 5)
        p.mesh.material.emissive.copy(red).multiplyScalar(p.hit * 0.8)
        if (hp > 0 && fall < 0 && (p.i !== CORE || !shut)) this.marks.push(m)
        if (hp > 0 && hp > 45) continue
        p.smoke -= dt
        if (p.smoke > 0 || document.hidden || p.i === CORE) continue
        p.smoke = hp ? 0.14 : 0.1
        fx.smoke(m.x, m.y, m.z, true)
      }
      const core = codes.charCodeAt(CORE) > 0
      glow.visible = core
      glow.scale.setScalar(1 + Math.sin(time * (shut ? 2 : 9)) * 0.08)
      shell.visible = core && shut
    },
  }
  function spotOf() { return at }
}
