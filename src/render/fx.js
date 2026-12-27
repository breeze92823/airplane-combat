// Every short-lived effect, from fixed pools: nothing is allocated while flying. The particles
// themselves are in particles.js.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, ShaderMaterial, TorusGeometry, Vector3,
} from 'three'
import { KIND, Particles } from './particles.js'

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
  // most: particles alive at once. sun: direction towards it.
  constructor(scene, most, sun) {
    this.density = 1
    this.bits = new Particles(scene, most, sun)

    this.tracers = new InstancedMesh(new BoxGeometry(0.5, 0.5, 1), new MeshBasicMaterial({ color: new Color(3.2, 2.5, 0.9) }), TRACERS)
    this.tracer = Array.from({ length: TRACERS }, () => ({ on: false, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, left: 0 }))
    this.nextTracer = 0

    this.rings = new InstancedMesh(new TorusGeometry(1, 0.035, 4, 32), new MeshBasicMaterial({ color: new Color(2, 1.9, 1.5), transparent: true, opacity: 0.7, depthWrite: false }), RINGS)
    this.ring = Array.from({ length: RINGS }, () => ({ on: false, x: 0, y: 0, z: 0, age: 0 }))
    this.nextRing = 0

    for (const mesh of [this.tracers, this.rings]) {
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
    this.bits.add(KIND.SMOKE, 0, -500, 0, 0, 0, 0, 0.1, 1, 1, SMOKE, SMOKE)
    this.bits.update(0)
    m.makeScale(0, 0, 0)
    for (const mesh of [this.tracers, this.rings]) {
      mesh.setMatrixAt(0, m)
      mesh.count = 1
      mesh.visible = true
    }
  }

  // n of something, fewer on lighter presets.
  many(n) {
    return Math.max(1, Math.round(n * this.density))
  }

  // Small things make room for big ones: true when a lesser effect should be left out.
  crowded() {
    return Math.random() < Math.min(0.85, (this.bits.load - 0.45) * 2.2)
  }

  // land: height of the ground or water below. wet: it is water. wx, wy, wz: what blew up was moving, m/s.
  explosion(x, y, z, size = 1, land = -1e9, wet = true, wx = 0, wy = 0, wz = 0) {
    const b = this.bits
    b.add(KIND.GLOW, x, y, z, 0, 0, 0, 0.22, 26 * size, 46 * size, FLASH, FLASH)
    b.add(KIND.GLOW, x, y, z, 0, 0, 0, 0.7, 34 * size, 20 * size, WARM, WARM)
    for (let i = this.many(13 * size); i > 0; i--) {
      b.add(KIND.FIRE, x + rnd(3), y + rnd(3), z + rnd(3), rnd(40 * size) + wx * 1.4, rnd(36 * size) + 8 + wy * 1.4, rnd(40 * size) + wz * 1.4, 0.7 + Math.random() * 0.8, 4 * size, 13 * size, FIRE, EMBER, -7, 2.8, Math.random() * 0.08)
    }
    for (let i = this.many(9 * size); i > 0; i--) {
      b.add(KIND.SMOKE, x + rnd(6), y + rnd(5), z + rnd(6), rnd(16 * size) + wx * 0.8, rnd(12 * size) + 9 + wy * 0.8, rnd(16 * size) + wz * 0.8, 1.9 + Math.random() * 1.5, 6 * size, 19 * size, SMOKE_DARK, SMOKE, -5, 1.5, 0.12 + Math.random() * 0.3)
    }
    for (let i = this.many(30 * size); i > 0; i--) {
      b.add(KIND.SPARK, x, y, z, rnd(150) + wx, rnd(130) + 25 + wy, rnd(150) + wz, 0.5 + Math.random() * 0.7, 0.55, 0.3, SPARK, EMBER, 45, 1.3)
    }
    for (let i = this.many(12 * size); i > 0; i--) {
      const vx = rnd(85) + wx, vy = rnd(55) + 32 + wy, vz = rnd(85) + wz
      b.add(KIND.CHIP, x, y, z, vx, vy, vz, 1.4 + Math.random(), 1.1, 0.7, PAINT_GREY, SMOKE_DARK, 55, 0.35)
      // Some of them burn and drag smoke behind.
      if (i % 4 === 0) for (let k = 1; k < 7; k++) {
        const t = k * 0.09
        b.add(KIND.SMOKE, x + vx * t, y + vy * t - 27 * t * t, z + vz * t, rnd(2), 3, rnd(2), 0.8, 0.8, 2.6, SMOKE_DARK, SMOKE, 0, 1, t)
      }
    }
    if (y - land < 30) {
      // Close to the ground: a ring of dust, or a column of water.
      for (let i = this.many(wet ? 22 : 16); i > 0; i--) {
        const a = Math.random() * 6.3, k = wet ? 8 + Math.random() * 12 : 34 + Math.random() * 16
        b.add(KIND.SMOKE, x + Math.cos(a) * 4, land + 1, z + Math.sin(a) * 4, Math.cos(a) * k, wet ? 30 + Math.random() * 34 : 4 + Math.random() * 8, Math.sin(a) * k, 1.2 + Math.random() * 0.8, 3, wet ? 7 : 13, wet ? SPRAY : DUST, wet ? SPRAY : DUST, wet ? 42 : 0, wet ? 0.6 : 1.8)
      }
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

  // Bits of skin in the jet's paint, torn off in flight.
  shreds(x, y, z, vx, vy, vz, color, n) {
    for (let i = this.many(n); i > 0; i--) {
      const c = i % 3 ? color : PAINT_GREY
      this.bits.add(KIND.CHIP, x + rnd(2), y + rnd(1.5), z + rnd(2), vx + rnd(42), vy + rnd(32) + 10, vz + rnd(42), 1.6 + Math.random() * 1.4, 0.5 + Math.random() * 1.1, 0.5, c, c, 26, 0.8)
    }
  }
  // Metal hit on a jet flying at (vx, vy, vz): sparks and flakes of its paint. big: a missile.
  struck(x, y, z, vx, vy, vz, color, big) {
    const b = this.bits
    b.add(KIND.GLOW, x, y, z, vx, vy, vz, big ? 0.16 : 0.1, big ? 16 : 5, 3, FLASH, WARM, 0, 0)
    for (let i = this.many(big ? 26 : 10); i > 0; i--) b.add(KIND.SPARK, x, y, z, vx + rnd(55), vy + rnd(55) + 6, vz + rnd(55), 0.25 + Math.random() * 0.3, 0.4, 0.2, SPARK, EMBER, 30, 1)
    this.shreds(x, y, z, vx * 0.85, vy * 0.85, vz * 0.85, color, big ? 16 : 4)
    b.add(KIND.SMOKE, x, y, z, vx * 0.6, vy * 0.6 + 2, vz * 0.6, big ? 1.1 : 0.45, 0.8, big ? 6 : 2.4, SMOKE_DARK, SMOKE, 0, 2)
  }
  // The fire of a jet goes out.
  douse(x, y, z, vx, vy, vz) {
    for (let i = this.many(9); i > 0; i--) this.bits.add(KIND.SMOKE, x + rnd(1), y + rnd(1), z + rnd(1), vx * 0.6 + rnd(6), vy * 0.6 + rnd(6) + 3, vz * 0.6 + rnd(6), 0.9 + Math.random() * 0.5, 1, 5.5, FOAM, SMOKE_WHITE, -2, 1.8, Math.random() * 0.25)
  }
  // A part is back in its place.
  glint(x, y, z, vx, vy, vz) {
    this.bits.add(KIND.GLOW, x, y, z, vx, vy, vz, 0.32, 7, 1.5, GLINT, GLINT, 0, 0)
    for (let i = this.many(6); i > 0; i--) this.bits.add(KIND.GLOW, x, y, z, vx + rnd(14), vy + rnd(14), vz + rnd(14), 0.45, 0.9, 0.2, GLINT, GLINT, 0, 1)
  }
  // Flames and smoke off a falling piece of wreck. still: it lies on the ground.
  burn(x, y, z, vx, vy, vz, k, still) {
    if (Math.random() > 0.35 + this.density * 0.65 || this.crowded()) return
    const b = this.bits
    if (still) {
      b.add(KIND.FIRE, x + rnd(1.5), y, z + rnd(1.5), rnd(2), 7 + Math.random() * 5, rnd(2), 0.6 + Math.random() * 0.3, 2.6 * k + 0.8, 4 * k + 1, FIRE, EMBER, -4, 1)
      b.add(KIND.SMOKE, x + rnd(2), y + 2, z + rnd(2), 3 + rnd(2), 10 + Math.random() * 5, rnd(3), 2.6 + Math.random(), 2.5, 10 * k + 4, SMOKE_DARK, SMOKE, -3, 0.5)
      return
    }
    b.add(KIND.FIRE, x + rnd(1), y + rnd(1), z + rnd(1), vx * 0.5 + rnd(5), vy * 0.5 + rnd(5), vz * 0.5 + rnd(5), 0.3 + Math.random() * 0.25, 1.5 * k + 0.5, 3.6 * k + 0.8, FLAME, EMBER, -6, 3)
    b.add(KIND.SMOKE, x + rnd(1), y + rnd(1), z + rnd(1), vx * 0.25 + rnd(4), vy * 0.25 + rnd(4) + 3, vz * 0.25 + rnd(4), 1.9 + Math.random() * 0.9, 2.2 * k + 0.6, 9 * k + 2, SMOKE_DARK, SMOKE, -2, 1.6, 0.1)
    if (Math.random() < 0.4) b.add(KIND.SPARK, x, y, z, vx * 0.6 + rnd(16), vy * 0.6 + rnd(16), vz * 0.6 + rnd(16), 0.5, 0.4, 0.2, SPARK, EMBER, 24, 1)
  }
  // Something falls into the sea: a column, a crown and drops, then steam. k: how big, 1 = a jet.
  splash(x, z, k, vx = 0, vz = 0) {
    const b = this.bits
    for (let i = this.many(16 * k); i > 0; i--) b.add(KIND.SMOKE, x + rnd(3 * k), 0.8, z + rnd(3 * k), rnd(7) + vx * 0.12, (22 + Math.random() * 40) * Math.sqrt(k), rnd(7) + vz * 0.12, 1.2 + Math.random() * 0.7, 2.2, 6.5 * k + 1.5, FOAM, FOAM, 36, 0.5)
    for (let i = this.many(18 * k); i > 0; i--) {
      const a = Math.random() * 6.283, s = (16 + Math.random() * 16) * k
      b.add(KIND.SMOKE, x + Math.cos(a) * 3 * k, 0.8, z + Math.sin(a) * 3 * k, Math.cos(a) * s + vx * 0.15, 9 + Math.random() * 13 * k, Math.sin(a) * s + vz * 0.15, 0.9 + Math.random() * 0.5, 1.4, 4.5 * k + 1, FOAM, FOAM, 30, 0.9)
    }
    for (let i = this.many(14 * k); i > 0; i--) b.add(KIND.CHIP, x, 1, z, rnd(38 * k) + vx * 0.2, 20 + Math.random() * 42 * k, rnd(38 * k) + vz * 0.2, 1.5, 0.4, 0.25, FOAM, FOAM, 42, 0.3)
    if (k > 0.8) for (let i = this.many(7); i > 0; i--) b.add(KIND.SMOKE, x + rnd(7), 1.5, z + rnd(7), 2 + rnd(2), 5 + Math.random() * 5, rnd(2), 3 + Math.random() * 1.5, 4, 15, FOAM, FOAM, -1, 0.6, 0.4 + Math.random() * 0.9)
  }
  // Earth thrown up where something ploughs in.
  dirt(x, y, z, vx, vz, k) {
    const b = this.bits
    for (let i = this.many(12 * k); i > 0; i--) b.add(KIND.SMOKE, x + rnd(4 * k), y + 1, z + rnd(4 * k), vx + rnd(14), 8 + Math.random() * 17 * k, vz + rnd(14), 1.5 + Math.random(), 2.5, 10 * k + 3, DUST, DUST, 5, 1.5)
    for (let i = this.many(18 * k); i > 0; i--) b.add(KIND.CHIP, x + rnd(3), y + 1, z + rnd(3), vx * 1.2 + rnd(24), 14 + Math.random() * 34 * k, vz * 1.2 + rnd(24), 1.5 + Math.random() * 0.6, 0.35 + Math.random() * 0.7, 0.4, i % 3 ? EARTH : DUST, i % 3 ? EARTH : DUST, 42, 0.3)
  }
  // A bullet in the water.
  plip(x, z) {
    if (this.crowded()) return
    for (let i = this.many(3); i > 0; i--) this.bits.add(KIND.SMOKE, x + rnd(0.5), 0.6, z + rnd(0.5), rnd(2), 11 + Math.random() * 9, rnd(2), 0.55, 0.5, 1.7, FOAM, FOAM, 34, 0.5)
  }
  // Splinters and planks.
  planks(x, y, z, n) {
    for (let i = this.many(n); i > 0; i--) this.bits.add(KIND.CHIP, x + rnd(3), y + rnd(2), z + rnd(3), rnd(30), 10 + Math.random() * 24, rnd(30), 1.6 + Math.random() * 0.6, 0.35 + Math.random() * 0.8, 0.3, WOOD, WOOD, 38, 0.5)
  }
  // Panes: bright, light, falling slowly with a glint now and then.
  glass(x, y, z, n) {
    for (let i = this.many(n); i > 0; i--) {
      const vx = rnd(24), vy = rnd(14) + 6, vz = rnd(24)
      this.bits.add(KIND.CHIP, x + rnd(3), y + rnd(3), z + rnd(3), vx, vy, vz, 1.8 + Math.random(), 0.3 + Math.random() * 0.6, 0.25, PANE, PANE, 30, 0.4)
      if (i % 4 === 0) this.bits.add(KIND.GLOW, x, y, z, vx, vy, vz, 0.8, 1.1, 0.3, GLINT, GLINT, 30, 0.4, Math.random() * 0.5)
    }
  }
  // Dust rolling out from where something came down. r: how wide it was, m.
  collapse(x, y, z, r) {
    for (let i = this.many(8 + r); i > 0; i--) {
      const a = Math.random() * 6.283, k = r * (0.9 + Math.random() * 0.9)
      this.bits.add(KIND.SMOKE, x + Math.cos(a) * r * 0.4, y + 1 + Math.random() * r * 0.3, z + Math.sin(a) * r * 0.4, Math.cos(a) * k, 3 + Math.random() * 7, Math.sin(a) * k, 2.2 + Math.random() * 1.6, r * 0.3, r * 0.95 + 3, RUBBLE, DUST, -1, 1.3)
    }
  }
  // A tall column over a big fire, seen across the whole map.
  plume(x, y, z, k) {
    if (this.crowded()) return
    this.bits.add(KIND.SMOKE, x, y, z, 5 + rnd(2), 19 + Math.random() * 6, 1 + rnd(2), 6.5 + Math.random() * 2, 5 * k + 2, 32 * k + 6, SMOKE_DARK, SMOKE, -1.5, 0.12)
  }
  // A plant blown apart. r: half its height.
  leaves(x, y, z, r, dx, dz) {
    for (let i = this.many(9); i > 0; i--) this.bits.add(KIND.CHIP, x + rnd(r * 0.6), y + r + rnd(r * 0.8), z + rnd(r * 0.6), dx * 1.5 + rnd(13), 6 + Math.random() * 15, dz * 1.5 + rnd(13), 1.8 + Math.random(), 0.5 + Math.random() * 0.6, 0.5, LEAF, LEAF, 13, 1.3)
    for (let i = this.many(3); i > 0; i--) this.bits.add(KIND.CHIP, x, y + r * 0.6, z, rnd(10), 9 + Math.random() * 10, rnd(10), 1.4, 0.9, 0.7, WOOD, WOOD, 36, 0.4)
  }
  // Behind a damaged jet (dark) or a missile.
  smoke(x, y, z, dark) {
    if (Math.random() > this.density || this.crowded()) return
    const b = this.bits
    b.add(KIND.SMOKE, x + rnd(0.4), y + rnd(0.4), z + rnd(0.4), rnd(3), rnd(3) + 2, rnd(3), dark ? 1.4 : 1.1, dark ? 3.1 : 3.4, dark ? 7.5 : 6, dark ? SMOKE_DARK : SMOKE_WHITE, dark ? SMOKE : SMOKE_WHITE)
    if (dark && Math.random() < 0.3) b.add(KIND.SPARK, x, y, z, rnd(14), rnd(14), rnd(14), 0.4, 0.4, 0.2, SPARK, EMBER, 20, 1)
    else if (!dark) b.add(KIND.GLOW, x, y, z, 0, 0, 0, 0.09, 3, 1.5, WARM, WARM)
  }
  // Water thrown up behind a jet that skims the sea; ground: how high above it, m.
  spray(x, z, vx, vz) {
    if (this.crowded()) return
    for (let i = this.many(3); i > 0; i--) {
      this.bits.add(KIND.SMOKE, x + rnd(3.5), 1.2, z + rnd(3.5), vx * 0.3 + rnd(8), 10 + Math.random() * 15, vz * 0.3 + rnd(8), 0.7 + Math.random() * 0.4, 1, 3.8, SPRAY, SPRAY, 34, 1)
    }
    if (Math.random() < this.density) this.bits.add(KIND.CHIP, x + rnd(3), 1, z + rnd(3), vx * 0.35 + rnd(12), 16 + Math.random() * 16, vz * 0.35 + rnd(12), 0.8, 0.28, 0.2, SPRAY, SPRAY, 42, 0.4)
  }
  dust(x, y, z, vx, vz, grass) {
    if (Math.random() > this.density || this.crowded()) return
    const c = grass ? LEAF : DUST
    this.bits.add(KIND.SMOKE, x + rnd(5), y + 1, z + rnd(5), vx * 0.18 + rnd(6), 4 + Math.random() * 7, vz * 0.18 + rnd(6), 1.2, 2, 8, DUST, DUST, 0, 1.4)
    if (grass) for (let i = 0; i < 2; i++) this.bits.add(KIND.CHIP, x + rnd(5), y + 1, z + rnd(5), vx * 0.25 + rnd(10), 10 + Math.random() * 14, vz * 0.25 + rnd(10), 1.5, 0.45, 0.35, c, c, 14, 1.4)
  }
  volcano(o) {
    const b = this.bits
    b.add(KIND.SMOKE, o.x + rnd(40), o.y, o.z + rnd(40), 9 + rnd(4), 34 + Math.random() * 10, rnd(4), 9, 26, 105, ASH, ASH2, -1, 0.12)
    b.add(KIND.GLOW, o.x + rnd(30), o.y + 8, o.z + rnd(30), 0, 0, 0, 1.6, 90, 60, LAVA, LAVA)
    for (let i = this.many(3); i > 0; i--) b.add(KIND.SPARK, o.x + rnd(40), o.y, o.z + rnd(40), rnd(26), 50 + Math.random() * 60, rnd(26), 2.2, 1.6, 0.8, SPARK, EMBER, 38, 0.2)
  }
  // A burst of lava. strength 0..1.
  erupt(o, strength) {
    const b = this.bits
    for (let i = this.many(10); i > 0; i--) b.add(KIND.SPARK, o.x + rnd(45), o.y, o.z + rnd(45), rnd(75), (90 + Math.random() * 110) * strength, rnd(75), 3.4, 3.4, 1.4, SPARK, EMBER, 42, 0.12)
    b.add(KIND.FIRE, o.x + rnd(35), o.y, o.z + rnd(35), rnd(20), 60 + Math.random() * 40, rnd(20), 2.6, 18, 60, FIRE, EMBER, -4, 0.5)
    b.add(KIND.SMOKE, o.x + rnd(35), o.y + 20, o.z + rnd(35), rnd(16), 55 + Math.random() * 25, rnd(16), 8, 36, 150, SMOKE_DARK, ASH2, -1, 0.2, 0.3)
  }
  flares(pose, fx, fy, fz) {
    for (let i = 0; i < 12; i++) {
      const side = i % 2 ? 1 : -1
      const cos = Math.cos(pose.yaw)
      const sin = Math.sin(pose.yaw)
      const out = side * (18 + i * 5)
      const vx = fx * 55 + cos * out, vy = fy * 55 - 6 + rnd(9), vz = fz * 55 - sin * out
      const life = 1.4 + Math.random() * 0.5
      this.bits.add(KIND.GLOW, pose.x, pose.y - 1, pose.z, vx, vy, vz, life, 6.5, 2.5, FLARE, WARM, 22, 0.7)
      for (let k = 1; k < 2 + 7 * this.density; k++) {
        const t = k * 0.13, slow = (1 - Math.exp(-0.7 * t)) / 0.7
        this.bits.add(KIND.SMOKE, pose.x + vx * slow, pose.y - 1 + vy * slow - (22 * (t - slow)) / 0.7, pose.z + vz * slow, rnd(2), 1, rnd(2), 1.1, 0.7, 3, SMOKE_WHITE, SMOKE_WHITE, 0, 1, t)
      }
    }
  }
  // A balloon bursts: cloth in its colour, drifting down.
  confetti(x, y, z, color) {
    this.bits.add(KIND.GLOW, x, y, z, 0, 0, 0, 0.18, 26, 34, WARM, WARM)
    for (let i = this.many(70); i > 0; i--) {
      const white = i % 3 === 0
      this.bits.add(KIND.CHIP, x + rnd(8), y + rnd(9), z + rnd(8), rnd(48), rnd(40) + 8, rnd(48), 2.6 + Math.random() * 1.6, 1.7, 1.1, white ? SPRAY : color, white ? SPRAY : color, 9, 1.7)
    }
    for (let i = this.many(8); i > 0; i--) this.bits.add(KIND.SMOKE, x + rnd(6), y + rnd(6), z + rnd(6), rnd(20), rnd(20), rnd(20), 0.9, 4, 11, SMOKE_WHITE, SMOKE_WHITE, 0, 2.4)
  }
  // What a takedown looks like with a cosmetic from the hangar.
  celebrate(id, x, y, z) {
    this.party(id, x, y, z)
    const colors = [[1, 0.25, 0.3], [1, 0.8, 0.15], [0.25, 0.75, 1], [0.45, 1, 0.45], [0.85, 0.45, 1]]
    if (id === 'b-confetti') for (const c of colors.slice(0, 3)) this.confetti(x + rnd(5), y + rnd(5), z + rnd(5), c)
    else if (id === 'b-fireworks') {
      for (let b = 0; b < 4; b++) {
        const c = colors[(Math.random() * 5) | 0].map((k) => k * 2.4), late = b * 0.22
        const bx = x + rnd(b ? 45 : 0), by = y + 14 + rnd(b ? 26 : 0), bz = z + rnd(b ? 45 : 0)
        for (let i = this.many(46); i > 0; i--) {
          const a = Math.random() * 6.283, h = rnd(1), r = Math.sqrt(1 - h * h) * 62
          this.bits.add(KIND.GLOW, bx, by, bz, Math.cos(a) * r, h * 62, Math.sin(a) * r, 1.1 + Math.random() * 0.4, 3.4, 0.6, c, c, 12, 1.5, late)
        }
      }
    } else if (id === 'b-lightning') {
      const c = [1.1, 1.7, 3.2]
      for (let bolt = 0; bolt < 3; bolt++) {
        let px = x + rnd(6), pz = z + rnd(6)
        for (let i = 0; i < 26; i++) {
          this.bits.add(KIND.GLOW, px, y + i * 6 - 40, pz, 0, 0, 0, 0.16, 7, 3, c, c, 0, 0, bolt * 0.13)
          px += rnd(5)
          pz += rnd(5)
        }
      }
    }
  }
  // More of them: bubbles, a ring of blue light, a golden star.
  party(id, x, y, z) {
    if (id === 'b-bubbles') {
      for (let i = this.many(60); i > 0; i--) {
        const c = [[0.35, 0.9, 1.3], [1.2, 0.5, 1.1], [0.5, 1.2, 0.8]][i % 3]
        this.bits.add(KIND.GLOW, x + rnd(6), y + rnd(6), z + rnd(6), rnd(34), rnd(26) + 8, rnd(34), 2 + Math.random() * 1.4, 1.6, 4.6, c, c, -9, 1.9, Math.random() * 0.25)
      }
    } else if (id === 'b-shock') {
      const c = [0.5, 1.5, 3.4]
      for (let ring = 0; ring < 3; ring++) for (let i = this.many(44); i > 0; i--) {
        const a = Math.random() * 6.283, s = 130 - ring * 22
        this.bits.add(KIND.GLOW, x, y, z, Math.cos(a) * s, rnd(5), Math.sin(a) * s, 0.75, 6, 1.5, c, c, 0, 1.6, ring * 0.2)
      }
      this.bits.add(KIND.GLOW, x, y, z, 0, 0, 0, 0.5, 60, 95, c, c)
    } else if (id === 'b-nova') {
      const c = [3.6, 2.3, 0.5], w = [3.4, 3, 1.8]
      this.bits.add(KIND.GLOW, x, y, z, 0, 0, 0, 1, 70, 20, w, c)
      for (let arm = 0; arm < 8; arm++) {
        const a = (arm / 8) * 6.283, up = arm % 2 ? 0.55 : -0.25
        for (let i = this.many(13); i > 0; i--) this.bits.add(KIND.GLOW, x, y, z, Math.cos(a) * (30 + i * 9), up * (30 + i * 9), Math.sin(a) * (30 + i * 9), 1.3 + Math.random() * 0.4, 5, 0.8, w, c, 6, 1.1)
      }
      for (let i = this.many(40); i > 0; i--) this.bits.add(KIND.CHIP, x, y, z, rnd(60), rnd(50) + 15, rnd(60), 2.6, 0.9, 0.7, c, c, 16, 1)
    }
  }
  // Drifting cargo breaks up.
  crates(x, y, z) {
    this.explosion(x, y, z, 0.5, 0, true)
    for (let i = this.many(26); i > 0; i--) this.bits.add(KIND.CHIP, x + rnd(3), y + 1, z + rnd(3), rnd(34), 18 + Math.random() * 30, rnd(34), 1.9, 1.3, 1, WOOD, WOOD, 38, 0.5)
  }
  // Steam from the catapult along the runway.
  steam(x, y, z, vx, vz) {
    for (let i = this.many(1); i > 0; i--) this.bits.add(KIND.SMOKE, x + rnd(2.5), y, z + rnd(2.5), vx * 0.12 + rnd(7), 3 + Math.random() * 5, vz * 0.12 + rnd(7), 1.1, 1.2, 5, SPRAY, SPRAY, -2, 1.6)
  }
  // Where a bullet hits.
  spark(x, y, z) {
    this.bits.add(KIND.GLOW, x, y, z, 0, 0, 0, 0.1, 6, 3, FLASH, WARM)
    for (let i = this.many(9); i > 0; i--) this.bits.add(KIND.SPARK, x + rnd(2), y + rnd(2), z + rnd(2), rnd(75), rnd(75), rnd(75), 0.3 + Math.random() * 0.2, 0.4, 0.2, SPARK, EMBER, 30, 1)
    if (Math.random() < 0.5) this.bits.add(KIND.CHIP, x, y, z, rnd(30), rnd(30) + 10, rnd(30), 1, 0.5, 0.3, PAINT_GREY, SMOKE_DARK, 45, 0.4)
  }
  // Vapor for devices that do not march it (vapor.js): a wisp off a wing.
  wisp(x, y, z, vx, vy, vz, strength) {
    if (Math.random() > this.density * strength || this.crowded()) return
    this.bits.add(KIND.SMOKE, x + rnd(0.8), y + 0.4, z + rnd(0.8), vx, vy, vz, 0.32, 1.1, 2.4, SPRAY, SPRAY, 0, 1.5)
  }
  // far: m it flies.
  shoot(x, y, z, dx, dy, dz, far = 700) {
    const t = this.tracer[this.nextTracer]
    this.nextTracer = (this.nextTracer + 1) % TRACERS
    t.on = true
    t.x = x
    t.y = y
    t.z = z
    t.dx = dx
    t.dy = dy
    t.dz = dz
    t.left = far / 980
    this.bits.add(KIND.GLOW, x, y, z, dx * 90, dy * 90, dz * 90, 0.055, 3.4, 2, FLASH, WARM)
  }

  update(dt, camera) {
    this.bits.update(dt)
    let n = 0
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
const WARM = [1.5, 0.75, 0.25]
const LAVA = [0.75, 0.16, 0.03]
const FIRE = [3.2, 1.5, 0.3]
const FLAME = [2.2, 0.9, 0.18]
const SPARK = [4.2, 2.6, 0.8]
const EMBER = [1.6, 0.35, 0.06]
const FLARE = [4, 3.3, 2]
const SMOKE_DARK = [0.13, 0.13, 0.16]
const SMOKE = [0.42, 0.43, 0.48]
const SMOKE_WHITE = [0.95, 0.97, 1]
const SPRAY = [0.95, 1, 1]
const GLINT = [0.7, 1.9, 2.6]
const PANE = [0.75, 1.3, 1.5]
const RUBBLE = [0.62, 0.56, 0.5]
const FOAM = [1.5, 1.6, 1.65]
const DUST = [0.85, 0.72, 0.5]
const EARTH = [0.24, 0.15, 0.09]
const WOOD = [0.72, 0.5, 0.28]
const LEAF = [0.35, 0.68, 0.24]
const ASH = [0.3, 0.26, 0.3]
const ASH2 = [0.6, 0.58, 0.64]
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
    const side = new Float32Array(verts)
    for (let i = 0; i < verts; i++) side[i] = i % 2 ? 1 : -1
    g.setAttribute('side', new BufferAttribute(side, 1))
    const mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, side: 2,
      vertexShader: /* glsl */ `
        attribute vec4 color;
        attribute float side;
        varying vec4 vColor;
        varying float vSide;
        void main() {
          vColor = color;
          vSide = side;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vColor;
        varying float vSide;
        void main() {
          float a = vColor.a * (1.0 - vSide * vSide) * 1.35;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor.rgb, min(a, 1.0));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }))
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
