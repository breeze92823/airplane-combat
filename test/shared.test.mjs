// Run with `npm test`. The server repo runs the same vectors (test/Flight.test.ts there).
import assert from 'node:assert'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { createFlight, packFlight, stepFlight } from '../src/shared/flight.js'
import { BASE_PADS, BASE_PARK, CORAL_ISLES } from '../src/shared/map.js'
import { BASE } from '../src/shared/tuning.js'
import { WALK } from '../src/deck/config.js'
import { createWalker, DECK_SOLIDS, jetSolids, sight, stepWalker } from '../src/deck/physics.js'
import { Predictor } from '../src/net/predict.js'
import { TickClock, Track } from '../src/net/interp.js'
import { mulberry32 } from '../src/shared/math.js'

const vectors = JSON.parse(readFileSync(new URL('./flight-vectors.json', import.meta.url)))
const idle = vectors.idle

test('flight matches the shared vectors', () => {
  for (const c of vectors.flight) {
    const s = createFlight(...c.start)
    let shots = 0
    for (const [n, input] of c.runs) for (let i = 0; i < n; i++) if (stepFlight(s, { ...idle, ...input })) shots++
    assert.equal(shots, c.shots, c.name)
    packFlight(s).forEach((v, i) => assert.ok(Math.abs(v - c.end[i]) < 1e-6, `${c.name} field ${i}`))
  }
  for (const [x, z, h] of vectors.heights) assert.ok(Math.abs(CORAL_ISLES.heightAt(x, z) - h) < 1e-6)
})

test('src/shared and the vectors are identical in the server repo', (t) => {
  const there = new URL('../../Jet-clash-backend/', import.meta.url)
  if (!existsSync(there)) return t.skip('server repo not next door')
  const same = (f) => assert.equal(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), readFileSync(new URL(f, there), 'utf8'), `${f}: run npm run sync`)
  for (const f of readdirSync(new URL('../src/shared', import.meta.url))) same(`src/shared/${f}`)
  same('test/flight-vectors.json')
})

test('prediction agrees with a server that answers late', () => {
  const p = new Predictor()
  const server = createFlight()
  const rand = mulberry32(4)
  const wire = []
  let ack = 0
  for (let i = 0; i < 600; i++) {
    const input = { ...idle, aimYaw: Math.sin(i / 40) * 2, aimPitch: Math.sin(i / 25) * 0.6, throttle: i % 200 < 80 ? 1 : 0, roll: i % 97 === 0 ? 1 : 0, buttons: rand() < 0.5 ? 1 : 0 }
    p.step(input)
    wire.push(input)
    if (i >= 6) {
      const late = wire[i - 6]
      stepFlight(server, late)
      ack = late.seq
      if (i % 2) {
        p.reconcile(packFlight(server), ack)
        assert.ok(p.lastError < 1e-9, `step ${i}: ${p.lastError}`)
      }
    }
  }
})

test('a wrong prediction glides back, a jump snaps', () => {
  const p = new Predictor()
  for (let i = 0; i < 10; i++) p.step({ ...idle })
  const out = {}
  const truth = packFlight(p.state)
  const x = p.state.x
  truth[0] += 8
  p.reconcile(truth, 10)
  assert.ok(Math.abs(p.draw(1, 0, out).x - x) < 1e-9, 'nothing jumps on screen')
  for (let i = 0; i < 60; i++) p.draw(1, 1 / 60, out)
  assert.ok(Math.abs(out.x - x - 8) < 0.01, 'and it ends up where the server says')
  truth[0] += 500
  p.reconcile(truth, 10)
  assert.ok(Math.abs(p.draw(1, 0, out).x - truth[0]) < 1e-9)
  p.reconcile(truth, 5000)
  p.step({ ...idle })
  assert.ok(p.seq > 5010, 'continues ahead of the server count after a long stall')
})

