// The shape of the jet in three levels of detail, all from the same few curves. Pure geometry.
// The nose points to -Z. Every vertex knows its paint slot, its surface (metalness, roughness, share of
// the panel texture, glow) and the moving part it belongs to; jetMaterial.js turns the parts.
import { BufferAttribute, BufferGeometry, Color, Vector3 } from 'three'
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { TILE } from './detailMap.js'
import { shapeOf } from './jetShapes.js'

const lerp = (a, b, t) => a + (b - a) * t
const v = (p) => new Vector3(...p)

// --- Paint and surface -----------------------------------------------------------------------------
const SLOTS = ['main', 'accent', 'belly', 'soot', 'dark', 'metal', 'white', 'burnt', 'tyre', 'left', 'right', 'red', 'skin', 'hot', 'glass']
const PAINT = { metal: 0.12, rough: 0.36, detail: 1, glow: 0 }
const of = (slot, o) => ({ slot: SLOTS.indexOf(slot), ...PAINT, ...o })
const M = {
  main: of('main'), accent: of('accent'), belly: of('belly'), soot: of('soot', { rough: 0.55 }),
  dark: of('dark', { metal: 0.1, rough: 0.6, detail: 0.35 }),
  metal: of('metal', { metal: 0.9, rough: 0.34, detail: 0.4 }),
  burnt: of('burnt', { metal: 0.95, rough: 0.42, detail: 0.5 }),
  white: of('white', { detail: 0.3 }), red: of('red', { detail: 0 }), skin: of('skin', { metal: 0, rough: 0.7, detail: 0 }),
  suit: of('main', { metal: 0, rough: 0.75, detail: 0 }), helmet: of('white', { metal: 0, rough: 0.2, detail: 0 }),
  visor: of('dark', { metal: 0.6, rough: 0.08, detail: 0 }), tyre: of('tyre', { metal: 0, rough: 0.9, detail: 0 }),
  left: of('left', { glow: 0.4, detail: 0 }), right: of('right', { glow: 0.4, detail: 0 }),
  hot: of('hot', { glow: 1, detail: 0 }), glass: of('glass', { metal: 0.3, rough: 0.1, detail: 0 }),
}
// The colours of one paint job, by slot.
export function paintColors([main, accent]) {
  const c = {
    main, accent, belly: new Color(main).lerp(new Color('#f7f9ff'), 0.72), soot: new Color(main).lerp(new Color('#2b2a30'), 0.5),
    dark: '#363c4e', metal: '#cfd3d8', white: '#f7f9ff', burnt: '#a08f88', tyre: '#23262f', left: '#ff3030', right: '#2fff6a',
    red: '#ff5a4a', skin: '#f2c79a', hot: '#ff7a24', glass: '#4b86a8',
  }
  return SLOTS.map((s) => new Color(c[s]))
}

// --- Moving parts ------------------------------------------------------------------------------------
// Filled in while the wings are built: hinge point and axis by part number. 0 is the body.
export const PART = {
  AILERON_R: 1, AILERON_L: 2, FLAP_R: 3, FLAP_L: 4, STAB_R: 5, STAB_L: 6, RUDDER_R: 7, RUDDER_L: 8,
  BRAKE: 9, NOZZLE_R: 10, NOZZLE_L: 11, GEAR_N: 12, GEAR_R: 13, GEAR_L: 14,
}
export const PARTS = 15
export const NOZZLE_Z = 7.2 // where the petals are hinged

