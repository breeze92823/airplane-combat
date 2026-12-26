// Ocean waves from a real wind spectrum (Phillips, as in Tessendorf's ocean papers), summed with an
// inverse FFT. Doing that every frame is too much for a phone, so all frames of one loop are worked
// out while loading: every wave's speed is rounded so that it fits the loop a whole number of times.
//   r, g  slope along x and z      b  height      a  foam (sharp crests)
import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three'
import { mulberry32 } from '../shared/math.js'

export const WAVES = { tile: 230, seconds: 12, slope: 0.17, height: 1.25 } // m, s, and what 1.0 stands for

// In-place inverse FFT of n complex numbers, `step` apart.
function fft(re, im, start, step, n, cos, sin) {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const a = start + i * step, b = start + j * step
      let t = re[a]; re[a] = re[b]; re[b] = t
      t = im[a]; im[a] = im[b]; im[b] = t
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, jump = n / len
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const a = start + (i + k) * step, b = a + half * step
        const c = cos[k * jump], s = sin[k * jump]
        const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c
        re[b] = re[a] - x
        im[b] = im[a] - y
        re[a] += x
        im[a] += y
      }
    }
  }
}

export function wavePixels(n, frames) {
  const rand = mulberry32(77)
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand() * 0.9999)) * Math.cos(rand() * Math.PI * 2)
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2)
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((i / n) * Math.PI * 2); sin[i] = Math.sin((i / n) * Math.PI * 2) }
  const total = n * n
  const ar = new Float64Array(total), ai = new Float64Array(total), speed = new Float64Array(total)
  const wind = 11, windX = 0.82, windZ = 0.57, g = 9.81
  const longest = (wind * wind) / g
  const base = (Math.PI * 2) / WAVES.seconds
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const o = j * n + i
      const kx = ((i < n / 2 ? i : i - n) * Math.PI * 2) / WAVES.tile, kz = ((j < n / 2 ? j : j - n) * Math.PI * 2) / WAVES.tile
      const k2 = kx * kx + kz * kz
      if (!k2) continue
      const k = Math.sqrt(k2)
      const along = (kx * windX + kz * windZ) / k
      // Waves against the wind are weaker; the very shortest are left to the shader's second layer.
      const p = (Math.exp(-1 / (k2 * longest * longest)) / (k2 * k2)) * along * along * (along < 0 ? 0.12 : 1) * Math.exp(-k2 * 0.9)
      const a = Math.sqrt(p / 2)
      ar[o] = normal() * a
      ai[o] = normal() * a
      speed[o] = Math.max(1, Math.round(Math.sqrt(g * k) / base)) * base
    }
  }
  const heights = Array.from({ length: frames }, () => new Float32Array(total))
  const re = new Float64Array(total), im = new Float64Array(total)
  let top = 0
  for (let f = 0; f < frames; f++) {
    const t = (f / frames) * WAVES.seconds
    for (let o = 0; o < total; o++) {
      const w = -speed[o] * t, c = Math.cos(w), s = Math.sin(w)
      re[o] = ar[o] * c - ai[o] * s
      im[o] = ar[o] * s + ai[o] * c
    }
    for (let j = 0; j < n; j++) fft(re, im, j * n, 1, n, cos, sin)
    for (let i = 0; i < n; i++) fft(re, im, i, n, n, cos, sin)
    const h = heights[f]
    for (let o = 0; o < total; o++) { h[o] = re[o]; top = Math.max(top, Math.abs(re[o])) }
  }
  const data = new Uint8Array(total * 4 * frames)
  const scale = WAVES.height / top
  const cell = WAVES.tile / n
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)))
  for (let f = 0; f < frames; f++) {
    const h = heights[f]
    for (let j = 0; j < n; j++) {
      const up = ((j + n - 1) % n) * n, down = ((j + 1) % n) * n, row = j * n
      for (let i = 0; i < n; i++) {
        const l = (i + n - 1) % n, r = (i + 1) % n, v = h[row + i]
        const sx = ((h[row + r] - h[row + l]) * scale) / (2 * cell), sz = ((h[down + i] - h[up + i]) * scale) / (2 * cell)
        const sharp = ((4 * v - h[row + l] - h[row + r] - h[up + i] - h[down + i]) * scale) / (cell * cell)
        const o = (f * total + row + i) * 4
        data[o] = byte(sx / WAVES.slope / 2 + 0.5)
        data[o + 1] = byte(sz / WAVES.slope / 2 + 0.5)
        data[o + 2] = byte((v * scale) / WAVES.height / 2 + 0.5)
        data[o + 3] = byte(sharp * 4)
      }
    }
  }
  return data
}

export function createWaves(n, frames) {
  const t = new DataArrayTexture(wavePixels(n, frames), n, n, frames)
  t.format = RGBAFormat
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}
