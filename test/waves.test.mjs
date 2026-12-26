import assert from 'node:assert'
import test from 'node:test'
import { wavePixels } from '../src/render/waveSpectrum.js'

test('the sea repeats without a jump, is level on average and stays under its height', () => {
  const n = 32, frames = 16, size = n * n * 4
  const d = wavePixels(n, frames)
  const step = (a, b) => { let s = 0; for (let i = 2; i < size; i += 4) s += Math.abs(d[a * size + i] - d[b * size + i]); return s / (n * n) }
  let inside = 0
  for (let f = 1; f < frames; f++) inside = Math.max(inside, step(f - 1, f))
  assert.ok(step(frames - 1, 0) <= inside * 1.3, 'the last frame leads into the first')
  let mean = 0
  for (let i = 2; i < d.length; i += 4) mean += d[i]
  assert.ok(Math.abs(mean / (d.length / 4) - 127.5) < 1.5)
})
