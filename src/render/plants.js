// The shapes of the plants and where each kind grows. Pure data, no scene.
import { Color, IcosahedronGeometry } from 'three'
import { mulberry32, smooth } from '../shared/math.js'
import { Builder } from './builder.js'

const mix = (a, b, t) => new Color(a).lerp(new Color(b), t)

// A leafy ball: a bumpy sphere, light on top.
function ball(b, rand, [x, y, z], r, flat, low, high, detail = 1) {
  const g = new IcosahedronGeometry(1, detail)
  const p = g.attributes.position.array
  const bump = new Map()
  const at = (i) => {
    const key = `${p[i].toFixed(2)},${p[i + 1].toFixed(2)},${p[i + 2].toFixed(2)}`
    if (!bump.has(key)) bump.set(key, 0.84 + rand() * 0.3)
    const k = bump.get(key) * r
    return [x + p[i] * k, y + p[i + 1] * k * flat, z + p[i + 2] * k]
  }
  for (let i = 0; i < p.length; i += 9) {
    const q = [at(i), at(i + 3), at(i + 6)]
    const top = (q[0][1] + q[1][1] + q[2][1]) / 3
    b.tri(...q, mix(low, high, Math.max(0, Math.min(1, (top - y) / (r * flat) * 0.5 + 0.5 + (rand() - 0.5) * 0.25))), [x, y, z])
  }
}
function palm(seed) {
  const b = new Builder()
  const rand = mulberry32(seed)
  const lean = 2.4 + rand() * 2.4, tall = 12 + rand() * 4
  let at = [0, -2, 0], r = 0.85
  for (let i = 1; i <= 4; i++) {
    const t = i / 4
    const to = [lean * t * t, -2 + (tall + 2) * t, Math.sin(t * 2) * 0.4]
    b.pole(at, to, r, r * 0.86, mix('#a87548', '#cda06c', t).getStyle(), 5)
    at = to
    r *= 0.86
  }
  for (let i = 0; i < 9; i++) {
    const w = (i / 9) * Math.PI * 2 + rand() * 0.3, c = Math.cos(w), s = Math.sin(w), up = 1.1 + rand() * 0.9
    const P = (d, y, side) => [at[0] + c * d - s * side, at[1] + y, at[2] + s * d + c * side]
    const g = mix('#2f9e44', '#74cf55', rand())
    // Three pieces per frond, folded along the rib so light and dark sides show.
    const rib = [[0, 0.2, 0.25], [2.8, up, 1.25], [5.6, up * 0.35, 1.0], [8, -1.9, 0.08]]
    for (let k = 1; k < rib.length; k++) {
      const [d0, y0, w0] = rib[k - 1], [d1, y1, w1] = rib[k]
      for (const side of [-1, 1]) b.quad(P(d0, y0, 0), P(d1, y1, 0), P(d1, y1 - 0.42 * w1, side * w1), P(d0, y0 - 0.42 * w0, side * w0), side > 0 ? g : g.clone().multiplyScalar(0.82))
    }
  }
  for (let i = 0; i < 3; i++) b.box([at[0] + Math.cos(i * 2.1) * 0.6, at[1] - 0.35, at[2] + Math.sin(i * 2.1) * 0.6], [0.65, 0.65, 0.65], '#7a4f2c')
  return b.build()
}
function pine(seed) {
  const b = new Builder()
  const rand = mulberry32(seed)
  b.pole([0, -3, 0], [0, 6, 0], 0.8, 0.5, '#8d5f3c', 5)
  for (let i = 0; i < 5; i++) {
    const t = i / 4, r = 4.7 * (1 - t * 0.72), y = 2.6 + t * 12
    b.pole([rand() * 0.5 - 0.25, y, rand() * 0.5 - 0.25], [0, y + 4.6, 0], r * (0.94 + rand() * 0.12), 0.15, mix('#1f7a45', '#4eb35c', t * 0.7 + rand() * 0.3).getStyle(), 7)
  }
  return b.build()
}
function broad(seed) {
  const b = new Builder()
  const rand = mulberry32(seed)
  b.pole([0, -3, 0], [0.3, 5.5, 0], 0.95, 0.6, '#8a6040', 5)
  ball(b, rand, [0.2, 8.6, 0], 4.6, 0.82, '#2f8f3e', '#8edb5a')
  ball(b, rand, [3.1, 7.1, 1.1], 2.7, 0.8, '#2c8a3d', '#7fd257', 0)
  ball(b, rand, [-2.6, 7.4, -1.5], 2.9, 0.8, '#2c8a3d', '#86d659', 0)
  return b.build()
}
function bush(seed) {
  const b = new Builder()
  const rand = mulberry32(seed)
  ball(b, rand, [0, 0.9, 0], 1.9, 0.8, '#2f8a3c', '#7ccf52', 0)
  ball(b, rand, [1.6, 0.6, 0.7], 1.3, 0.8, '#2f8a3c', '#8ad75a', 0)
  // A few blossoms.
  for (let i = 0; i < 5; i++) b.box([rand() * 3 - 1, 1.5 + rand() * 0.8, rand() * 2 - 0.8], [0.4, 0.4, 0.4], ['#ff7eb6', '#ffd23f', '#ffffff'][i % 3])
  return b.build()
}

