// One repeating tile for all of the land, made at load. Each channel is a surface, 0.5 = average:
//   r sand ripples and grains   g tufts of grass   b cracked rock   a soft patches (used very large)
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three'
import { mulberry32 } from '../shared/math.js'

// Noise that repeats at the edges of the tile, 0..1.
function tiled(cx, cy, rand) {
  const v = Float32Array.from({ length: cx * cy }, rand)
  return (x, y) => {
    const fx = (((x % 1) + 1) % 1) * cx, fy = (((y % 1) + 1) % 1) * cy
    const ix = Math.floor(fx), iy = Math.floor(fy)
    let u = fx - ix, w = fy - iy
    u *= u * (3 - 2 * u)
    w *= w * (3 - 2 * w)
    const x0 = ix % cx, x1 = (ix + 1) % cx, y0 = (iy % cy) * cx, y1 = ((iy + 1) % cy) * cx
    return (v[y0 + x0] * (1 - u) + v[y0 + x1] * u) * (1 - w) + (v[y1 + x0] * (1 - u) + v[y1 + x1] * u) * w
  }
}

// Broken stone: every block has its own height and dark joints around it.
function blocks(cx, cy, rand) {
  const px = Float32Array.from({ length: cx * cy }, () => 0.15 + rand() * 0.7)
  const py = Float32Array.from({ length: cx * cy }, () => 0.15 + rand() * 0.7)
  const tone = Float32Array.from({ length: cx * cy }, () => rand() * 0.45)
  return (x, y) => {
    const fx = (((x % 1) + 1) % 1) * cx, fy = (((y % 1) + 1) % 1) * cy
    const ix = Math.floor(fx), iy = Math.floor(fy)
    let first = 9, second = 9, own = 0
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const k = ((iy + j + cy) % cy) * cx + ((ix + i + cx) % cx)
        const dx = ix + i + px[k] - fx, dy = iy + j + py[k] - fy, d = Math.sqrt(dx * dx + dy * dy)
        if (d < first) { second = first; first = d; own = tone[k] } else if (d < second) second = d
      }
    }
    return Math.min(1, (second - first) * 5) * (0.55 + own)
  }
}

export function groundPixels(n) {
  const rand = mulberry32(17)
  const a = tiled(4, 4, rand), b = tiled(9, 9, rand), c = tiled(21, 21, rand), d = tiled(47, 47, rand), e = tiled(101, 101, rand)
  const blade = tiled(90, 34, rand), blade2 = tiled(38, 96, rand)
  const block = blocks(6, 10, rand), block2 = blocks(15, 23, rand)
  const out = new Float32Array(n * n * 4)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = i / n, y = j / n, o = (j * n + i) * 4
      const wx = (b(x, y) - 0.5) * 0.09, wy = (b(y, x) - 0.5) * 0.09
      out[o] = Math.sin((y * 14 + (a(x, y) + b(x, y)) * 1.6) * Math.PI * 2) * 0.22 + e(x, y) * 0.5 + d(x, y) * 0.2
      out[o + 1] = Math.max(blade(x + wx, y), blade2(x, y + wy)) * 0.75 + c(x, y) * 0.5 + b(x, y) * 0.25
      out[o + 2] = block(x + wx * 0.5, y + wy * 0.5) * 0.75 + block2(x + wx * 0.3, y + wy * 0.3) * 0.4 + d(x, y) * 0.25
      out[o + 3] = a(x, y) * 0.5 + b(x, y) * 0.32 + c(x, y) * 0.18
    }
  }
  // Bring every channel to the same average and strength, so the shader can treat them alike.
  const data = new Uint8Array(n * n * 4)
  for (let k = 0; k < 4; k++) {
    let mean = 0, dev = 0
    for (let i = k; i < out.length; i += 4) mean += out[i]
    mean /= n * n
    for (let i = k; i < out.length; i += 4) dev += (out[i] - mean) ** 2
    dev = Math.sqrt(dev / (n * n))
    for (let i = k; i < out.length; i += 4) data[i] = Math.max(0, Math.min(255, 127.5 + ((out[i] - mean) / dev) * 46))
  }
  return data
}

export function createGroundMap(size) {
  const t = new DataTexture(groundPixels(size), size, size, RGBAFormat)
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}
