import assert from 'node:assert'
import test from 'node:test'
import { nextGoal } from '../src/goal.js'
import { JETS, UPGRADES, xpFor } from '../src/shared/jets.js'

const s = { jets: ['sparrow'], up: Object.fromEntries(UPGRADES.map((u) => [u.id, 0])) }
test('there is always a next goal until everything is owned', () => {
  assert.equal(nextGoal(null, 0, 0), '')
  assert.equal(nextGoal(s, 300, 300), 'Wasp: $900 to go')
  assert.equal(nextGoal(s, 5000, xpFor(9)), 'You can buy the Wasp!')
  assert.match(nextGoal({ ...s, jets: ['sparrow', 'wasp'] }, 90000, 1000), /^Bolt: .* to level 6$/)
  const all = { jets: JETS.map((j) => j.id), up: { ...s.up, guns: 1 } }
  assert.equal(nextGoal(all, 100, 1e9), 'Engine 1: $300 to go')
  assert.equal(nextGoal({ ...all, up: Object.fromEntries(UPGRADES.map((u) => [u.id, 10])) }, 0, 1e9), '')
})
