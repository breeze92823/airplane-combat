import assert from 'node:assert'
import test from 'node:test'
import { bakeLight, buildChunks } from '../src/render/terrainMesh.js'
import { CORAL_ISLES as map } from '../src/shared/map.js'

const light = bakeLight(map.grid, { x: 0.38, y: 0.743, z: 0.548 }, map.islands[0])
const chunks = buildChunks(map.grid, light)

test('what is drawn up close is exactly what jets collide with', () => {
  let n = 0
  for (const c of chunks) {
    const g = c.geometries[0]
    const p = g.attributes.position.array
    const index = g.index.array
    for (let i = 0; i < index.length; i += 3 * 97) {
      const [a, b, d] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3]
      const up = (p[b + 2] - p[a + 2]) * (p[d] - p[a]) - (p[b] - p[a]) * (p[d + 2] - p[a + 2])
      if (Math.abs(up) < 1) continue // a skirt
      assert.ok(up > 0, 'faces up')
      const at = (k) => p[a + k] * 0.5 + p[b + k] * 0.3 + p[d + k] * 0.2
      assert.ok(Math.abs(map.heightAt(at(0), at(2)) - at(1)) < 0.01)
      n++
    }
  }
  assert.ok(n > 800)
})

test('the land stays within its triangle budget', () => {
  const sum = [0, 1, 2].map((l) => chunks.reduce((s, c) => s + c.geometries[l].index.count / 3, 0))
  assert.ok(sum[0] < 110_000 && sum[1] < 32_000 && sum[2] < 10_000, sum.join())
})
