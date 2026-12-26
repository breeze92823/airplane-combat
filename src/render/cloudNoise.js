// A block of billowy noise that repeats on all sides: r = big billows, g = small ones.
import { Data3DTexture, LinearFilter, RepeatWrapping, RGFormat } from 'three'
import { mulberry32 } from '../shared/math.js'

function billows(cells, n, rand) {
  const p = Array.from({ length: cells ** 3 * 3 }, rand)
  const out = new Float32Array(n ** 3)
  for (let z = 0, o = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, o++) {
    const fx = (x / n) * cells, fy = (y / n) * cells, fz = (z / n) * cells
    const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz)
    let near = 9
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const k = ((((iz + c + cells) % cells) * cells + ((iy + b + cells) % cells)) * cells + ((ix + a + cells) % cells)) * 3
      const dx = ix + a + p[k] - fx, dy = iy + b + p[k + 1] - fy, dz = iz + c + p[k + 2] - fz
      near = Math.min(near, dx * dx + dy * dy + dz * dz)
    }
    out[o] = 1 - Math.min(1, Math.sqrt(near))
  }
  return out
}
export function cloudNoise(n = 32) {
  const rand = mulberry32(12)
  const a = billows(3, n, rand), b = billows(6, n, rand), c = billows(5, n, rand), d = billows(10, n, rand)
  const data = new Uint8Array(n ** 3 * 2)
  for (let i = 0; i < a.length; i++) {
    data[i * 2] = Math.min(255, (a[i] * 0.68 + b[i] * 0.32) * 300)
    data[i * 2 + 1] = Math.min(255, (c[i] * 0.6 + d[i] * 0.4) * 300)
  }
  const t = new Data3DTexture(data, n, n, n)
  t.format = RGFormat
  t.wrapS = t.wrapT = t.wrapR = RepeatWrapping
  t.minFilter = t.magFilter = LinearFilter
  t.unpackAlignment = 1
  t.needsUpdate = true
  return t
}
