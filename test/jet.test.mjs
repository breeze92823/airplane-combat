import assert from 'node:assert'
import test from 'node:test'
import { PAINTS } from '../src/config.js'
import { detailPixels } from '../src/render/detailMap.js'
import { buildGear, buildJet, hingesOf, painted, paintColors, PART, PARTS } from '../src/render/jetModel.js'
import { SHAPES } from '../src/render/jetShapes.js'
import { JETS } from '../src/shared/jets.js'
import { BASE } from '../src/shared/tuning.js'

const LIMIT = [600, 2200, 5500] // triangles: far, middle, near

test('every level of detail is within its budget and the same size', () => {
  for (const level of [0, 1, 2]) {
    const g = buildJet(level)
    g.computeBoundingBox()
    const { min, max } = g.boundingBox
    assert.ok(g.index.count / 3 <= LIMIT[level], `level ${level}: ${g.index.count / 3} triangles`)
    assert.ok(Math.abs(max.x - 8.4) < 0.3 && Math.abs(min.x + 8.4) < 0.3 && Math.abs(max.y - 4.5) < 0.1 && Math.abs(max.z - 9.7) < 0.1)
    for (const k of ['position', 'normal', 'uv']) assert.ok(g.attributes[k].array.every(Number.isFinite), k)
  }
})

test('every jet of the shop has its own shape, within budget, with all moving parts', () => {
  assert.deepEqual(Object.keys(SHAPES), JETS.map((j) => j.id))
  const seen = new Set()
  for (const { id } of JETS) {
    for (const level of [0, 1, 2]) {
      const g = buildJet(level, id)
      assert.ok(g.index.count / 3 <= LIMIT[level] * 1.1, `${id} ${level}: ${g.index.count / 3} triangles`)
      for (const k of ['position', 'normal', 'uv']) assert.ok(g.attributes[k].array.every(Number.isFinite), `${id} ${k}`)
      if (level) continue
      g.computeBoundingBox()
      const { min, max } = g.boundingBox
      seen.add([min, max].flatMap((p) => p.toArray().map((x) => x.toFixed(1))).join())
    }
  }
  assert.equal(seen.size, 8)
})

test('all moving parts exist and their hinges are unit axes', () => {
  const used = new Set([...buildJet(2).attributes.part.array, ...buildGear().attributes.part.array])
  for (const [name, id] of Object.entries(PART)) assert.ok(used.has(id), name)
  assert.equal(used.size, PARTS) // the body is part 0
  for (const id in SHAPES) for (const h of hingesOf(id)) assert.ok(Math.abs(Math.hypot(...h.axis) - 1) < 1e-6)
})

test('the wheels stand on the deck', () => {
  const g = buildGear()
  g.computeBoundingBox()
  assert.ok(Math.abs(BASE.parkY + g.boundingBox.min.y - BASE.deck) < 0.15)
})

test('paints share buffers, and the own jet leaves out the stand-in pilot', () => {
  const g = buildJet(1)
  const a = painted(g, paintColors(PAINTS[0]))
  const b = painted(g, paintColors(PAINTS[1]), false)
  assert.equal(a.attributes.position, b.attributes.position)
  assert.notDeepEqual(a.attributes.color.array, b.attributes.color.array)
  assert.ok(b.drawRange.count < g.index.count && b.drawRange.count > g.index.count * 0.9)
})

test('the panel texture is level on average, so it does not tint the light', () => {
  const p = detailPixels(128)
  let x = 0
  let y = 0
  for (let i = 0; i < p.length; i += 4) {
    x += p[i] - 127.5
    y += p[i + 1] - 127.5
  }
  assert.ok(Math.abs(x) / (p.length / 4) < 1 && Math.abs(y) / (p.length / 4) < 1)
})