class Shape {
  constructor() {
    this.pos = []
    this.uv = []
    this.data = [] // slot, metal, rough, detail, glow, part
    this.part = 0
  }
  tri(p, q, r, m, centre, inside = false) {
    const a = v(p), b = v(q), c = v(r)
    const n = c.clone().sub(b).cross(a.clone().sub(b))
    if (n.lengthSq() < 1e-12) return
    const mid = a.clone().add(b).add(c).divideScalar(3).sub(centre)
    const flip = n.dot(mid) < 0 !== inside
    // Texture laid on along the axis the face looks at most; v runs along the jet.
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z)
    for (const o of flip ? [a, c, b] : [a, b, c]) {
      this.pos.push(o.x, o.y, o.z)
      if (az > ax && az > ay) this.uv.push(o.x / TILE, o.y / TILE)
      else if (ax > ay) this.uv.push(o.y / TILE, o.z / TILE)
      else this.uv.push(o.x / TILE, o.z / TILE)
      this.data.push(m.slot, m.metal, m.rough, m.detail, m.glow, this.part)
    }
  }
  // Skin over rings of points (all the same length, convex). mat(ring, side) or one material.
  loft(rings, mat, { caps = true, inside = false, capMat } = {}) {
    const pick = typeof mat === 'function' ? mat : () => mat
    const mids = rings.map((r) => r.reduce((s, p) => s.add(v(p)), new Vector3()).divideScalar(r.length))
    for (let i = 1; i < rings.length; i++) {
      const A = rings[i - 1], B = rings[i], n = A.length
      const o = mids[i - 1].clone().add(mids[i]).multiplyScalar(0.5)
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n
        const m = pick(i, k)
        this.tri(A[k], A[j], B[j], m, o, inside)
        this.tri(A[k], B[j], B[k], m, o, inside)
      }
    }
    if (!caps) return
    const o = mids[0].clone().add(mids[mids.length - 1]).multiplyScalar(0.5)
    for (const [r, i] of [[rings[0], 1], [rings[rings.length - 1], rings.length - 1]]) {
      for (let k = 1; k < r.length - 1; k++) this.tri(r[0], r[k], r[k + 1], capMat ?? pick(i, 0), o)
    }
  }
  // A round tube along a path. radius: one number or one per point.
  tube(path, radius, m, sides, opt) {
    const rings = path.map((p, i) => {
      const dir = v(path[Math.min(i + 1, path.length - 1)]).sub(v(path[Math.max(i - 1, 0)])).normalize()
      const up = Math.abs(dir.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)
      const a = up.cross(dir).normalize(), b = dir.clone().cross(a)
      const r = Array.isArray(radius) ? radius[i] : radius
      return Array.from({ length: sides }, (_, k) => {
        const w = (k / sides) * Math.PI * 2
        return v(p).addScaledVector(a, Math.cos(w) * r).addScaledVector(b, Math.sin(w) * r).toArray()
      })
    })
    this.loft(rings, m, opt)
  }
  box([x, y, z], [w, h, d], m) {
    const ring = (sz) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [x + (sx * w) / 2, y + (sy * h) / 2, z + (sz * d) / 2])
    this.loft([ring(-1), ring(1)], m)
  }
  get triangles() {
    return this.pos.length / 9
  }
  build(crease) {
    let g = new BufferGeometry()
    const attr = (list, size) => new BufferAttribute(new Float32Array(list), size)
    g.setAttribute('position', attr(this.pos, 3))
    g = toCreasedNormals(g, crease)
    g.setAttribute('uv', attr(this.uv, 2))
    const pick = (from, size) => {
      const out = new Float32Array((this.data.length / 6) * size)
      for (let i = 0; i < out.length / size; i++) for (let k = 0; k < size; k++) out[i * size + k] = this.data[i * 6 + from + k]
      return new BufferAttribute(out, size)
    }
    g.setAttribute('slot', pick(0, 1))
    g.setAttribute('surf', pick(1, 4))
    g.setAttribute('part', pick(5, 1))
    g = mergeVertices(g, 1e-4)
    g.computeBoundingSphere()
    return g
  }
}

