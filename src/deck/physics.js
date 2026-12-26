// Walking on a base: a flat deck with a few boxes on it, so no physics engine. Everything here is in
// the base's own axes (shared/map.js): the runway points to -z. No Three.js, so the tests can run it.
import { BASE_PARTS } from '../shared/map.js'
import { BASE } from '../shared/tuning.js'
import { WALK } from './config.js'

const box = (x, z, w, d, bottom, top) => ({ x, z, w, d, bottom, top })

export const DECK_SOLIDS = Object.entries(BASE_PARTS)
  .filter(([name]) => name !== 'deck')
  .map(([, p]) => box(p.x, p.z, p.w, p.d, p.y - p.h / 2, p.y + p.h / 2))

// A parked jet: the body, and the wings overhead.
export const jetSolids = (x, z) => [box(x, z, 4.6, 19, BASE.deck, BASE.deck + 4.6), box(x, z + 2, 17, 8, BASE.deck + 2, BASE.deck + 3.4)]

export const createWalker = (x, z, facing) => ({ x, y: BASE.deck, z, vx: 0, vy: 0, vz: 0, facing, grounded: true, air: 0, jump: 0 })

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const near = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)

// One step. input: { x, z } the wished direction (length 0..1), sprint, jump.
export function stepWalker(w, input, solids, dt) {
  const speed = input.sprint ? WALK.sprint : WALK.speed
  const tx = input.x * speed
  const tz = input.z * speed
  const len = Math.hypot(input.x, input.z)
  const rate = (!w.grounded ? WALK.airAccel : len > 0.01 ? WALK.accel : WALK.decel) * dt
  const gap = Math.hypot(tx - w.vx, tz - w.vz)
  const k = gap > rate ? rate / gap : 1
  w.vx += (tx - w.vx) * k
  w.vz += (tz - w.vz) * k

  // A jump counts a little before landing and a little after leaving a ledge.
  w.air = w.grounded ? 0 : w.air + dt
  w.jump = input.jump ? WALK.jumpBuffer : Math.max(0, w.jump - dt)
  if (w.jump > 0 && w.air <= WALK.coyote) {
    w.vy = WALK.jumpSpeed
    w.jump = 0
    w.air = WALK.coyote + 1
    w.grounded = false
  }
  w.vy -= WALK.gravity * dt

  w.x += w.vx * dt
  w.z += w.vz * dt
  const R = WALK.radius
  for (const b of solids) {
    if (w.y >= b.top - WALK.step || w.y + WALK.height <= b.bottom) continue // over or under it
    const dx = w.x - b.x
    const dz = w.z - b.z
    const px = b.w / 2 + R - Math.abs(dx)
    const pz = b.d / 2 + R - Math.abs(dz)
    if (px <= 0 || pz <= 0) continue
    // Out through the nearest side; what is left of the speed slides along it.
    if (px < pz) {
      w.x += dx < 0 ? -px : px
      w.vx = 0
    } else {
      w.z += dz < 0 ? -pz : pz
      w.vz = 0
    }
  }
  // Nobody falls into the sea.
  const { deck } = BASE_PARTS
  w.x = near(w.x, -deck.w / 2 + R, deck.w / 2 - R)
  w.z = near(w.z, -deck.d / 2 + R, deck.d / 2 - R)

  let floor = BASE.deck
  for (const b of solids) {
    if (b.top > floor && w.y >= b.top - WALK.step && Math.abs(w.x - b.x) < b.w / 2 + R * 0.5 && Math.abs(w.z - b.z) < b.d / 2 + R * 0.5) floor = b.top
  }
  w.y += w.vy * dt
  w.grounded = w.vy <= 0 && w.y <= floor + (w.grounded ? 0.05 : 0)
  if (w.grounded) {
    w.y = floor
    w.vy = 0
  }
  if (len > 0.05) {
    const turn = wrap(Math.atan2(input.x, input.z) - w.facing)
    w.facing = wrap(w.facing + near(turn, -WALK.turn * dt, WALK.turn * dt))
  }
}

// How far along a -> b one sees before a solid, 0..1.
export function sight(a, b, solids) {
  let free = 1
  for (const s of solids) {
    let from = 0
    let to = 1
    for (const [o, d, lo, hi] of [
      [a.x, b.x - a.x, s.x - s.w / 2, s.x + s.w / 2],
      [a.y, b.y - a.y, s.bottom, s.top],
      [a.z, b.z - a.z, s.z - s.d / 2, s.z + s.d / 2],
    ]) {
      if (Math.abs(d) < 1e-9) {
        if (o < lo || o > hi) from = 2
        continue
      }
      from = Math.max(from, Math.min((lo - o) / d, (hi - o) / d))
      to = Math.min(to, Math.max((lo - o) / d, (hi - o) / d))
    }
    if (from <= to && from < free) free = from
  }
  return free
}
