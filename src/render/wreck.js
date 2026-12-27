// What is left of a jet that went down: pieces of its own body that keep its speed, fall burning and
// break up where they land. The server names the ending (shared/wreck.js), the rest is only for show.
// Pieces come from a fixed pool and share the buffers of the jets; nothing is allocated while they fall.
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Euler, Mesh, Quaternion, ShaderMaterial, Vector3 } from 'three'
import { PAINTS } from '../config.js'
import { clamp, mulberry32 } from '../shared/math.js'
import { endingOf } from '../shared/wreck.js'
import { bodyOf } from './jet.js'
import { inPiece, KINDS } from './damage.js'
import { createJetMaterial } from './jetMaterial.js'
import { PART } from './jetModel.js'

const NOSE = 1, BODY = 2, TAIL = 4, WING_R = 8, WING_L = 16, WHOLE = 31
const EACH = [BODY, TAIL, WING_R, WING_L, NOSE]
const GRAVITY = 30 // m/s^2: arcade, like the jets
const DRAG = 0.22
const FAR = 900 // m: beyond this a wreck stays in one piece until it lands
const FALL = 4.2 // s a wreck may take to the ground; higher up it blows apart in the air

// mask: the pieces to keep, or the name of a small part (damage.js).
// --- Cutting up the jet ---------------------------------------------------------------------------------
const NONE = []
const cuts = new Map() // look/mask -> { geometry, centre }
const splits = new Map() // jet -> which piece each triangle belongs to
function split(id, g) {
  if (splits.has(id)) return splits.get(id)
  const at = g.attributes.position.array, part = g.attributes.part.array, index = g.index.array
  const n = Math.min(g.index.count, g.drawRange.count) / 3
  const out = new Uint8Array(n)
  for (let t = 0; t < n; t++) {
    let x = 0, y = 0, z = 0
    for (let k = 0; k < 3; k++) {
      const i = index[t * 3 + k] * 3
      x += at[i] / 3
      y += at[i + 1] / 3
      z += at[i + 2] / 3
    }
    const p = part[index[t * 3]]
    const tail = p === PART.STAB_R || p === PART.STAB_L || p === PART.RUDDER_R || p === PART.RUDDER_L || (y > 0.9 && z > 3.1) || (Math.abs(x) < 2.64 && z > 4.2)
    out[t] = tail ? TAIL : Math.abs(x) > 2.64 ? (x > 0 ? WING_R : WING_L) : z < -1.2 ? NOSE : BODY
  }
  splits.set(id, out)
  return out
}
// without: names of small parts it had lost before.
export function cut(paint, id, mask, without = NONE) {
  const key = `${id}/${paint % PAINTS.length}/${mask}${without.length ? `/${without.join()}` : ''}`
  let c = cuts.get(key)
  if (c) return c
  const g = bodyOf(paint, id)
  const from = g.index.array, at = g.attributes.position.array, part = g.attributes.part.array
  const of = split(id, g), small = typeof mask === 'string'
  const mean = (t, k) => (at[from[t] * 3 + k] + at[from[t + 1] * 3 + k] + at[from[t + 2] * 3 + k]) / 3
  const within = (kind, t) => inPiece(kind, id, mean(t * 3, 0), mean(t * 3, 1), mean(t * 3, 2), part[from[t * 3]])
  const wanted = (t) => (small ? within(mask, t) : of[t] & mask && !without.some((kind) => within(kind, t)))
  const index = []
  const centre = new Vector3()
  for (let t = 0; t < of.length; t++) if (wanted(t)) for (let k = 0; k < 3; k++) {
    const i = from[t * 3 + k]
    index.push(i)
    centre.x += at[i * 3]
    centre.y += at[i * 3 + 1]
    centre.z += at[i * 3 + 2]
  }
  centre.divideScalar(index.length)
  const geometry = new BufferGeometry()
  for (const k of ['position', 'normal', 'uv', 'surf', 'part', 'color']) geometry.setAttribute(k, g.attributes[k])
  geometry.setIndex(new BufferAttribute(new Uint16Array(index), 1))
  geometry.boundingSphere = g.boundingSphere
  cuts.set(key, (c = { geometry, centre }))
  return c
}
// All pieces of a look ahead of time, one per idle moment, so that nobody's end makes the picture stop.
const idle = typeof requestIdleCallback === 'function' ? (f) => requestIdleCallback(f, { timeout: 4000 }) : (f) => setTimeout(f, 60)
const queue = []
export function prepare(paint, id) {
  if (cuts.has(`${id}/${paint % PAINTS.length}/${WHOLE}`) || queue.some((q) => q[0] === paint && q[1] === id)) return
  const masks = [WHOLE, ...EACH, WHOLE & ~WING_R, WHOLE & ~WING_L, WHOLE & ~NOSE, BODY | NOSE, ...KINDS]
  const start = !queue.length
  for (const m of masks) queue.push([paint, id, m])
  const next = () => {
    const q = queue.shift()
    if (q) cut(...q)
    if (queue.length) idle(next)
  }
  if (start) idle(next)
}
const materials = new Map()
function burntMaterial(id) {
  if (!materials.has(id)) materials.set(id, createJetMaterial(id, true))
  return materials.get(id)
}

