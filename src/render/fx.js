// Every short-lived effect, from fixed pools: nothing is allocated while flying.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  Quaternion, TorusGeometry, Vector3,
} from 'three'

const PUFFS = 520
const TRACERS = 160
const RINGS = 8
const TRAIL_POINTS = 26
const TRAIL_STEP = 0.045 // s between points

const m = new Matrix4()
const q = new Quaternion()
const p = new Vector3()
const s = new Vector3()
const c = new Color()
const Z = new Vector3(0, 0, 1)
const v = new Vector3()
const rnd = (k) => (Math.random() - 0.5) * 2 * k

export class Fx {
  constructor(scene) {
    this.density = 1
    // Puffs: smoke, fire, debris and spray. Light on top, dark below, so they need no lighting.
    const ball = new IcosahedronGeometry(1, 1)
    const shade = new Float32Array(ball.attributes.position.count * 3)
    for (let i = 0; i < ball.attributes.position.count; i++) shade.fill(0.72 + (ball.attributes.position.getY(i) + 1) * 0.16, i * 3, i * 3 + 3)
    ball.setAttribute('color', new BufferAttribute(shade, 3))
    this.puffs = new InstancedMesh(ball, new MeshBasicMaterial({ vertexColors: true }), PUFFS)
    this.puffs.setColorAt(0, c.set('#fff')) // creates the colour buffer
    this.puffs.instanceColor.setUsage(DynamicDrawUsage)
    this.puff = Array.from({ length: PUFFS }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, from: 1, to: 1, fall: 0, drag: 0, r: 1, g: 1, b: 1, r2: 1, g2: 1, b2: 1 }))
    this.nextPuff = 0

    this.tracers = new InstancedMesh(new BoxGeometry(0.5, 0.5, 1), new MeshBasicMaterial({ color: new Color(3.2, 2.5, 0.9) }), TRACERS)
    this.tracer = Array.from({ length: TRACERS }, () => ({ on: false, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, left: 0 }))
    this.nextTracer = 0

    this.rings = new InstancedMesh(new TorusGeometry(1, 0.035, 4, 32), new MeshBasicMaterial({ color: new Color(2, 1.9, 1.5), transparent: true, opacity: 0.7, depthWrite: false }), RINGS)
    this.ring = Array.from({ length: RINGS }, () => ({ on: false, x: 0, y: 0, z: 0, age: 0 }))
    this.nextRing = 0

    for (const mesh of [this.puffs, this.tracers, this.rings]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      mesh.frustumCulled = false
      mesh.count = 0
      scene.add(mesh)
    }
    this.trails = new Trails(scene, 40)
  }

  // Shows one invisible (zero-size) copy of every effect, so its shader is compiled while loading and
  // not at the first explosion. The next update() hides them again.
  warm() {
    m.makeScale(0, 0, 0)
    for (const mesh of [this.puffs, this.tracers, this.rings]) {
      mesh.setMatrixAt(0, m)
      mesh.count = 1
      mesh.visible = true
    }
  }

  spawnPuff(x, y, z, vx, vy, vz, life, from, to, color, color2, fall = 0, drag = 1.5) {
    const o = this.puff[this.nextPuff]
    this.nextPuff = (this.nextPuff + 1) % PUFFS
    o.on = true
    o.x = x
    o.y = y
    o.z = z
    o.vx = vx
    o.vy = vy
    o.vz = vz
    o.age = 0
    o.life = life
    o.from = from
    o.to = to
    o.fall = fall
    o.drag = drag
    o.r = color[0]
    o.g = color[1]
    o.b = color[2]
    o.r2 = color2[0]
    o.g2 = color2[1]
    o.b2 = color2[2]
  }

  explosion(x, y, z, size = 1, paint = PAINT_GREY) {
    const n = (k) => Math.max(1, Math.round(k * this.density))
    this.spawnPuff(x, y, z, 0, 0, 0, 0.16, 9 * size, 21 * size, FLASH, FLASH)
    for (let i = 0; i < n(18 * size); i++) {
      this.spawnPuff(x + rnd(3), y + rnd(3), z + rnd(3), rnd(46 * size), rnd(46 * size) + 8, rnd(46 * size), 0.45 + Math.random() * 0.5, 5.5 * size, 1, FIRE, EMBER, 0, 2.6)
    }
    for (let i = 0; i < n(16 * size); i++) {
      this.spawnPuff(x + rnd(5), y + rnd(5), z + rnd(5), rnd(24 * size), rnd(18 * size) + 10, rnd(24 * size), 1.1 + Math.random() * 1.1, 4 * size, 8.5 * size, SMOKE_DARK, SMOKE, -5, 1.8)
    }
    for (let i = 0; i < n(12 * size); i++) {
      this.spawnPuff(x, y, z, rnd(85), rnd(60) + 28, rnd(85), 1.2 + Math.random() * 0.8, 1.4, 0.5, paint, paint, 62, 0.4)
    }
    const r = this.ring[this.nextRing]
    this.nextRing = (this.nextRing + 1) % RINGS
    r.on = true
    r.x = x
    r.y = y
    r.z = z
    r.age = 0
    r.size = size
  }

  smoke(x, y, z, dark) {
    if (Math.random() > this.density) return
    this.spawnPuff(x + rnd(0.4), y + rnd(0.4), z + rnd(0.4), rnd(3), rnd(3) + 2, rnd(3), dark ? 0.9 : 0.75, dark ? 1.3 : 0.9, dark ? 4 : 2.8, dark ? SMOKE_DARK : SMOKE_WHITE, dark ? SMOKE : SMOKE_WHITE)
  }
  spray(x, z, vx, vz) {
    if (Math.random() > this.density) return
    this.spawnPuff(x + rnd(3), 0.5, z + rnd(3), vx * 0.25 + rnd(7), 12 + Math.random() * 12, vz * 0.25 + rnd(7), 0.7, 0.9, 2.3, SPRAY, SPRAY, 38, 1)
  }
  volcano(o) {
    this.spawnPuff(o.x + rnd(40), o.y, o.z + rnd(40), 8 + rnd(4), 34 + Math.random() * 10, rnd(4), 8, 20, 62, ASH, ASH2, -1, 0.12)
  }
  flares(pose, fx, fy, fz) {
    for (let i = 0; i < 12; i++) {
      const side = i % 2 ? 1 : -1
      const cos = Math.cos(pose.yaw)
      const sin = Math.sin(pose.yaw)
      const out = side * (18 + i * 5)
      this.spawnPuff(pose.x, pose.y - 1, pose.z, fx * 55 + cos * out, fy * 55 - 6 + rnd(9), fz * 55 - sin * out, 1.3 + Math.random() * 0.5, 2.1, 0.8, FLARE, FLARE, 22, 0.7)
    }
  }
  spark(x, y, z) {
    for (let i = 0; i < 4; i++) this.spawnPuff(x + rnd(2), y + rnd(2), z + rnd(2), rnd(34), rnd(34), rnd(34), 0.22, 1.5, 0.2, FLARE, EMBER)
  }
  shoot(x, y, z, dx, dy, dz) {
    const t = this.tracer[this.nextTracer]
    this.nextTracer = (this.nextTracer + 1) % TRACERS
    t.on = true
    t.x = x
    t.y = y
    t.z = z
    t.dx = dx
    t.dy = dy
    t.dz = dz
    t.left = 0.72
  }

  update(dt, camera) {
    let n = 0
    for (const o of this.puff) {
      if (!o.on) continue
      o.age += dt
      if (o.age >= o.life) {
        o.on = false
        continue
      }
      const t = o.age / o.life
      const keep = Math.max(0, 1 - o.drag * dt)
      o.vx *= keep
      o.vy = o.vy * keep - o.fall * dt
      o.vz *= keep
      o.x += o.vx * dt
      o.y += o.vy * dt
      o.z += o.vz * dt
      // Grow, then shrink away: solid puffs vanish without transparency.
      const size = (o.from + (o.to - o.from) * Math.sqrt(t)) * (t > 0.65 ? (1 - t) / 0.35 : 1)
      m.makeScale(size, size, size)
      m.setPosition(o.x, o.y, o.z)
      this.puffs.setMatrixAt(n, m)
      this.puffs.setColorAt(n++, c.setRGB(o.r + (o.r2 - o.r) * t, o.g + (o.g2 - o.g) * t, o.b + (o.b2 - o.b) * t))
    }
    done(this.puffs, n)
    this.puffs.instanceColor.needsUpdate = true

    n = 0
    for (const t of this.tracer) {
      if (!t.on) continue
      t.left -= dt
      if (t.left <= 0) {
        t.on = false
        continue
      }
      t.x += t.dx * 980 * dt
      t.y += t.dy * 980 * dt
      t.z += t.dz * 980 * dt
      q.setFromUnitVectors(Z, v.set(t.dx, t.dy, t.dz))
      // Thicker with distance, so they never thin out to flickering pixels.
      const w = 0.7 + p.set(t.x, t.y, t.z).distanceTo(camera.position) * 0.0032
      this.tracers.setMatrixAt(n++, m.compose(p, q, s.set(w, w, 17)))
    }
    done(this.tracers, n)

    n = 0
    for (const r of this.ring) {
      if (!r.on) continue
      r.age += dt
      if (r.age > 0.45) {
        r.on = false
        continue
      }
      const k = 1 - (1 - r.age / 0.45) ** 3
      const size = 6 + k * 44 * r.size
      this.rings.setMatrixAt(n++, m.compose(p.set(r.x, r.y, r.z), camera.quaternion, s.set(size, size, size * (1 - k))))
    }
    done(this.rings, n)
    this.trails.update(dt, camera)
  }
}
function done(mesh, n) {
  mesh.count = n
  mesh.visible = n > 0
  mesh.instanceMatrix.needsUpdate = true
}

