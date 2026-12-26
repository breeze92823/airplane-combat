// The land as triangles, straight from the grid of shared/map.js. Pure data, no scene.
import { BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three'
import { splits } from '../shared/map.js'
import { clamp, smooth } from '../shared/math.js'

export const SIDE = 40 // grid squares along a chunk: 400 m
export const STEPS = [1, 2, 4] // squares per triangle pair in each level of detail
const DEEP = -7 // m: land below this is never seen through the water

// Sunlight and sky light on every grid point, worked out once at load: nothing casts shadows later.
// sun: direction towards it. Returns bytes: sun, sky, ash (the volcano's ground), 0.
export function bakeLight({ heights, n, cell, half }, sun, volcano) {
  const out = new Uint8Array(n * n * 4).fill(255)
  const flat = Math.hypot(sun.x, sun.z)
  const stepX = sun.x / flat / cell, stepZ = sun.z / flat / cell // squares per m
  const rise = sun.y / flat
  let top = 0
  for (const h of heights) top = Math.max(top, h)
  const at = (u, v) => {
    const i = u | 0, j = v | 0
    if (u < 0 || v < 0 || i >= n - 1 || j >= n - 1) return -40
    const o = j * n + i, p = u - i, q = v - j
    return (heights[o] * (1 - p) + heights[o + 1] * p) * (1 - q) + (heights[o + n] * (1 - p) + heights[o + n + 1] * p) * q
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const o = j * n + i
      const h = heights[o]
      if (h < DEEP) continue
      let lit = 1
      for (let d = cell * 1.5, y = h + 2; y + d * rise < top && lit > 0; d *= 1.16) {
        // The further away the edge that casts it, the softer the shadow.
        lit = Math.min(lit, 0.5 + (y + d * rise - at(i + stepX * d, j + stepZ * d)) / (3 + d * 0.12))
      }
      // Sky: hollows see less of it. Compared with the ground around, near and far.
      let around = 0
      for (const [r, k] of [[2, 0.022], [6, 0.007]]) {
        const s = at(i - r, j) + at(i + r, j) + at(i, j - r) + at(i, j + r) + at(i - r * 0.7, j - r * 0.7) + at(i + r * 0.7, j - r * 0.7) + at(i - r * 0.7, j + r * 0.7) + at(i + r * 0.7, j + r * 0.7)
        around += (s / 8 - h) * k
      }
      out[o * 4] = clamp(lit, 0, 1) * 255
      out[o * 4 + 1] = clamp(0.92 - around, 0.35, 1) * 255
      const far = volcano ? Math.hypot(i * cell - half - volcano.x, j * cell - half - volcano.z) / volcano.r : 9
      out[o * 4 + 2] = smooth((0.62 - far) / 0.16) * smooth((h - 95) / 90) * 255
    }
  }
  return out
}

// All chunks that hold land: { x, z (middle), geometries: one per level of detail }. Skirts
// hide the cracks between levels.
export function buildChunks({ heights, n, cell, half }, light) {
  const chunks = []
  const count = (n - 1) / SIDE
  const P = SIDE + 1
  for (let cj = 0; cj < count; cj++) {
    for (let ci = 0; ci < count; ci++) {
      const H = (i, j) => heights[(cj * SIDE + j) * n + ci * SIDE + i]
      let min = 1e9, max = -1e9
      for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) { const h = H(i, j); if (h < min) min = h; if (h > max) max = h }
      if (max < DEEP) continue
      const total = P * P + P * 4
      const pos = new Float32Array(total * 3), nor = new Int8Array(total * 4), lit = new Uint8Array(total * 4)
      const put = (o, i, j, drop) => {
        const gi = ci * SIDE + i, gj = cj * SIDE + j, g = gj * n + gi
        pos[o * 3] = gi * cell - half
        pos[o * 3 + 1] = heights[g] - drop
        pos[o * 3 + 2] = gj * cell - half
        const w = heights[gi ? g - 1 : g], e = heights[gi < n - 1 ? g + 1 : g], s = heights[gj ? g - n : g], t = heights[gj < n - 1 ? g + n : g]
        const nx = w - e, nz = s - t, len = Math.hypot(nx, 2 * cell, nz)
        nor[o * 4] = (nx / len) * 127
        nor[o * 4 + 1] = ((2 * cell) / len) * 127
        nor[o * 4 + 2] = (nz / len) * 127
        for (let k = 0; k < 4; k++) lit[o * 4 + k] = light[g * 4 + k]
      }
      for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) put(j * P + i, i, j, 0)
      // Skirts: north, south, west, east.
      const edge = [(k) => [k, 0], (k) => [k, SIDE], (k) => [0, k], (k) => [SIDE, k]]
      edge.forEach((f, s) => { for (let k = 0; k < P; k++) put(P * P + s * P + k, ...f(k), 22) })
      const position = new BufferAttribute(pos, 3), normal = new BufferAttribute(nor, 4, true), light4 = new BufferAttribute(lit, 4, true)
      const middle = new Vector3((ci + 0.5) * SIDE * cell - half, (min + max) / 2, (cj + 0.5) * SIDE * cell - half)
      const sphere = new Sphere(middle, Math.hypot(SIDE * cell * 0.7072, (max - min) / 2 + 22))
      const geometries = STEPS.map((q) => {
        const index = []
        for (let j = 0; j < SIDE; j += q) {
          for (let i = 0; i < SIDE; i += q) {
            const a = H(i, j), b = H(i + q, j), c = H(i + q, j + q), d = H(i, j + q)
            if (Math.max(a, b, c, d) < DEEP) continue
            const A = j * P + i, B = A + q, D = A + q * P, C = D + q
            if (splits(a, b, c, d)) index.push(A, C, B, A, D, C)
            else index.push(A, D, B, B, D, C)
          }
        }
        edge.forEach((f, s) => {
          for (let k = 0; k < SIDE; k += q) {
            const [i0, j0] = f(k), [i1, j1] = f(k + q)
            if (Math.max(H(i0, j0), H(i1, j1)) < DEEP) continue
            const a = j0 * P + i0, b = j1 * P + i1, c = P * P + s * P + k, d = c + q
            if (s === 0 || s === 3) index.push(a, b, c, b, d, c)
            else index.push(a, c, b, b, c, d)
          }
        })
        // Only the points this level uses.
        const slot = new Int32Array(total).fill(-1), keep = []
        const small = index.map((k) => (slot[k] < 0 ? (slot[k] = keep.push(k) - 1) : slot[k]))
        const pick = (a, size) => {
          const out = new a.array.constructor(keep.length * size)
          keep.forEach((k, o) => { for (let c = 0; c < size; c++) out[o * size + c] = a.array[k * size + c] })
          return new BufferAttribute(out, size, a.normalized)
        }
        const g = new BufferGeometry()
        g.setAttribute('position', pick(position, 3))
        g.setAttribute('normal', pick(normal, 4))
        g.setAttribute('light', pick(light4, 4))
        g.setIndex(new BufferAttribute(new Uint16Array(small), 1))
        g.boundingSphere = sphere
        return g
      })
      chunks.push({ x: middle.x, z: middle.z, y0: min, y1: max, geometries })
    }
  }
  return chunks
}