test('other jets move smoothly through jittery patches', () => {
  const clock = new TickClock()
  const track = new Track()
  const rand = mulberry32(8)
  const patches = []
  for (let tick = 0; tick < 900; tick += 2) patches.push({ tick, at: (tick * 1000) / 30 + 50 + rand() * 25 })
  const out = {}
  let lastX = null
  let worst = 0
  let n = 0
  for (let now = 0; now < 29000; now += 16.7) {
    while (n < patches.length && patches[n].at <= now) {
      const t = patches[n++].tick
      clock.onPatch(t, now)
      track.push(t, { x: t * 4, y: 0, z: 0, yaw: -Math.PI / 2, pitch: 0, speed: 120 })
    }
    if (!track.sample(clock.renderTick(now), out) || now < 1500) continue
    if (lastX !== null) worst = Math.max(worst, Math.abs(out.x - lastX - 120 * 0.0167))
    lastX = out.x
  }
  assert.ok(worst < 0.6, `worst frame-to-frame error ${worst.toFixed(2)} m`)
})

const solids = [...DECK_SOLIDS, ...jetSolids(BASE_PARK.x, BASE_PARK.z), ...BASE_PADS.flatMap((p) => jetSolids(p.x, p.z))]
const inside = (w, b) => w.y < b.top - WALK.step && w.y + WALK.height > b.bottom && Math.abs(w.x - b.x) < b.w / 2 + WALK.radius - 1e-6 && Math.abs(w.z - b.z) < b.d / 2 + WALK.radius - 1e-6

test('a walker never leaves the deck or ends up inside something', () => {
  const rand = mulberry32(3)
  for (let run = 0; run < 60; run++) {
    const w = createWalker(BASE_PARK.x - 11, BASE_PARK.z - 2, 0)
    let input = {}
    for (let i = 0; i < 1800; i++) {
      if (i % 45 === 0) {
        const a = rand() * 7
        input = { x: Math.sin(a), z: Math.cos(a), sprint: rand() < 0.6 }
      }
      stepWalker(w, { ...input, jump: rand() < 0.02 }, solids, 1 / 60)
      assert.ok(Math.abs(w.x) < 55 && Math.abs(w.z) < 130 && w.y >= BASE.deck && w.y < 60, JSON.stringify(w))
      // One step may leave a corner between two boxes; it must not stay stuck in there.
      if (i % 45 === 44) for (const b of solids) assert.ok(!inside(w, b), `run ${run} step ${i} ${JSON.stringify([w, b])}`)
    }
  }
})

test('walking, sprinting, jumping and stopping', () => {
  const w = createWalker(0, 20, 0)
  const go = (n, input) => { for (let i = 0; i < n; i++) stepWalker(w, { x: 0, z: 0, ...input }, solids, 1 / 60) }
  go(60, { z: -1 })
  assert.ok(Math.abs(w.vz + WALK.speed) < 0.01 && w.grounded)
  assert.ok(Math.abs(Math.abs(w.facing) - Math.PI) < 0.01, 'faces where it walks')
  go(60, { z: -1, sprint: true })
  assert.ok(Math.abs(w.vz + WALK.sprint) < 0.01)
  go(30)
  assert.equal(w.vz, 0)
  go(1, { jump: true })
  let top = 0
  for (let i = 0; i < 90; i++) { go(1); top = Math.max(top, w.y - BASE.deck) }
  assert.ok(top > 1.8 && top < 3 && w.grounded && w.y === BASE.deck, `${top}`)
})

test('the camera sees walls', () => {
  const hangar = DECK_SOLIDS[0]
  const eye = { x: hangar.x + hangar.w / 2 + 5, y: BASE.deck + 2, z: hangar.z }
  assert.ok(Math.abs(sight(eye, { ...eye, x: eye.x - 10 }, DECK_SOLIDS) - 0.5) < 1e-9)
  assert.equal(sight(eye, { ...eye, x: eye.x + 10 }, DECK_SOLIDS), 1)
})