// --- The jet -------------------------------------------------------------------------------------------
// Fuselage, nose to tail: z, half width, half height, centre height, squareness (2 = ellipse).
const HULL = [
  [-10.6, 0.1, 0.1, -0.12, 2], [-9.6, 0.42, 0.38, -0.08, 2], [-8.4, 0.78, 0.68, -0.04, 2], [-6.2, 1.25, 1.05, 0, 2.2],
  [-3, 1.62, 1.35, 0.1, 2.5], [1.5, 1.8, 1.4, 0.15, 2.8], [5.2, 1.72, 1.2, 0.15, 2.8], [7.5, 1.4, 0.88, 0.1, 2.6],
]
// Any z on the fuselage: smooth between the sections above.
function hullAt(z, S) {
  const at = hullCurve(z)
  at[1] *= S.body
  return at
}
function hullCurve(z) {
  let i = 1
  while (i < HULL.length - 1 && HULL[i][0] < z) i++
  const p1 = HULL[i - 1], p2 = HULL[i], p0 = HULL[i - 2] ?? p1, p3 = HULL[i + 1] ?? p2
  const t = (z - p1[0]) / (p2[0] - p1[0])
  return p1.map((_, k) => {
    if (k === 0) return z
    const m1 = ((p2[k] - p0[k]) / (p2[0] - p0[0])) * (p2[0] - p1[0]), m2 = ((p3[k] - p1[k]) / (p3[0] - p1[0])) * (p2[0] - p1[0])
    const t2 = t * t, t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * p1[k] + (t3 - 2 * t2 + t) * m1 + (3 * t2 - 2 * t3) * p2[k] + (t3 - t2) * m2
  })
}
function round(cx, cy, z, w, h, e, sides) {
  return Array.from({ length: sides }, (_, k) => {
    const a = ((k + 0.5) / sides) * Math.PI * 2
    const c = Math.cos(a), s = Math.sin(a)
    return [cx + Math.sign(c) * Math.abs(c) ** (2 / e) * w, cy + Math.sign(s) * Math.abs(s) ** (2 / e) * h, z]
  })
}

// Wings, fins and tailplanes. at(t): the section at `t` of the span:
//   { x, y, le, te: leading and trailing edge z, th: half thickness, n: [x, y] the upper side }
const PROFILES = { fine: [[0, 0.06], [0.05, 0.42], [0.16, 0.8], [0.36, 1], [0.62, 0.8], [1, 0.1]], rough: [[0, 0.1], [0.3, 1], [1, 0.12]] }
function section(s, from, to, fine) {
  const table = fine ? PROFILES.fine : PROFILES.rough
  const thick = (c) => {
    let i = 1
    while (i < table.length - 1 && table[i][0] < c) i++
    return lerp(table[i - 1][1], table[i][1], (c - table[i - 1][0]) / (table[i][0] - table[i - 1][0]))
  }
  const chord = [from, ...table.map((p) => p[0]).filter((c) => c > from + 0.01 && c < to - 0.01), to]
  const side = (c, k) => [s.x + s.n[0] * thick(c) * s.th * k, s.y + s.n[1] * thick(c) * s.th * k, lerp(s.le, s.te, c)]
  return [...chord.map((c) => side(c, 1)), ...chord.reverse().map((c) => side(c, -1))]
}
const spread = (at, spans, from, to, fine) => spans.map((t) => section(at(t), from, to, fine))

const wing = (s, S) => (t) => ({ x: s * lerp(1.4, S.span, t), y: lerp(0, -0.25, t), le: lerp(5.7 - 8.6 * S.chord, 3 + S.sweep, t), te: lerp(5.7, 5.25 + S.sweep, t), th: lerp(0.3, 0.11, t), n: [0, 1] })
const strake = (s) => (t) => ({ x: s * lerp(0.9, 2.7, t), y: 0.12, le: lerp(-6.6, -1.9, t ** 0.8), te: -0.6, th: lerp(0.16, 0.05, t), n: [0, 1] })
const fin = (s, S) => (t) => ({ x: s * lerp(1.2, 2.55 + S.lean, t), y: lerp(0.8, 0.8 + 3.7 * S.fin, t), le: lerp(3.1, 7.1, t), te: lerp(7.7, 8.8, t), th: lerp(0.2, 0.09, t), n: [s * 0.94, -0.34] })
const stab = (s, S) => (t) => ({ x: s * lerp(1.55, 1.55 + 3.25 * S.tail, t), y: lerp(-0.1, -0.3, t), le: lerp(5.5, 8.2, t), te: lerp(8.8, 9.7, t), th: lerp(0.17, 0.08, t), n: [0, 1] })

