import assert from 'node:assert'
import test from 'node:test'
import { packWounds } from '../src/shared/damage.js'
import { JETS } from '../src/shared/jets.js'
import { JetDamage, KINDS } from '../src/render/damage.js'
import { createJetMaterial } from '../src/render/jetMaterial.js'
import { cut } from '../src/render/wreck.js'

test('every jet has every part that can come off, and it is a small one', () => {
  for (const { id } of JETS) for (const kind of KINDS) {
    const { geometry, centre } = cut(0, id, kind)
    const n = geometry.index.count / 3
    assert.ok(n >= 4 && n < 420, `${id} ${kind}: ${n} triangles`)
    if (!kind.startsWith('stab')) assert.ok(centre.x * (kind.endsWith('R') ? 1 : -1) > 0.8, `${id} ${kind}: ${centre.x}`)
  }
})

test('parts go one after the other, come back, and never fly off in a new life', () => {
  const d = new JetDamage('sparrow', createJetMaterial('sparrow'))
  const set = (zones, quiet) => { const lost = zones.reduce((a, b) => a + b); d.set(1 - lost / 100, packWounds([...zones], lost, 100, 0), quiet); return [d.off.splice(0), d.on.splice(0)] }
  assert.deepEqual(set([10, 0, 0, 0]), [[], []])
  assert.deepEqual(set([20, 0, 0, 0]), [['aileronR'], []])
  assert.deepEqual(set([45, 0, 20, 0]), [['flapR', 'tipR', 'rudderR'], []])
  assert.deepEqual(set([0, 0, 0, 0]), [[], ['aileronR', 'flapR', 'tipR', 'rudderR']])
  assert.deepEqual(set([45, 0, 45, 0], true), [[], []])
  assert.ok(d.missing.has('finR') && !d.missing.has('finL'))
  // Marks ease out, and end.
  set([0, 0, 0, 0])
  for (let i = 0; i < 600; i++) d.ease(1 / 60)
  assert.equal(d.u.harm.value, 0)
})