// moist: 0 dry .. 1 damp. near: how many full models at most, on strong and on weak devices.
export const KINDS = [
  { name: 'palm', count: 420, size: 24, build: palm, near: [60, 26], scale: 1.2, ok: (y, slope) => y > 2.8 && y < 17 && slope < 0.45 },
  { name: 'pine', count: 760, size: 24, build: pine, near: [90, 34], scale: 1.05, ok: (y, slope, moist) => y > 34 && y < 330 && slope < 0.85 && moist > 0.32 },
  { name: 'broad', count: 900, size: 18, build: broad, near: [90, 34], scale: 1.1, ok: (y, slope, moist) => y > 9 && y < 95 && slope < 0.5 && moist > 0.5 },
  { name: 'bush', count: 900, size: 7, build: bush, near: [90, 30], scale: 1.1, ok: (y, slope, moist) => y > 6 && y < 170 && slope < 0.8 && moist > 0.22 },
]
export const moisture = (x, z) => 0.5 + 0.27 * Math.sin(x * 0.013 + z * 0.007) + 0.27 * Math.sin(z * 0.017 - x * 0.005 + 2) + 0.1 * Math.sin(x * 0.041 - z * 0.037)

// Every plant of a kind: x, y, z, turn, scale, light (0..1), six numbers each.
export function scatter(map, kind, seed, light) {
  const rand = mulberry32(seed)
  const out = []
  const { n, cell, half } = map.grid
  const volcano = map.islands.find((i) => i.kind === 'volcano')
  for (let tries = 0; out.length < kind.count * 6 && tries < kind.count * 40; tries++) {
    const isl = map.islands[Math.floor(rand() * map.islands.length)]
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * isl.r * 1.05
    const x = isl.x + Math.cos(a) * d, z = isl.z + Math.sin(a) * d
    const y = map.heightAt(x, z)
    const slope = Math.max(Math.abs(map.heightAt(x + 6, z) - y), Math.abs(map.heightAt(x, z + 6) - y)) / 6
    if (!kind.ok(y, slope, moisture(x, z))) continue
    if (volcano && y > 110 && Math.hypot(x - volcano.x, z - volcano.z) < volcano.r * 0.6) continue // ash
    const o = (Math.round((z + half) / cell) * n + Math.round((x + half) / cell)) * 4
    const lit = (light[o] / 255) * 0.75 + (light[o + 1] / 255) * 0.25
    out.push(x, y, z, rand() * 7, kind.scale * (0.75 + rand() * 0.55), 0.5 + smooth(lit) * 0.5)
  }
  return new Float32Array(out)
}