const HINGE = 0.76 // of the chord, where the control surfaces start
const hingeOn = (at, t0, t1, c, sign) => {
  const p = (t) => { const s = at(t); return new Vector3(s.x, s.y, lerp(s.le, s.te, c)) }
  const a = p(t0), axis = p(t1).sub(a).normalize().multiplyScalar(sign)
  return { at: a.toArray(), axis: axis.toArray() }
}
// Turning a part by a positive angle moves its trailing edge down (rudders: to the right).
export function hingesOf(id) {
  const S = shapeOf(id)
  const HINGES = Array.from({ length: PARTS }, () => ({ at: [0, 0, 0], axis: [1, 0, 0] }))
  for (const s of [1, -1]) {
    const k = s > 0 ? 0 : 1
    HINGES[PART.AILERON_R + k] = hingeOn(wing(s, S), 0.4, 0.94, HINGE, s)
    HINGES[PART.FLAP_R + k] = hingeOn(wing(s, S), 0.1, 0.4, HINGE, s)
    HINGES[PART.STAB_R + k] = { at: [s * 1.5, -0.1, 7.4], axis: [1, 0, 0] }
    HINGES[PART.RUDDER_R + k] = hingeOn(fin(s, S), 0.12, 0.86, 0.7, 1)
    HINGES[PART.NOZZLE_R + k] = { at: [s * 0.86, 0.1, NOZZLE_Z], axis: [0, 0, 1] }
    HINGES[PART.GEAR_R + k] = { at: [s * 2.4, -0.3, 3.4], axis: [0, 0, s] }
  }
  HINGES[PART.BRAKE] = { at: [0, 2.06, 1.5], axis: [1, 0, 0] }
  HINGES[PART.GEAR_N] = { at: [0, -0.3, -5.6], axis: [1, 0, 0] }
  return HINGES
}

// The canopy glass is half of this ellipsoid.
export const CANOPY = { at: [0, 1.45, -3.1], size: [1.62, 3, 2.9] }

