// Collects flat-shaded, vertex-coloured triangles into one BufferGeometry, so a whole jet or island
// is a single draw call. Shapes are convex: each face is turned to point away from its shape's centre.
import { BufferGeometry, Color, Euler, Float32BufferAttribute, Vector3 } from 'three'

const a = new Vector3()
const b = new Vector3()
const c = new Vector3()
const n = new Vector3()
const ab = new Vector3()

export class Builder {
  constructor() {
    this.pos = []
    this.nor = []
    this.col = []
    this.color = new Color()
  }

  // One triangle from [x, y, z] points. centre: flip it to face away from there.
  tri(p, q, r, color, centre) {
    a.fromArray(p)
    b.fromArray(q)
    c.fromArray(r)
    n.subVectors(c, b).cross(ab.subVectors(a, b)).normalize()
    if (centre && n.dot(ab.copy(a).add(b).add(c).divideScalar(3).sub(centre)) < 0) {
      ab.copy(b)
      b.copy(c)
      c.copy(ab)
      n.negate()
    }
    this.color.set(color)
    for (const v of [a, b, c]) {
      this.pos.push(v.x, v.y, v.z)
      this.nor.push(n.x, n.y, n.z)
      this.col.push(this.color.r, this.color.g, this.color.b)
    }
  }
  quad(p, q, r, s, color, centre) {
    this.tri(p, q, r, color, centre)
    this.tri(p, r, s, color, centre)
  }

  // rot: [x, y, z] radians. top: the upper face scaled by this (a taper).
  box([x, y, z], [w, h, d], color, { rot, top = 1 } = {}) {
    const e = rot && new Euler(...rot)
    const pts = []
    for (const sy of [-1, 1]) {
      const k = sy > 0 ? top : 1
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const v = new Vector3((sx * w * k) / 2, (sy * h) / 2, (sz * d * k) / 2)
        if (e) v.applyEuler(e)
        pts.push([v.x + x, v.y + y, v.z + z])
      }
    }
    const o = new Vector3(x, y, z)
    const [p0, p1, p2, p3, p4, p5, p6, p7] = pts
    for (const f of [[p0, p1, p2, p3], [p4, p5, p6, p7], [p0, p1, p5, p4], [p1, p2, p6, p5], [p2, p3, p7, p6], [p3, p0, p4, p7]]) this.quad(...f, color, o)
  }

  // A flat plate: outline points joined to the same outline moved by `up`.
  plate(points, up, color) {
    const top = points.map((p) => [p[0] + up[0], p[1] + up[1], p[2] + up[2]])
    const o = new Vector3()
    for (const p of [...points, ...top]) o.add(a.fromArray(p))
    o.divideScalar(points.length * 2)
    for (let i = 1; i < points.length - 1; i++) {
      this.tri(points[0], points[i], points[i + 1], color, o)
      this.tri(top[0], top[i], top[i + 1], color, o)
    }
    for (let i = 0; i < points.length; i++) {
      const j = (i + 1) % points.length
      this.quad(points[i], points[j], top[j], top[i], color, o)
    }
  }

  // A tube of rings along any path: rings = [{ at: [x, y, z], points: [[x, y, z]...] }], all the
  // same length. color: fn(ringIndex, sideIndex).
  tube(rings, color, caps = true) {
    for (let i = 1; i < rings.length; i++) {
      const A = rings[i - 1]
      const B = rings[i]
      const o = new Vector3(...A.at).add(b.fromArray(B.at)).multiplyScalar(0.5).clone()
      const m = A.points.length
      for (let k = 0; k < m; k++) this.quad(A.points[k], A.points[(k + 1) % m], B.points[(k + 1) % m], B.points[k], color(i, k), o)
    }
    if (!caps) return
    const o = new Vector3(...rings[0].at).lerp(new Vector3(...rings[rings.length - 1].at), 0.5)
    for (const [r, i] of [[rings[0], 1], [rings[rings.length - 1], rings.length - 1]]) {
      for (let k = 1; k < r.points.length - 1; k++) this.tri(r.points[0], r.points[k], r.points[k + 1], color(i, 0), o)
    }
  }

  // An upright (or tilted) cylinder / cone.
  pole([x, y, z], [x2, y2, z2], r1, r2, color, sides = 7) {
    const dir = new Vector3(x2 - x, y2 - y, z2 - z).normalize()
    const u = new Vector3(Math.abs(dir.y) > 0.9 ? 1 : 0, Math.abs(dir.y) > 0.9 ? 0 : 1, 0).cross(dir).normalize()
    const v = new Vector3().crossVectors(dir, u)
    const ring = (cx, cy, cz, r) => ({
      at: [cx, cy, cz],
      points: Array.from({ length: sides }, (_, i) => {
        const t = (i / sides) * Math.PI * 2
        const p = Math.cos(t) * r
        const q = Math.sin(t) * r
        return [cx + u.x * p + v.x * q, cy + u.y * p + v.y * q, cz + u.z * p + v.z * q]
      }),
    })
    this.tube([ring(x, y, z, r1), ring(x2, y2, z2, r2)], () => color)
  }

  build() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3))
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3))
    g.computeBoundingSphere()
    return g
  }
}
