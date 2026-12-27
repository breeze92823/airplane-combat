import assert from 'node:assert'
import test from 'node:test'
import { Scene } from 'three'
import { createWrecks, cut } from '../src/render/wreck.js'
import { JETS } from '../src/shared/jets.js'
import { CORAL_ISLES as MAP } from '../src/shared/map.js'
import { ENDINGS, endingOf } from '../src/shared/wreck.js'

const level = { x: 0, y: 300, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 130 } // nose to -z, right is +x

test('the side and the ending follow from where the hit came from', () => {
  const count = (weapon, from, v = level) => {
    const n = { right: 0 }
    for (let seed = 0; seed < 400; seed++) {
      const e = endingOf(weapon, v, from, seed)
      assert.ok(ENDINGS.includes(e.end) && Math.abs(e.side) === 1)
      n[e.end] = (n[e.end] ?? 0) + 1
      if (e.side > 0) n.right++
    }
    return n
  }
  const right = { x: 200, y: 300, z: 0 }
  assert.equal(count('guns', right).right, 400)
  assert.equal(count('guns', { x: -200, y: 300, z: 0 }).right, 0)
  assert.equal(count('guns', right, { ...level, roll: Math.PI }).right, 0, 'upside down')
  assert.equal(count('guns', right, { ...level, yaw: Math.PI }).right, 0, 'flying the other way')
  const behind = count('guns', { x: 0, y: 300, z: 200 })
  assert.ok(behind.engine > behind.wing && behind.blast < 80)
  const beside = count('guns', right)
  assert.ok(beside.wing > beside.engine)
  assert.ok(count('missile', right).half > 250)
  assert.equal(count('crash', null).crash, 400)
  assert.deepEqual(endingOf('guns', level, right, 7), endingOf('guns', level, right, 7))
})

test('every jet is cut into pieces that together are the whole jet', () => {
  for (const { id } of JETS) {
    const n = (mask) => cut(0, id, mask).geometry.index.count
    const each = [1, 2, 4, 8, 16].map(n)
    assert.ok(each.every((k) => k > 60), `${id}: ${each}`)
    assert.equal(each.reduce((a, b) => a + b), n(31), id)
    assert.ok(cut(0, id, 8).centre.x > 3 && cut(0, id, 16).centre.x < -3 && cut(0, id, 1).centre.z < -3 && cut(0, id, 4).centre.z > 5, id)
  }
})

test('what a jet had lost before stays lost when it breaks up', () => {
  for (const { id } of JETS) {
    const n = (mask, ...lost) => cut(0, id, mask, lost).geometry.index.count
    const reach = (g) => { let x = 0; for (const i of g.index.array) x = Math.max(x, g.attributes.position.array[i * 3]); return x }
    assert.equal(n(31, 'finR', 'tipR'), n(31) - n('finR') - n('tipR'), id)
    assert.ok(reach(cut(0, id, 31, ['tipR']).geometry) < reach(cut(0, id, 31).geometry) - 0.5, `${id}: the tip is still there`)
    assert.equal(n(16, 'tipR'), n(16), 'the other wing is whole')
  }
})

function sky(most = 40) {
  const seen = {}
  const note = (name) => (...a) => { assert.ok(a.flat().every((x) => typeof x !== 'number' || !Number.isNaN(x)), name); seen[name] = (seen[name] ?? 0) + 1 }
  const spy = new Proxy({}, { get: (_, name) => note(name) })
  return { seen, wrecks: createWrecks(new Scene(), MAP, spy, spy, most) }
}
const over = (test) => { for (let i = 0; i < 4000; i++) { const x = (i % 63) * 50 - 1550, z = Math.floor(i / 63) * 50 - 1550; if (test(MAP.heightAt(x, z), x, z)) return { x, z } } }
const sea = over((h, x, z) => h < -8 && !MAP.hits(x, 60, z, 55))
const land = over((h, x, z) => h > 25 && h < 60 && Math.abs(MAP.heightAt(x + 20, z) - h) < 4 && Math.abs(MAP.heightAt(x, z + 20) - h) < 4)

test('every ending, everywhere, ends: one last blast, everything lands, nothing is left over', () => {
  for (const end of ENDINGS) for (const [where, at] of [['sea', sea], ['land', land], ['high', sea]]) for (const dist of [100, 2000]) for (const seed of [1, 2]) {
    const { seen, wrecks } = sky()
    const h = Math.max(0, MAP.heightAt(at.x, at.z))
    const pose = { ...level, x: at.x, z: at.z, y: where === 'high' ? 900 : h + (end === 'crash' ? 3 : 90), pitch: end === 'crash' ? -0.9 * (seed - 1) : 0 }
    const w = wrecks.start({ id: 'a', end, side: 1, seed, weapon: 'guns' }, pose, 0, 'sparrow', dist)
    const name = `${end} ${where} ${dist} ${seed}`
    let blown = w.done ? 0 : -1
    for (let t = 0; t < 22; t += 1 / 60) {
      wrecks.update(1 / 60, t)
      if (blown < 0 && w.done) blown = t
      for (const c of wrecks.pieces) if (c.on) {
        assert.ok(Number.isFinite(c.p.x + c.p.y + c.p.z + c.q.x), name)
        assert.ok(c.p.y > Math.max(0, MAP.heightAt(c.p.x, c.p.z)) - 6, `${name}: under the ground`)
      }
    }
    assert.ok(blown >= 0 && blown < 6.5, `${name}: over after ${blown} s`)
    assert.ok(seen.explosion >= (end === 'blast' || end === 'crash' ? 1 : 2), `${name}: ${JSON.stringify(seen)}`)
    assert.equal(wrecks.falling, 0, name)
  }
})

test('many at once stay within the pool, and a new map clears them', () => {
  const { wrecks } = sky(16)
  for (let i = 0; i < 30; i++) {
    wrecks.start({ id: `${i}`, end: ENDINGS[i % 5], side: 1, seed: i }, { ...level, x: sea.x, z: sea.z, y: 200 }, i, JETS[i % 8].id, 100)
    for (let k = 0; k < 6; k++) wrecks.update(1 / 30, 0)
    assert.ok(wrecks.falling <= 16)
  }
  wrecks.clear()
  assert.equal(wrecks.falling, 0)
})