// --- Marks on the ground: small patches draped over the land, one draw call --------------------------------
const PATCHES = 14, GRID = 6
class Scorch {
  constructor(scene, map) {
    this.map = map
    const n = PATCHES * GRID * GRID
    const g = new BufferGeometry()
    this.at = new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage)
    this.look = new BufferAttribute(new Float32Array(n * 4), 4).setUsage(DynamicDrawUsage) // u, v, born, random
    const index = []
    for (let p = 0; p < PATCHES; p++) for (let j = 0; j < GRID - 1; j++) for (let i = 0; i < GRID - 1; i++) {
      const a = p * GRID * GRID + j * GRID + i
      index.push(a, a + GRID, a + 1, a + 1, a + GRID, a + GRID + 1)
    }
    g.setAttribute('position', this.at)
    g.setAttribute('look', this.look)
    g.setIndex(index)
    this.now = { value: 0 }
    this.until = -1
    this.next = 0
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, side: 2,
      uniforms: { now: this.now },
      vertexShader: 'attribute vec4 look; varying vec4 vLook; void main() { vLook = look; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float now;
        varying vec4 vLook;
        void main() {
          vec2 p = vLook.xy;
          float w = atan(p.y, p.x), age = now - vLook.z;
          float r = length(p) + 0.1 * sin(w * 5.0 + vLook.w * 40.0) + 0.06 * sin(w * 11.0 + vLook.w * 90.0);
          float a = (1.0 - smoothstep(0.35, 0.95, r)) * 0.78 * (1.0 - smoothstep(18.0, 24.0, age));
          if (a < 0.01) discard;
          // Still glowing at first.
          vec3 hot = vec3(1.6, 0.4, 0.06) * (1.0 - smoothstep(0.0, 0.45, r)) * exp(-age * 0.7);
          gl_FragColor = vec4(vec3(0.05, 0.045, 0.05) + hot, a);
        }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1
    this.mesh.visible = false
    scene.add(this.mesh)
  }
  // long: along the direction (dx, dz); wide: across it, m.
  add(x, z, dx, dz, long, wide) {
    const len = Math.hypot(dx, dz) || 1
    dx /= len
    dz /= len
    const from = this.next * GRID * GRID, luck = Math.random()
    this.next = (this.next + 1) % PATCHES
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const u = (i / (GRID - 1)) * 2 - 1, v = (j / (GRID - 1)) * 2 - 1, k = from + j * GRID + i
      const px = x + dx * v * long - dz * u * wide, pz = z + dz * v * long + dx * u * wide
      this.at.setXYZ(k, px, this.map.heightAt(px, pz) + 0.35, pz)
      this.look.setXYZW(k, u, v, this.now.value, luck)
    }
    this.at.needsUpdate = this.look.needsUpdate = true
    this.until = this.now.value + 24
  }
  update(dt) {
    this.now.value += dt
    this.mesh.visible = this.now.value < this.until
  }
}

