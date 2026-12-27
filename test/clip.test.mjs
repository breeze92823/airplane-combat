import assert from 'node:assert'
import test from 'node:test'
import { Group } from 'three'
import { ClipPlayer, sampleTrack } from '../src/avatar/clip.js'

test('clips clamp at their ends and ease between keys', () => {
  const keys = [[0.5, 0, 0, 0], [1.5, 90, 0, 10]]
  const at = (t) => sampleTrack(keys, t, [0, 0, 0])
  assert.deepEqual([at(0), at(9), at(1)], [[0, 0, 0], [90, 0, 10], [45, 0, 5]])
})
test('a clip moves its bones, only the upper ones in the cockpit, and ends', () => {
  const root = new Group()
  for (const name of ['ArmR1', 'LegR1']) root.add(Object.assign(new Group(), { name }))
  const p = new ClipPlayer(root)
  p.play({ len: 1, loop: false, tracks: { ArmR1: [[0, 90, 0, 0]], LegR1: [[0, 90, 0, 0]], Nobody: [[0, 1, 1, 1]], Empty: [] } })
  assert.ok(p.update(0.5, { seated: true }))
  assert.ok(Math.abs(root.children[0].quaternion.x - Math.SQRT1_2) < 1e-6 && root.children[1].quaternion.x === 0)
  assert.equal(p.update(0.6), false)
  p.play('nonsense')
  assert.equal(p.update(0.1), false)
})