const FLASH = [4, 3.6, 2.6]
const FIRE = [3.2, 1.5, 0.3]
const EMBER = [0.9, 0.22, 0.06]
const FLARE = [3.4, 2.8, 1.5]
const SMOKE_DARK = [0.16, 0.16, 0.2]
const SMOKE = [0.5, 0.52, 0.58]
const SMOKE_WHITE = [0.92, 0.95, 1]
const SPRAY = [0.95, 1, 1]
const ASH = [0.36, 0.3, 0.36]
const ASH2 = [0.68, 0.66, 0.72]
const PAINT_GREY = [0.5, 0.52, 0.6]

// Contrails: ribbons that face the camera, all in one mesh.
class Trails {
  constructor(scene, max) {
    this.free = []
    this.all = []
    const verts = max * TRAIL_POINTS * 2
    this.pos = new BufferAttribute(new Float32Array(verts * 3), 3).setUsage(DynamicDrawUsage)
    this.col = new BufferAttribute(new Float32Array(verts * 4), 4).setUsage(DynamicDrawUsage)
    const index = []
    for (let t = 0; t < max; t++) {
      const base = t * TRAIL_POINTS * 2
      for (let i = 0; i < TRAIL_POINTS - 1; i++) {
        const a = base + i * 2
        index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
      }
      this.all.push({ slot: t, count: 0, wait: 0, width: 1, alpha: 0, color: [1, 1, 1], pts: new Float32Array(TRAIL_POINTS * 3), used: false })
      this.free.push(this.all[t])
    }
    const g = new BufferGeometry()
    g.setAttribute('position', this.pos)
    g.setAttribute('color', this.col)
    g.setIndex(index)
    const mesh = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: 2 }))
    mesh.frustumCulled = false
    mesh.renderOrder = 1
    scene.add(mesh)
  }
  take(color, width) {
    const t = this.free.pop()
    if (!t) return null
    t.used = true
    t.count = 0
    t.width = width
    t.color = color
    t.alpha = 0
    return t
  }
  give(t) {
    if (!t?.used) return
    t.used = false
    t.count = 0
    this.free.push(t)
  }
  // Moves the head of a trail. alpha: how visible it is right now.
  feed(t, x, y, z, alpha, dt) {
    const a = t.pts
    t.wait -= dt
    if (t.count === 0 || t.wait <= 0) {
      t.wait = TRAIL_STEP
      a.copyWithin(3, 0, (TRAIL_POINTS - 1) * 3)
      t.count = Math.min(TRAIL_POINTS, t.count + 1)
    }
    a[0] = x
    a[1] = y
    a[2] = z
    t.alpha = alpha
  }
  update(dt, camera) {
    const P = this.pos.array
    const K = this.col.array
    const cam = camera.position
    for (const t of this.all) {
      const base = t.slot * TRAIL_POINTS * 2
      const a = t.pts
      for (let i = 0; i < TRAIL_POINTS; i++) {
        const j = Math.min(i, Math.max(0, t.count - 1)) * 3
        const k = Math.min(j + 3, Math.max(0, t.count - 1) * 3)
        const h = j === k ? Math.max(0, j - 3) : j
        // Width: across both the ribbon and the view.
        const tx = a[k] - a[h], ty = a[k + 1] - a[h + 1], tz = a[k + 2] - a[h + 2]
        const vx = a[j] - cam.x, vy = a[j + 1] - cam.y, vz = a[j + 2] - cam.z
        let nx = ty * vz - tz * vy, ny = tz * vx - tx * vz, nz = tx * vy - ty * vx
        const len = Math.hypot(nx, ny, nz) || 1
        const fade = t.used && t.count > 1 ? Math.max(0, 1 - i / (t.count - 1 || 1)) : 0
        const w = (t.width * (0.35 + (1 - fade) * 0.9)) / len
        nx *= w
        ny *= w
        nz *= w
        const o = (base + i * 2) * 3
        P[o] = a[j] + nx
        P[o + 1] = a[j + 1] + ny
        P[o + 2] = a[j + 2] + nz
        P[o + 3] = a[j] - nx
        P[o + 4] = a[j + 1] - ny
        P[o + 5] = a[j + 2] - nz
        const e = (base + i * 2) * 4
        for (let n = 0; n < 8; n += 4) {
          K[e + n] = t.color[0]
          K[e + n + 1] = t.color[1]
          K[e + n + 2] = t.color[2]
          K[e + n + 3] = fade * t.alpha
        }
      }
    }
    this.pos.needsUpdate = true
    this.col.needsUpdate = true
  }
}