// level: 2 near, 1 middle, 0 far.
export function buildJet(level, id = 'sparrow') {
  const S = shapeOf(id)
  const b = new Shape()
  const fine = level === 2
  const pick = (far, mid, near) => [far, mid, near][level]
  const sides = pick(8, 14, 26)

  // Fuselage. Sections also sit where the colour changes.
  const n = pick(5, 11, 26)
  const zs = Array.from({ length: n + 1 }, (_, i) => lerp(-10.6, 7.5, (i / n) ** 1.05))
  const nose = zs.reduce((a, z) => (Math.abs(z + 7.6) < Math.abs(a + 7.6) ? z : a))
  b.loft(zs.map((z) => { const [, w, h, y, e] = hullAt(z, S); return round(0, y, z < -7 ? z - S.nose * ((-7 - z) / 3.6) : z, w, h, e, sides) }), (i, k) => {
    const a = ((k + 1) / sides) % 1 // 0 right, .25 top, .75 belly
    if (zs[i] <= nose + 0.01) return M.accent
    return a > 0.58 && a < 0.92 ? M.belly : M.main
  }, { capMat: M.dark })

  for (const s of [1, -1]) {
    const L = s > 0 ? 0 : 1
    // Engine bays, blended into the fuselage.
    if (level) b.loft([[1, 0.5, 0.6], [3, 0.95, 0.98], [5.4, 1.0, 1.0], [7.35, 0.93, 0.93]].map(([z, w, h]) => round(s * 0.86, 0.1, z, w, h, 2.2, pick(8, 10, 18))), (i) => (i === 3 ? M.soot : M.main), { capMat: M.dark })
    // Nozzles: petals outside, a glowing chamber inside.
    b.part = PART.NOZZLE_R + L
    const petals = pick(6, 10, 24)
    const ring = (z, r) => Array.from({ length: petals }, (_, k) => {
      const w = (k / petals) * Math.PI * 2
      const q = r * (fine && k % 2 ? 0.95 : 1)
      return [s * 0.86 + Math.cos(w) * q, 0.1 + Math.sin(w) * q, z]
    })
    b.loft([ring(NOZZLE_Z, 0.88), ring(8.1, 0.84), ring(9.05, 0.7)], M.burnt, { caps: false })
    b.loft([ring(9.05, 0.7), ring(8.75, 0.62), ring(7.7, 0.58)], (i) => (i === 1 ? M.dark : M.hot), { caps: false, inside: true })
    const hot = ring(7.7, 0.58)
    for (let k = 1; k < petals - 1; k++) b.tri(hot[0], hot[k], hot[k + 1], M.hot, new Vector3(s * 0.86, 0.1, 0))
    b.part = 0

    // Main wing with an accent stripe, flap and aileron cut out of its trailing edge.
    const w = wing(s, S)
    const stripe = (spans) => (i) => { const t = (spans[i - 1] + spans[i]) / 2; return t > 0.62 && t < 0.81 ? M.accent : M.main }
    if (!level) b.loft(spread(w, [0, 0.62, 0.81, 1], 0, 1, false), stripe([0, 0.62, 0.81, 1]))
    else {
      const spans = [0.1, 0.4, 0.62, 0.81, 0.94]
      b.loft(spread(w, [0, 0.1], 0, 1, fine), M.main)
      b.loft(spread(w, spans, 0, HINGE - 0.012, fine), stripe(spans))
      b.loft(spread(w, [0.94, 1], 0, 1, fine), M.main)
      b.part = PART.FLAP_R + L
      b.loft(spread(w, [0.105, 0.395], HINGE, 1, fine), M.main)
      b.part = PART.AILERON_R + L
      const outer = [0.405, 0.62, 0.81, 0.935]
      b.loft(spread(w, outer, HINGE, 1, fine), stripe(outer))
      b.part = 0
      b.loft(spread(strake(s), pick([0, 1], [0, 1], [0, 0.35, 0.7, 1]), 0, 1, fine), M.main)
    }

    // Twin fins leaning out, with rudders and an accent cap.
    const f = fin(s, S)
    const cap = (spans) => (i) => (spans[i - 1] > 0.7 ? M.accent : M.main)
    if (!level) b.loft(spread(f, [0, 0.72, 1], 0, 1, false), cap([0, 0.72, 1]))
    else {
      b.loft(spread(f, [0, 0.12], 0, 1, fine), M.main)
      b.loft(spread(f, [0.12, 0.72, 0.86], 0, 0.69, fine), cap([0.12, 0.72, 0.86]))
      b.loft(spread(f, [0.86, 1], 0, 1, fine), M.accent)
      b.part = PART.RUDDER_R + L
      b.loft(spread(f, [0.125, 0.72, 0.855], 0.7, 1, fine), cap([0.125, 0.72, 0.855]))
      b.part = 0
    }
    // Tailplanes turn as a whole.
    b.part = PART.STAB_R + L
    b.loft(spread(stab(s, S), [0, 0.7, 1], 0, 1, fine), (i) => (i === 2 ? M.main : M.accent))
    b.part = 0
    // What only some jets have.
    if (S.canard) b.loft(spread((t) => ({ x: s * lerp(1, 3.7, t), y: 0.55, le: lerp(-7.2, -5.5, t), te: lerp(-5.1, -4.8, t), th: lerp(0.14, 0.05, t), n: [0, 1] }), [0, 0.7, 1], 0, 1, fine), (i) => (i === 2 ? M.accent : M.main))
    if (S.pods) b.tube([[s * 6.1, -0.2, -1.6], [s * 6.1, -0.2, -0.9], [s * 6.1, -0.2, 3.6], [s * 6.1, -0.2, 4.6]], [0.25, 0.62, 0.62, 0.3], M.accent, pick(6, 8, 14))
    if (S.racks) for (const x of [2.9, 5.6, 7]) b.tube([[s * x, -0.95, -0.9], [s * x, -0.95, -0.1], [s * x, -0.95, 3.4]], [0.04, 0.24, 0.24], M.red, pick(4, 6, 8))
    if (S.spikes) b.tube([[s * 1.5, 0.5, 5.2], [s * 1.9, 0.75, 8], [s * 2.1, 0.8, 11]], [0.4, 0.3, 0.03], M.accent, pick(4, 6, 10))
    if (!level) continue

    // Air intakes: a duct with a sharp lip and a dark throat.
    const duct = (z, k, x = 1.98) => round(s * x, -0.25, z, 0.64 * k, 0.8 * k, 4, pick(8, 8, 16))
    b.loft([duct(-3.1, 0.94), duct(-2.7, 1), duct(-0.4, 1.02), duct(2.2, 0.94, 1.8), duct(4.2, 0.6, 1.4)], (i) => (i === 1 ? M.accent : M.main), { caps: false })
    b.loft([duct(-3.1, 0.94), duct(-2.7, 0.84), duct(-1.2, 0.72)], M.dark, { caps: false, inside: true })
    const back = duct(-1.2, 0.72)
    for (let k = 1; k < back.length - 1; k++) b.tri(back[0], back[k], back[k + 1], M.dark, new Vector3(s * 1.98, -0.25, 0))

    // Wingtip rails with navigation lights, and a missile on a pylon under each wing.
    const r = pick(4, 5, 8)
    const tip = s * (S.span + 0.06)
    b.tube([[tip, -0.22, 1.7 + S.sweep], [tip, -0.22, 2.2 + S.sweep], [tip, -0.22, 5.5 + S.sweep], [tip, -0.22, 5.9 + S.sweep]], [0.03, 0.15, 0.15, 0.06], M.metal, r)
    b.tube([[tip + s * 0.16, -0.22, 2.7 + S.sweep], [tip + s * 0.2, -0.22, 3 + S.sweep], [tip + s * 0.16, -0.22, 3.3 + S.sweep]], [0.03, 0.1, 0.03], s > 0 ? M.right : M.left, 5)
    b.box([s * 4.2, -0.45, 2.3], [0.13, 0.5, 1.7], M.metal)
    b.tube([[s * 4.2, -0.85, -0.9], [s * 4.2, -0.85, -0.6], [s * 4.2, -0.85, -0.1]], [0.03, 0.13, 0.22], M.red, r)
    b.tube([[s * 4.2, -0.85, -0.1], [s * 4.2, -0.85, 3.9]], 0.22, M.white, r)
    if (!fine) continue
    for (const z of [0.6, 3.4]) {
      b.box([s * 4.2, -0.85, z], [1.05, 0.05, 0.5], M.dark)
      b.box([s * 4.2, -0.85, z], [0.05, 1.05, 0.5], M.dark)
    }
    b.tube([[s * 0.95, 0.5, -7], [s * 1.12, 0.6, -7.3]], [0.05, 0.02], M.metal, 5) // sensor
  }

  // Cockpit: a collar up to the glass, a rim, a dark tub and the frame over it.
  const oval = (y, w, d, k) => Array.from({ length: k }, (_, i) => { const a = (i / k) * Math.PI * 2; return [Math.cos(a) * w, y, CANOPY.at[2] + Math.sin(a) * d] })
  const cut = pick(8, 14, 30)
  b.loft([oval(0.3, 1.5, 3.3, cut), oval(1.2, 1.62, 3.05, cut), oval(1.5, 1.56, 2.84, cut)], (i) => (i === 2 ? M.dark : M.main), { capMat: M.dark })
  if (!level) b.loft([oval(1.5, 1.5, 2.8, 8), oval(3, 1.2, 2.2, 8), oval(4.2, 0.5, 0.9, 8)], M.glass)
  else {
    const arch = (z, r) => {
      const k = Math.sqrt(1 - (z / CANOPY.size[2]) ** 2) * 1.005
      return b.tube(Array.from({ length: pick(0, 8, 17) }, (_, i, l = pick(0, 7, 16)) => {
        const a = (i / l) * Math.PI
        return [Math.cos(a) * CANOPY.size[0] * k, CANOPY.at[1] + Math.sin(a) * CANOPY.size[1] * k, CANOPY.at[2] + z]
      }), r, M.dark, fine ? 6 : 4)
    }
    arch(1.5, 0.09)
    if (fine) arch(-1.7, 0.07)
    b.box([0, 1.95, -1.55], [1.3, 1.1, 0.35], M.dark) // seat
    if (fine) {
      b.box([0, 1.72, -4.7], [1.7, 0.6, 0.5], M.dark) // instruments
      b.box([0, 2.12, -4.72], [0.6, 0.35, 0.05], M.visor)
    }
  }
  if (S.dish) {
    b.tube([[0, 1.6, 3.4], [0, 3.5, 3.4]], 0.32, M.metal, pick(5, 6, 10))
    b.tube([[0, 3.4, 3.4], [0, 3.55, 3.4], [0, 3.95, 3.4], [0, 4.1, 3.4]], [2.1, 2.5, 2.5, 2.1], M.accent, pick(8, 14, 26))
  }
  // Spine behind the cockpit, with the air brake on top.
  if (level) {
    b.loft([[-0.9, 0.8, 1.0, 1.15], [0.6, 0.78, 0.92, 1.18], [2.6, 0.7, 0.8, 1.2], [5, 0.42, 0.5, 1.05], [6.9, 0.12, 0.18, 0.95]].map(([z, w, h, y]) => round(0, y, z, w, h, 2.4, pick(0, 8, 16))), M.main)
    b.part = PART.BRAKE
    const lid = (z, y) => [[-0.42, y - 0.12, z], [0.42, y - 0.12, z], [0.42, y, z], [-0.42, y, z]]
    b.loft([lid(1.5, 2.11), lid(2.6, 2.02), lid(3.6, 1.84)], M.accent)
    b.part = 0
    b.box([0, -1.3, -2.2], [0.42, 0.36, 3], M.dark) // gun
    b.tube([[0, -1.36, -3.6], [0, -1.36, -4.7]], 0.1, M.metal, fine ? 8 : 5)
    b.tube([[0, -0.12, -10.5 - S.nose], [0, -0.12, -12.2 - S.nose]], [0.07, 0.025], M.metal, fine ? 6 : 4)
  }
  if (fine) {
    b.box([0, 2.25, 0.2], [0.05, 0.5, 0.5], M.dark) // aerials
    b.box([0, -1.45, 1.6], [0.06, 0.45, 0.6], M.dark)
  }

  // Last, so the player's own jet can leave him out: the stand-in pilot.
  const body = b.triangles
  if (level) {
    b.box([0, 2.05, -3.1], [1.35, 1.15, 0.7], M.suit)
    b.box([0, 3.05, -3.1], [0.95, 0.95, 0.95], M.skin)
    b.box([0, 3.32, -3.05], [1.12, 0.75, 1.12], M.helmet)
    b.box([0, 3.2, -3.62], [0.95, 0.34, 0.12], M.visor)
  }
  const g = b.build(pick(0.9, 0.62, 0.55))
  g.userData = { bodyIndices: body * 3, triangles: b.triangles }
  return g
}

