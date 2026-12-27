import assert from 'node:assert'
import test from 'node:test'
import { hullShape } from '../src/render/boss.js'
import { BOSS, BOSS_PARTS, bossAt, bossPart, bossPartAt, bossId, hitsBoss } from '../src/shared/boss.js'

test('the drawn hull is the one jets crash into, and light enough for a phone', () => {
  const g = hullShape()
  g.computeBoundingBox()
  assert.ok(Math.abs(g.boundingBox.min.z + BOSS.hull.z) < 8)
  assert.ok(g.attributes.position.count / 3 < 2500, `${g.attributes.position.count / 3} triangles`)
})
test('every part sticks out of the hull, so bullets reach it', () => {
  const at = bossAt(20, {})
  BOSS_PARTS.forEach((p, i) => {
    const o = bossPartAt(i, at, {})
    assert.ok(!hitsBoss(at, o.x, o.y, o.z, 0), p.name)
    assert.equal(bossPart(bossId(i)), i)
  })
  assert.equal(bossPart('someone'), -1)
})
