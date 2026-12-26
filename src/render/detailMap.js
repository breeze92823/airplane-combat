// The surface of painted metal, made at load: one tile of panel lines, rivets, scratches and grime.
//   r, g  the normal's x and y       b  shade of the paint (0.8 = as painted)       a  wear, bare metal near 1
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three'
import { mulberry32 } from '../shared/math.js'

export const TILE = 4 // m the tile covers

// Noise that repeats at the edges of the tile.
function tileNoise(cells, rand) {
  const v = Float32Array.from({ length: cells * cells }, rand)
  return (x, y) => {
    const fx = x * cells, fy = y * cells
    const ix = Math.floor(fx), iy = Math.floor(fy)
    let u = fx - ix, w = fy - iy
    u *= u * (3 - 2 * u)
    w *= w * (3 - 2 * w)
    const x0 = ix % cells, x1 = (ix + 1) % cells, y0 = (iy % cells) * cells, y1 = ((iy + 1) % cells) * cells
    return (v[y0 + x0] * (1 - u) + v[y0 + x1] * u) * (1 - w) + (v[y1 + x0] * (1 - u) + v[y1 + x1] * u) * w
  }
}

export function detailPixels(n) {
  const rand = mulberry32(7)
  const height = new Float32Array(n * n) // m below (-) or above the skin
  const shade = new Float32Array(n * n)
  const wear = new Float32Array(n * n)
  const px = TILE / n // m per texel

  // Panels: the tile cut in two again and again.
  const panels = []
  const cut = (x, y, w, h, depth) => {
    const long = Math.max(w, h)
    if (depth > 6 || long < 0.2 || (long < 0.42 && rand() < 0.45)) return panels.push([x, y, w, h])
    const k = 0.35 + rand() * 0.3
    if (w > h * (0.8 + rand() * 0.4)) cut(x, y, w * k, h, depth + 1), cut(x + w * k, y, w * (1 - k), h, depth + 1)
    else cut(x, y, w, h * k, depth + 1), cut(x, y + h * k, w, h * (1 - k), depth + 1)
  }
  cut(0, 0, 1, 1, 0)
  const groove = 0.026 // m, half width
  const inset = 0.085 // m from the edge to the rivets
  const pitch = 0.19 // m between rivets
  for (const [x, y, w, h] of panels) {
    const tone = 0.955 + rand() * 0.09
    const riveted = rand() < 0.7
    const W = w * TILE, H = h * TILE
    const nx = Math.max(1, Math.round((W - inset * 2) / pitch)), ny = Math.max(1, Math.round((H - inset * 2) / pitch))
    const sx = (W - inset * 2) / nx, sy = (H - inset * 2) / ny
    for (let j = Math.round(y * n); j < Math.round((y + h) * n); j++) {
      for (let i = Math.round(x * n); i < Math.round((x + w) * n); i++) {
        const u = (i + 0.5) * px - x * TILE, v = (j + 0.5) * px - y * TILE
        const edge = Math.min(u, W - u, v, H - v)
        const o = j * n + i
        const g = Math.max(0, 1 - edge / groove)
        height[o] -= g * 0.02
        shade[o] = tone * (1 - g * 0.42)
        if (!riveted || edge > inset + 0.03) continue
        // The nearest rivet of the frame around the panel.
        const a = inset + Math.round((u - inset) / sx) * sx, b = inset + Math.round((v - inset) / sy) * sy
        const da = Math.min(Math.hypot(u - a, v - inset), Math.hypot(u - a, v - (H - inset)), Math.hypot(u - inset, v - b), Math.hypot(u - (W - inset), v - b))
        const r = Math.max(0, 1 - da / 0.026)
        height[o] += Math.sqrt(r) * 0.006
        shade[o] *= 1 - Math.max(0, 1 - Math.abs(da - 0.026) / 0.014) * 0.14
      }
    }
  }
  // Scratches: short bright lines, most of them along the airflow (v).
  for (let k = 0; k < 90; k++) {
    let x = rand() * n, y = rand() * n
    const a = Math.PI / 2 + (rand() - 0.5) * (rand() < 0.75 ? 0.5 : 3)
    const long = ((0.1 + rand() * 0.5) / px) | 0
    const deep = 0.35 + rand() * 0.6
    for (let i = 0; i < long; i++, x += Math.cos(a), y += Math.sin(a)) {
      const o = ((((y | 0) % n) + n) % n) * n + ((((x | 0) % n) + n) % n)
      wear[o] = Math.max(wear[o], deep * Math.min(1, (long - i) / 8, i / 8))
      height[o] -= 0.0015
    }
  }
  // Grime in soft patches, streaked along the airflow; paint chips along some panel edges.
  const soft = tileNoise(6, rand), fine = tileNoise(48, rand), streak = tileNoise(64, rand)
  const data = new Uint8Array(n * n * 4)
  const at = (i, j) => height[((j + n) % n) * n + ((i + n) % n)]
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const o = j * n + i
      const x = i / n, y = j / n
      const dirt = soft(x, y) * 0.6 + streak(x, (y * 0.125) % 1) * 0.25 + fine(x, y) * 0.15
      const chip = shade[o] < 0.8 && soft((x + 0.37) % 1, y) > 0.62 && fine(x, y) > 0.64 ? 0.85 : 0
      const dx = (at(i - 1, j) - at(i + 1, j)) / (2 * px), dy = (at(i, j - 1) - at(i, j + 1)) / (2 * px)
      const len = Math.hypot(dx, dy, 1)
      data[o * 4] = (dx / len) * 127.5 + 127.5
      data[o * 4 + 1] = (dy / len) * 127.5 + 127.5
      data[o * 4 + 2] = Math.min(1, shade[o] * (1.06 - dirt * 0.14) * 0.8) * 255
      data[o * 4 + 3] = Math.min(1, Math.max(wear[o], chip) * 0.8 + dirt * 0.2) * 255
    }
  }
  return data
}

export function createDetailMap(size) {
  const t = new DataTexture(detailPixels(size), size, size, RGBAFormat)
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}