export function buildGear() {
  const b = new Shape()
  for (const [x, z, part, r] of [[0, -5.6, PART.GEAR_N, 0.6], [2.4, 3.4, PART.GEAR_R, 0.72], [-2.4, 3.4, PART.GEAR_L, 0.72]]) {
    b.part = part
    const foot = -2.82 + r // the wheels stand on the deck
    b.tube([[x, -0.3, z], [x, -1.3, z]], 0.2, M.white, 8)
    b.tube([[x, -1.2, z], [x, foot, z]], 0.12, M.metal, 8)
    b.tube([[x, -1.0, z], [x, -0.4, z + 0.9]], 0.08, M.metal, 6)
    for (const s of x ? [Math.sign(x)] : [-1, 1]) {
      const c = x + s * 0.24
      b.tube([[c - 0.2, foot, z], [c - 0.13, foot, z], [c + 0.13, foot, z], [c + 0.2, foot, z]], [r * 0.86, r, r, r * 0.86], M.tyre, 16)
      b.tube([[c - 0.22, foot, z], [c + 0.22, foot, z]], r * 0.45, M.white, 10)
    }
    b.box([x + (x ? Math.sign(x) * 0.55 : 0.6), -1, z], [0.07, 1.1, 1.5], M.belly) // door
  }
  return b.build(0.6)
}

// The same geometry in another paint: every buffer but the colours is shared.
export function painted(g, colors, withPilot = true) {
  const out = new BufferGeometry()
  out.setIndex(g.index)
  for (const k of ['position', 'normal', 'uv', 'surf', 'part']) out.setAttribute(k, g.attributes[k])
  const slot = g.attributes.slot.array
  const c = new Float32Array(slot.length * 3)
  slot.forEach((s, i) => colors[s].toArray(c, i * 3))
  out.setAttribute('color', new BufferAttribute(c, 3))
  out.boundingSphere = g.boundingSphere
  if (!withPilot) out.setDrawRange(0, g.userData.bodyIndices)
  return out
}
