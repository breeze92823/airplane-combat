import assert from 'node:assert'
import test from 'node:test'
import { createDriver, SCENES, SCENE_STEPS, startState, toButtons } from '../src/bench/route.js'
import { summarize } from '../src/bench/stats.js'
import { createGovernor, qualityLevels } from '../src/quality.js'
import { createFlight, stepFlight, unpackFlight } from '../src/shared/flight.js'
import { CORAL_ISLES } from '../src/shared/map.js'

// Runs a governor for `seconds` on a device: cost(level, second) = ms per frame. Returns every change.
function run(g, seconds, cost) {
  const moves = []
  for (let t = 0; t < seconds; ) {
    const ms = cost(g.level, t)
    t += ms / 1000
    if (g.frame(ms)) moves.push([Math.round(t), g.level])
  }
  return moves
}

test('resolution goes before effects, and no step is wasted', () => {
  const show = (l) => l.map((x) => [+x.dpr.toFixed(2), x.preset.bloom, x.preset.particles])
  assert.deepEqual(show(qualityLevels('High', 2)), [[2, true, 1], [1.7, true, 1], [1.44, true, 1], [1.2, true, 1], [1.2, false, 0.7], [1.2, false, 0.4]])
  assert.deepEqual(show(qualityLevels('High', 1)), [[1, true, 1], [0.85, true, 1], [0.72, true, 1], [0.72, false, 0.7], [0.72, false, 0.4]])
  assert.deepEqual(show(qualityLevels('Low', 3)), [[1, false, 0.4], [0.85, false, 0.4], [0.72, false, 0.4]])
})

test('a fast device is left alone', () => {
  assert.deepEqual(run(createGovernor(6), 300, () => 16.7), [])
  assert.deepEqual(run(createGovernor(6), 60, () => 8.3), [])
})

test('a slow device goes down until it is smooth, and does not flicker', () => {
  const g = createGovernor(6)
  const moves = run(g, 600, (level) => Math.max(16.7, 31 - level * 5))
  assert.equal(moves.filter(([t]) => t < 12).at(-1)[1], 3)
  assert.ok(moves.length <= 16, `${moves.length} changes in 10 minutes`)
  assert.ok(moves.filter(([t]) => t > 300).length <= 4)
})

test('comes back up when the fight is over', () => {
  const g = createGovernor(6)
  run(g, 20, (level) => Math.max(16.7, 30 - level * 5))
  assert.ok(g.level > 0)
  run(g, 120, () => 16.7)
  assert.equal(g.level, 0)
})

test('held at 30 fps by the browser: full quality, not the lowest', () => {
  const g = createGovernor(6)
  const moves = run(g, 100, () => 33.3)
  assert.equal(g.level, 0)
  assert.ok(moves.at(-1)[0] < 30)
})

test('slow at every level but better at the lowest: stays there', () => {
  const g = createGovernor(6)
  run(g, 60, (level) => 60 - level * 6)
  assert.equal(g.level, 5)
})

test('a screen that refreshes at 57 or 55.6 is smooth, too', () => {
  for (const fps of [57.2, 55.6]) {
    const g = createGovernor(6)
    assert.deepEqual(run(g, 100, () => 1000 / fps), [])
    run(g, 20, (level) => Math.max(1000 / fps, 30 - level * 5))
    assert.ok(g.level > 0)
    run(g, 120, () => 1000 / fps)
    assert.equal(g.level, 0)
  }
})

test('one long stall changes nothing', () => {
  const g = createGovernor(6)
  assert.deepEqual(run(g, 60, (_, t) => (Math.floor(t) % 10 === 5 ? 900 : 16.7)), [])
})

test('the benchmark flies the same way twice and hits nothing', () => {
  const fly = (scene) => {
    const s = createFlight()
    unpackFlight(startState(scene), s)
    const drive = createDriver(scene)
    const input = {}
    for (let i = 0; i < SCENE_STEPS; i++) {
      drive(s, i, input)
      stepFlight(s, { seq: 0, roll: 0, view: 0, ...input, buttons: toButtons(input) })
      if (!s.ground) assert.ok(!CORAL_ISLES.hits(s.x, s.y, s.z, 4), `${scene.name} hits something at step ${i}: ${[s.x, s.y, s.z].map(Math.round)}`)
    }
    return [s.x, s.y, s.z]
  }
  for (const scene of SCENES) assert.deepEqual(fly(scene), fly(scene))
})

test('summary of frame times', () => {
  const s = summarize([...Array(99).fill(10), 110])
  assert.deepEqual([s.mean, s.median, s.worst1], [11, 10, 110])
})
