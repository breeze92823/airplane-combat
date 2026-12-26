import assert from 'node:assert'
import test from 'node:test'
import { DRUMS, LOOPS, SOUNDS } from '../src/audio/bank.js'
import { RATE } from '../src/audio/clip.js'
import { Voices } from '../src/audio/voices.js'
import { mulberry32 } from '../src/shared/math.js'

test('every sound is clean: no clipping, no silence, no click at the end', () => {
  const rand = mulberry32(1)
  const t0 = performance.now()
  for (const [name, s] of Object.entries(SOUNDS)) for (let n = 0; n < (s.takes ?? 1); n++) {
    const d = s.make(rand, n)
    let top = 0, sum = 0
    for (const v of d) { top = Math.max(top, Math.abs(v)); sum += v * v }
    assert.ok(Number.isFinite(sum) && top > 0.85 && top <= 0.901, `${name} peak ${top}`)
    assert.ok(Math.abs(d.at(-1)) < 0.001 && Math.sqrt(sum / d.length) > 0.01, name)
  }
  for (const [name, f] of [...Object.entries(LOOPS), ...Object.entries(DRUMS)]) {
    const d = f(rand)
    assert.ok(d.every(Number.isFinite), name)
    if (LOOPS[name]) assert.ok(Math.abs(d.at(-1) - d[0]) < 0.35, `${name} joins up`)
  }
  console.log(`      all samples in ${Math.round(performance.now() - t0)} ms`)
})

// A minute of the worst fight: 15 jets shooting, base guns, missiles and blasts at random distances.
function fight(count) {
  const v = new Voices(count, SOUNDS), r = mulberry32(5)
  const length = Object.fromEntries(Object.entries(SOUNDS).map(([k, s]) => [k, s.make(mulberry32(2), 0).length / RATE]))
  const stats = { most: 0, alarms: 0, heard: 0, lost: 0 }
  const say = (name, t, vol) => v.ask(name, t, length[name], vol)
  for (let t = 0; t < 60; t += 1 / 60) {
    const roll = (perSecond) => r() < perSecond / 60
    for (let i = 0; i < 14; i++) if (roll(5)) say('gunAt', t, 0.34 / (1 + (r() * 6) ** 2))
    if (roll(9)) say('gun', t, 0.34)
    if (roll(14)) say('flak', t, 0.5 * r())
    if (roll(4)) say('explosion', t, 0.9 * r())
    if (roll(4)) say('boom', t, 0.7 * r())
    if (roll(3)) say('missileAt', t, 0.4 * r())
    if (roll(6)) say('hit', t, 0.3) ? stats.heard++ : stats.lost++
    if (roll(4)) { stats.alarms++; const got = say('warnMissile', t, 0.34); assert.ok(got?.voice, 'an alarm is always heard') }
    stats.most = Math.max(stats.most, v.busy(t))
    for (const [name, s] of Object.entries(SOUNDS)) assert.ok(v.list.filter((o) => o.until > t && o.name === name).length <= s.cap, name)
  }
  return stats
}
test('a full fight stays within its voices and never loses what matters', () => {
  for (const count of [16, 32]) {
    const s = fight(count)
    assert.ok(s.most <= count && s.alarms > 100)
    assert.ok(s.heard / (s.heard + s.lost) > 0.98, `${count} voices: ${s.lost} hits lost`)
  }
})
test('blasts at the same moment become one bigger blast', () => {
  const v = new Voices(16, SOUNDS)
  assert.ok(v.ask('explosion', 1, 2, 0.5).voice)
  assert.ok(v.ask('explosion', 1.02, 2, 0.5).merge)
  assert.ok(v.ask('explosion', 1.2, 2, 0.5).voice)
})
