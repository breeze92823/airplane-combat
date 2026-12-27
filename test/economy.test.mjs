import assert from 'node:assert'
import test from 'node:test'
import { PILOTS, play } from '../scripts/economy.mjs'

test('the economy keeps its promises (scripts/economy.mjs)', () => {
  const { got } = play(PILOTS.average)
  assert.ok(got.wasp.round <= 3, `second jet after ${got.wasp.round} rounds`)
  assert.ok(got.bolt.day <= 2, `third jet on day ${got.bolt.day}`)
  assert.ok(got.nova.hours > 45 && got.nova.hours < 75, `all jets after ${got.nova.hours} h`)
  assert.ok(play(PILOTS.weak).got.bolt.day <= 3)
})