// --- The wrecks -------------------------------------------------------------------------------------------
const f = new Vector3(), r = new Vector3(), u = new Vector3(), a = new Vector3(), b = new Vector3(), n = new Vector3()
const q = new Quaternion(), q0 = new Quaternion(), e = new Euler(0, 0, 0, 'YXZ'), one = new Vector3()
const AIR = 0, REST = 1, FLOAT = 2

// most: pieces on screen at once.
export function createWrecks(scene, map, fx, play, most) {
  let burnt = () => {} // (x, z, r): something burning hit the ground there
  const scorch = new Scorch(scene, map)
  const pieces = Array.from({ length: most }, () => {
    const mesh = new Mesh()
    mesh.matrixAutoUpdate = false
    mesh.visible = false
    mesh.frustumCulled = false
    scene.add(mesh)
    return { on: false, mesh, mask: 0, centre: null, p: new Vector3(), v: new Vector3(), q: new Quaternion(), w: new Vector3(), state: AIR, left: 0, age: 0, burn: 0, drag: DRAG, steer: 0, ghost: 0, skips: 0, bounces: 0, wait: 0, size: 1, main: false, wreck: null }
  })
  let nextWreck = 0
  const wrecks = Array.from({ length: 12 }, () => ({ id: '', look: 0, jet: '', lost: NONE, color: [1, 1, 1], end: '', main: null, at: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }, bangAt: 0, age: 0, done: true, simple: false, rand: Math.random }))

  const scraps = { rand: Math.random, main: null, done: true, end: '', simple: false, color: [1, 1, 1], look: 0, jet: '', lost: NONE } // whose the small parts are
  // A part torn off a jet that flies on. kind: see damage.js.
  function loose(kind, pose, paint, jet) {
    if (pieces.filter((c) => c.on).length > most * 0.7) return
    scraps.look = paint
    scraps.jet = jet
    q0.setFromEuler(e.set(pose.pitch, pose.yaw, pose.roll))
    const side = kind.endsWith('R') ? 1 : -1
    b.set(0, 0, -1).applyQuaternion(q0).multiplyScalar((pose.speed || 100) * 0.62)
    b.addScaledVector(r.set(1, 0, 0).applyQuaternion(q0), side * (9 + Math.random() * 9))
    b.y += 7 + Math.random() * 7
    const c = piece(scraps, kind, u.set(pose.x, pose.y, pose.z), q0, b)
    if (!c) return
    spin(c, scraps, 11)
    c.size = 0.4
    c.drag = 0.7
    c.left = 4
    c.burn = kind.startsWith('tip') || kind.startsWith('fin') ? 0.4 : 0.15
  }
  // A free piece, or the one that has been lying about the longest.
  function take() {
    let old = null
    for (const c of pieces) {
      if (!c.on) return c
      if (!c.main && (!old || c.age + (c.state === AIR ? 0 : 100) > old.age + (old.state === AIR ? 0 : 100))) old = c
    }
    return old
  }
  // A piece of wreck w that starts where it was on the jet at (p, q).
  function piece(w, mask, p, quat, v) {
    const c = take()
    if (!c) return null
    const { geometry, centre } = cut(w.look, w.jet, mask, w.lost)
    c.on = c.mesh.visible = true
    c.mesh.geometry = geometry
    c.mesh.material = burntMaterial(w.jet)
    c.mask = mask
    c.centre = centre
    c.q.copy(quat)
    c.p.copy(centre).applyQuaternion(quat).add(p)
    c.v.copy(v)
    c.w.set(0, 0, 0)
    c.state = AIR
    c.left = 1e9
    c.age = c.burn = c.steer = c.ghost = c.wait = c.skips = c.bounces = 0
    c.drag = DRAG
    c.size = mask === WHOLE ? 1.4 : mask & (mask - 1) ? 1.2 : 0.7
    c.main = false
    c.wreck = w
    return c
  }
  const spin = (c, w, k) => c.w.set((w.rand() - 0.5) * 2 * k, (w.rand() - 0.5) * 2 * k, (w.rand() - 0.5) * 2 * k)

  // How long the main piece takes to the ground, s.
  function fallTime(p, v) {
    let x = p.x, y = p.y, z = p.z, vx = v.x, vy = v.y, vz = v.z
    for (let t = 0; t < FALL; t += 0.1) {
      const k = 1 - DRAG * 0.1
      vx *= k
      vz *= k
      vy = vy * k - GRAVITY * 0.1
      x += vx * 0.1
      y += vy * 0.1
      z += vz * 0.1
      if (y < Math.max(0, map.heightAt(x, z))) return t
    }
    return Infinity
  }

  // d: the server's `down` message. pose: the jet as drawn. Returns the wreck; .at is its largest piece.
  // missing: the small parts it had lost already (damage.js).
  function start(d, pose, paint, jet, dist, missing) {
    const w = wrecks[nextWreck]
    nextWreck = (nextWreck + 1) % wrecks.length
    for (const c of pieces) if (c.on && c.wreck === w) drop(c)
    const seed = d.seed ?? Math.abs(Math.round(pose.x * 7 + pose.z * 13))
    const how = d.end ? d : endingOf(d.weapon, pose, null, seed)
    const side = how.side
    w.rand = mulberry32(seed + 1)
    w.id = d.id
    w.look = paint
    w.jet = jet
    w.lost = missing?.size ? [...missing].sort() : NONE
    w.end = how.end
    w.age = 0
    w.done = false
    w.simple = dist > FAR
    const { color } = PAINT_CHIPS(paint)
    w.color = color
    q0.setFromEuler(e.set(pose.pitch, pose.yaw, pose.roll))
    f.set(0, 0, -1).applyQuaternion(q0)
    r.set(1, 0, 0).applyQuaternion(q0)
    u.set(0, 1, 0).applyQuaternion(q0)
    const p = one.set(pose.x, pose.y, pose.z).clone()
    const v = f.clone().multiplyScalar(Math.max(60, pose.speed || 120))
    const wing = side > 0 ? WING_R : WING_L
    const near = !w.simple
    let main = null

    if (how.end === 'crash') {
      const land = map.heightAt(p.x, p.z)
      if (land <= 0 && p.y < 14) {
        // Into the sea: like concrete at this speed. The pieces skip on over the water.
        p.y = 2.5
        fx.splash(p.x, p.z, 2, v.x, v.z)
        play.splash(p.x, 0, p.z, 1)
        bang(w, p, 0.8, v.multiplyScalar(0.5))
        v.y = Math.abs(v.y) * 0.25 + 8
        slam(w, p, v, 15)
        play.crunch(p.x, p.y, p.z)
        return finish(w)
      }
      if (land > 0 && p.y - land < 14) {
        p.y = Math.max(p.y, land + 2.5)
        normal(p.x, p.z)
        const deep = -v.dot(n) / v.length()
        w.bangAt = Infinity
        if (deep > 0.45 || w.simple) {
          // Straight in: a fireball, and everything is thrown back up.
          bang(w, p, 1.5, v.multiplyScalar(0.12))
          slam(w, p, v.addScaledVector(n, 26))
          scorch.add(p.x, p.z, f.x, f.z, 15, 13)
          fx.dirt(p.x, land, p.z, f.x * 20, f.z * 20, 1.5)
          play.crunch(p.x, p.y, p.z)
          return finish(w)
        }
        // Shallow: it loses a wing, bounces and cartwheels on.
        bang(w, p, 0.6, v)
        fx.dirt(p.x, land, p.z, v.x * 0.4, v.z * 0.4, 1.2)
        scorch.add(p.x + f.x * 14, p.z + f.z * 14, f.x, f.z, 26, 5)
        v.addScaledVector(n, -v.dot(n)).multiplyScalar(0.72).addScaledVector(n, 17)
        main = piece(w, WHOLE & ~wing, p, q0, v)
        main?.w.set(-1.5, side * 1.5, -side * 5)
        shed(w, wing, p, v, side)
        play.crunch(p.x, p.y, p.z)
      } else {
        // Into something standing: crumples, and falls down its side.
        p.addScaledVector(f, -7)
        bang(w, p, 1.5, v.multiplyScalar(-0.08))
        slam(w, p, v)
        for (const c of pieces) if (c.on && c.wreck === w) c.ghost = 0.7
        play.crunch(p.x, p.y, p.z)
        return finish(w)
      }
    } else if (how.end === 'blast') {
      bang(w, p, 1.7, v.multiplyScalar(0.55))
      slam(w, p, v, 34)
      return finish(w)
    } else if (how.end === 'engine') {
      a.copy(p).addScaledVector(f, -7)
      fx.explosion(a.x, a.y, a.z, 0.6, -1e9, false, v.x * 0.6, v.y * 0.6, v.z * 0.6)
      fx.shreds(a.x, a.y, a.z, v.x * 0.7, v.y * 0.7, v.z * 0.7, color, 12)
      play.sputter(a.x, a.y, a.z)
      main = piece(w, WHOLE, p, q0, v)
      if (main) {
        main.w.z = side * 0.9
        main.steer = 1.1
      }
    } else if (how.end === 'half') {
      fx.explosion(p.x, p.y, p.z, 1, -1e9, false, v.x * 0.55, v.y * 0.55, v.z * 0.55)
      fx.shreds(p.x, p.y, p.z, v.x * 0.6, v.y * 0.6, v.z * 0.6, color, 26)
      play.explosion(p.x, p.y, p.z, 1)
      play.tear(p.x, p.y, p.z)
      a.copy(v).multiplyScalar(0.74).addScaledVector(u, 9)
      main = piece(w, near ? BODY | TAIL | WING_L | WING_R : WHOLE, p, q0, a)
      main?.w.set(2.6, side * 1.4, side * 2.2)
      if (near) {
        const nose = piece(w, NOSE, p, q0, a.copy(v).addScaledVector(u, 5).addScaledVector(r, -side * 9))
        if (nose) {
          nose.w.set(-3.4, side * 1.2, 1.5)
          nose.burn = 0.6
        }
      }
    } else {
      a.copy(p).addScaledVector(r, side * 3)
      fx.explosion(a.x, a.y, a.z, 0.55, -1e9, false, v.x * 0.65, v.y * 0.65, v.z * 0.65)
      fx.shreds(a.x, a.y, a.z, v.x * 0.7, v.y * 0.7, v.z * 0.7, color, 18)
      play.explosion(a.x, a.y, a.z, 0.7)
      play.tear(a.x, a.y, a.z)
      main = piece(w, near ? WHOLE & ~wing : WHOLE, p, q0, v)
      if (main) {
        main.w.z = -side * 5.6 // over the side that no longer carries it
        main.steer = 1.5
      }
      if (near) shed(w, wing, p, v, side)
    }
    if (!main) return finish(w)
    main.main = true
    main.burn = 1
    w.main = main
    if (how.end !== 'crash') {
      const t = fallTime(main.p, main.v)
      w.bangAt = t < Infinity ? Infinity : 2.2 + w.rand() * 0.7
      play.falling(p.x, p.y, p.z)
    }
    follow(w)
    return w
  }
  function shed(w, wing, p, v, side) {
    const c = piece(w, wing, p, q0, a.copy(v).multiplyScalar(0.7).addScaledVector(r, side * 20).addScaledVector(u, 13))
    if (!c) return
    spin(c, w, 6)
    c.w.z += side * 6
    c.drag = 0.9
    c.burn = 0.5
  }
  // Everything apart at once.
  function slam(w, p, v, wide = 24) {
    for (const mask of w.simple ? [BODY | NOSE, TAIL] : EACH) {
      a.copy(v)
      const c = piece(w, mask, p, q0, a)
      if (!c) continue
      b.copy(c.p).sub(p).normalize()
      c.v.addScaledVector(b, wide * (0.6 + w.rand() * 0.6))
      c.v.y += 6 + w.rand() * 14
      spin(c, w, 7)
      c.burn = mask === NOSE ? 0.35 : 0.7
      if (mask & BODY) w.main = c
    }
    follow(w)
  }
  function bang(w, p, size, v) {
    const land = map.heightAt(p.x, p.z)
    fx.explosion(p.x, p.y, p.z, size, Math.max(0, land), land < 0, v.x * 0.5, v.y * 0.5, v.z * 0.5)
    fx.shreds(p.x, p.y, p.z, v.x * 0.6, v.y * 0.6, v.z * 0.6, w.color, 24 * size)
    play.explosion(p.x, p.y, p.z, size)
  }
  function finish(w) {
    w.done = true
    follow(w)
    return w
  }
  // The end of the fall: the big piece becomes the small ones.
  function burst(w, c, size, up) {
    bang(w, c.p, size, c.v)
    a.copy(c.centre).applyQuaternion(c.q)
    const at = c.p.clone().sub(a), quat = c.q.clone(), v = c.v.clone(), mask = c.mask
    const middle = c.p.clone()
    c.main = false
    drop(c)
    w.main = null
    for (const one of w.simple ? [] : EACH) {
      if (!(mask & one)) continue
      const o = piece(w, one, at, quat, v)
      if (!o) continue
      b.copy(o.p).sub(middle).normalize()
      o.v.addScaledVector(b, 14 + w.rand() * 12)
      o.v.y += up * (0.6 + w.rand() * 0.8)
      spin(o, w, 6)
      o.burn = one === NOSE ? 0.3 : 0.6
      if (one === BODY) w.main = o
    }
    w.done = true
  }
  function drop(c) {
    c.on = c.mesh.visible = c.main = false
    if (c.wreck?.main === c) c.wreck.main = null
  }
  function follow(w) {
    const c = w.main
    if (!c) return
    Object.assign(w.at, { x: c.p.x, y: c.p.y, z: c.p.z, vx: c.v.x, vy: c.v.y, vz: c.v.z })
  }
  // The land's upper side at (x, z), into n.
  function normal(x, z) {
    n.set(map.heightAt(x - 4, z) - map.heightAt(x + 4, z), 8, map.heightAt(x, z - 4) - map.heightAt(x, z + 4)).normalize()
  }

  function fly(c, dt, time) {
    const w = c.wreck, k = Math.exp(-c.drag * dt)
    c.v.multiplyScalar(k)
    c.v.y -= GRAVITY * dt
    if (c.steer) {
      // The nose drops into the fall.
      a.set(0, 0, -1).applyQuaternion(c.q)
      b.copy(c.v).normalize()
      const angle = Math.acos(clamp(a.dot(b), -1, 1))
      if (angle > 0.01) {
        a.cross(b).normalize()
        c.q.premultiply(q.setFromAxisAngle(a, Math.min(angle, c.steer * dt)))
      }
    }
    const turn = c.w.length()
    if (turn > 0.01) c.q.multiply(q.setFromAxisAngle(a.copy(c.w).divideScalar(turn), turn * dt)).normalize()
    c.p.addScaledVector(c.v, dt)
    c.ghost -= dt
    const p = c.p, land = map.heightAt(p.x, p.z)
    if (land <= 0 && p.y < 0.6) return wet(c)
    if (land > 0 && p.y < land + c.size) return hitLand(c, land)
    if (c.ghost <= 0 && map.hits(p.x, p.y, p.z, 1, time, map.gone)) {
      const speed = c.v.length(), flat = c.v.y < -0.7 * speed
      if (c.main && !w.done) {
        c.v.multiplyScalar(flat ? 0.2 : -0.2)
        play.crunch(p.x, p.y, p.z)
        burst(w, c, 1.3, 12)
        for (const o of pieces) if (o.on && o.wreck === w) o.ghost = 0.6
        return
      }
      if (speed > 18) fx.spark(p.x, p.y, p.z)
      if (speed > 25) play.clang(p.x, p.y, p.z)
      if (flat && speed < 45) return rest(c) // lies on the roof
      c.p.addScaledVector(c.v, -dt)
      if (flat) c.v.y *= -0.3
      else {
        c.v.x *= -0.3
        c.v.z *= -0.3
      }
      c.ghost = flat ? 0 : 0.5
    }
  }
  function wet(c) {
    const w = c.wreck, p = c.p, speed = c.v.length(), flat = Math.hypot(c.v.x, c.v.z)
    if (c.main && !w.done) {
      fx.splash(p.x, p.z, 1.7, c.v.x, c.v.z)
      play.splash(p.x, 0, p.z, 1)
      c.p.y = 2
      c.v.y = 0
      c.v.multiplyScalar(0.45)
      return burst(w, c, 0.7, 20)
    }
    if (speed > 12) {
      fx.splash(p.x, p.z, clamp(speed / 90, 0.25, 0.8) * c.size, c.v.x, c.v.z)
      if (speed > 30) play.splash(p.x, 0, p.z, 0.45)
    }
    if (flat > 38 && c.skips < 2) {
      // Skips like a flat stone.
      c.skips++
      c.p.y = 0.7
      c.v.set(c.v.x * 0.62, 8 + flat * 0.09, c.v.z * 0.62)
      return
    }
    c.state = FLOAT
    c.left = 4 + w.rand() * 1.5
    c.v.set(c.v.x * 0.15, 0, c.v.z * 0.15)
    c.burn *= 0.4
  }
  function hitLand(c, land) {
    const w = c.wreck, p = c.p, speed = c.v.length()
    p.y = land + c.size
    normal(p.x, p.z)
    const into = -c.v.dot(n)
    if (c.main && !w.done && (into > 22 || c.bounces > 1)) {
      fx.dirt(p.x, land, p.z, c.v.x * 0.4, c.v.z * 0.4, 1.5)
      scorch.add(p.x, p.z, c.v.x, c.v.z, 17, 12)
      play.crunch(p.x, p.y, p.z)
      burnt(p.x, p.z, 13)
      c.v.addScaledVector(n, into).multiplyScalar(0.42)
      return burst(w, c, 1.35, 15)
    }
    c.bounces++
    if (speed > 14) {
      fx.dirt(p.x, land, p.z, c.v.x * 0.35, c.v.z * 0.35, clamp(speed / 100, 0.2, 0.7))
      if (into > 14) play.clang(p.x, p.y, p.z)
    }
    if (c.main && !w.done) scorch.add(p.x + c.v.x * 0.1, p.z + c.v.z * 0.1, c.v.x, c.v.z, 14, 5)
    // Bounces a little, and drags along.
    c.v.addScaledVector(n, Math.max(0, into) * 1.32).multiplyScalar(0.7)
    c.w.multiplyScalar(0.75)
    if (c.v.length() > 9 && c.bounces < 7) return
    if (c.main && !w.done) return burst(w, c, 1.1, 11)
    rest(c)
  }
  function rest(c) {
    c.state = REST
    c.left = 5 + c.wreck.rand() * 3
    c.v.set(0, 0, 0)
  }

  // Fire and smoke behind a piece; the lower `burn`, the less.
  function trail(c, dt) {
    if (c.burn <= 0.02) return
    c.wait -= dt
    if (c.wait > 0) return
    c.wait = c.state === AIR ? 0.045 + (1 - c.burn) * 0.05 : 0.16
    const w = c.wreck
    if (w.simple) c.wait *= 2
    // Where it broke: the stump of the wing, the engines, the open end.
    if (c.main && w.end === 'wing') a.set(c.mask & WING_R ? -2.6 : 2.6, 0, 3)
    else a.set(0, 0, c.mask === NOSE ? 3 : c.mask === (BODY | TAIL | WING_L | WING_R) ? -3 : c.mask & TAIL ? 5 : 0)
    a.applyQuaternion(c.q)
    fx.burn(c.p.x + a.x, c.p.y + a.y, c.p.z + a.z, c.v.x, c.v.y, c.v.z, c.burn * (c.main ? 1 : 0.7), c.state !== AIR)
  }

  return {
    onLand: (f) => (burnt = f),
    start,
    loose,
    get falling() { return pieces.filter((c) => c.on).length },
    pieces,
    // The map's contents changed.
    clear() {
      for (const c of pieces) drop(c)
      for (const w of wrecks) w.done = true
      scorch.until = -1
    },
    // One piece nobody sees, so its shader is compiled while loading.
    warm() {
      const c = pieces[0]
      c.mesh.geometry = cut(0, 'sparrow', WHOLE).geometry
      c.mesh.material = burntMaterial('sparrow')
      c.mesh.matrix.makeScale(0, 0, 0)
      c.mesh.visible = scorch.mesh.visible = true
      for (const k of ['sparrow', 'wasp', 'bolt', 'rhino', 'hydra', 'ghost', 'guardian', 'nova']) burntMaterial(k)
      return () => (c.mesh.visible = scorch.mesh.visible = false)
    },
    // time: the server's, s, for where the ships are.
    update(dt, time) {
      scorch.update(dt)
      for (const w of wrecks) {
        if (w.done && !w.main) continue
        w.age += dt
        if (!w.done && w.main && w.age > w.bangAt) burst(w, w.main, 1.25, 4)
      }
      for (const c of pieces) {
        if (!c.on) continue
        c.age += dt
        // Long steps would jump through the ground.
        if (c.state === AIR) for (let left = Math.min(dt, 0.1); left > 0 && c.on && c.state === AIR; left -= 0.034) fly(c, Math.min(left, 0.034), time)
        if (!c.on) continue
        if (c.state === FLOAT) {
          c.p.addScaledVector(c.v, dt)
          c.p.y = 0.5 + Math.sin(c.age * 2.3) * 0.25 - Math.max(0, 2.2 - c.left) * 1.6
          q.setFromAxisAngle(a.set(1, 0, 0), Math.sin(c.age * 1.9) * 0.12 * dt)
          c.q.multiply(q)
        }
        c.left -= dt
        if (c.age > 9 && c.state === AIR) c.left = Math.min(c.left, 0.5)
        if (c.left <= 0) {
          drop(c)
          continue
        }
        if (c.state !== AIR) c.burn = Math.max(0, c.burn - dt * 0.09)
        trail(c, dt)
        const k = Math.min(1, c.left * 2)
        c.mesh.matrix.compose(c.p, c.q, one.set(k, k, k))
        a.copy(c.centre).negate()
        const m = c.mesh.matrix.elements
        m[12] += m[0] * a.x + m[4] * a.y + m[8] * a.z
        m[13] += m[1] * a.x + m[5] * a.y + m[9] * a.z
        m[14] += m[2] * a.x + m[6] * a.y + m[10] * a.z
        c.mesh.matrixWorldNeedsUpdate = true
      }
      for (const w of wrecks) follow(w)
    },
  }
}

const chips = new Map()
export function PAINT_CHIPS(paint) {
  const k = paint % PAINTS.length
  if (!chips.has(k)) {
    const hex = parseInt(PAINTS[k][0].slice(1), 16)
    chips.set(k, { color: [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255].map((x) => x ** 2.2) })
  }
  return chips.get(k)
}
