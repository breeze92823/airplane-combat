// The show around everything that can be destroyed (shared/breakables.js): what breaking looks and
// sounds like, fires, smoke, where bullets land. The server says what breaks and when it is whole again;
// places.js and map.js draw the things themselves and read map.gone and map.since.
import { BREAKS, BROKEN, fallAngle, FALL_TIME } from '../shared/breakables.js'
import { floorAt } from './debris.js'
import { shipAt } from '../shared/ships.js'

const PALETTE = {
  house: ['#fff4dc', '#ff6f61', '#e8894a', '#a97b50', '#4f8fd9'], chapel: ['#f7f9ff', '#dfe6f0', '#4f8fd9'], column: ['#d9cdb4', '#e6dcc6'],
  sail: ['#f7f9ff', '#a97b50', '#ff8f5a'], containers: ['#ff5a4a', '#4f8fd9', '#ffb720', '#58b08a'], turbine: ['#f7f9ff', '#dfe6f0'],
  radar: ['#dfe6f0', '#4f8fd9', '#8e9bb0'], patrol: ['#5d6b84', '#c9d3e2'], crane: ['#ff5a4a', '#ffb720', '#8e9bb0'], warehouse: ['#e8edf5', '#4f8fd9', '#d95f76', '#8e9bb0'],
  tower: ['#39406e', '#8fe9ff', '#ff3fb4'], lighthouse: ['#ff5a4a', '#f7f9ff', '#b9a58c'], arch: ['#ff8a70', '#e07a5a', '#ffb08a'], cargo: ['#c8483d', '#4f8fd9', '#ffb720', '#58b08a'], carrier: ['#7c89a0', '#5b6780', '#8e9bb0'],
}
// How long it burns where something was, s.
const SMOULDER = { house: 14, sail: 3, containers: 26, turbine: 16, radar: 24, patrol: 9, crane: 30, warehouse: 45, lighthouse: 24, cargo: 11, carrier: 13, tower: 30 }
const SINK = { patrol: 1, cargo: 1, carrier: 1 }
const rnd = (k) => (Math.random() - 0.5) * 2 * k
const pick = (list) => list[(Math.random() * list.length) | 0]
const SHOTS = 90
const SPEED = 980 // m/s, like the tracers in fx.js

// rich: stronger devices. shake(x, y, z, k): something heavy came down there.
export function createSmash(map, view, fx, play, debris, rich, shake) {
  const n = map.breakables.length
  const parts = map.breakables.map(() => ({ stage: 0, yaw: 0, landed: true, fire: 0, wait: 0, seen: -9, grown: 1 }))
  const busy = new Set() // items with something going on
  const shots = Array.from({ length: SHOTS }, () => ({ left: -1, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, what: '', item: -1 }))
  let nextShot = 0
  let now = 0, clock = 0
  let settled = false // the first state is not news
  const sea = { x: 0, z: 0, yaw: 0 }
  const spot = { x: 0, y: 0, z: 0, yaw: 0 }
  const hit = { t: 0, item: -1, what: '' }

  function place(i) {
    const it = map.breakables[i]
    const at = it.ship >= 0 ? shipAt(map.ships[it.ship], clock, sea) : it
    spot.x = at.x
    spot.y = it.y + it.mid
    spot.z = at.z
    spot.yaw = at.yaw
    return spot
  }
  // Chunks out of all its boxes. push: m/s in the direction yaw.
  function shatter(i, count, push, size) {
    const it = map.breakables[i], at = place(i), c = Math.cos(at.yaw), s = Math.sin(at.yaw), colors = PALETTE[it.kind], yaw = parts[i].yaw
    const x0 = at.x, z0 = at.z
    for (let k = Math.max(3, Math.round(count * (rich ? 1 : 0.4) * (0.4 + fx.density * 0.6))); k > 0; k--) {
      let x, y, z
      if (it.boxes) {
        const b = it.boxes[k % it.boxes.length], lx = b.x + rnd(b.w / 2), lz = b.z + rnd(b.d / 2)
        x = x0 + lx * c + lz * s
        z = z0 + lz * c - lx * s
        y = it.y + b.y + rnd(b.h / 2)
      } else {
        const cap = pick(map.capsules.filter((o) => o.item === i)), t = Math.random()
        x = cap.ax + (cap.bx - cap.ax) * t + rnd(cap.r)
        y = cap.ay + (cap.by - cap.ay) * t + rnd(cap.r)
        z = cap.az + (cap.bz - cap.az) * t + rnd(cap.r)
      }
      debris.add(x, Math.max(1, y), z, (x - x0) * 0.9 + rnd(12) - Math.sin(yaw) * push, 6 + Math.random() * 18, (z - z0) * 0.9 + rnd(12) - Math.cos(yaw) * push, size, pick(colors), it.ship >= 0 ? 3 : 7)
    }
  }
  const boom = (x, y, z, size) => {
    const land = floorAt(map, x, z)
    fx.explosion(x, y, z, size, Math.max(0, land), land < 0)
    play.explosion(x, y, z, size)
    if (land > 0) view.fell?.(x, z, 7 + size * 7, fx)
  }

  // The moment something breaks.
  function start(i) {
    const it = map.breakables[i], o = parts[i], kind = it.kind, { mat, blast, big } = BREAKS[kind], at = { ...place(i) }
    map.since[i] = 0
    o.landed = false
    o.fire = (SMOULDER[kind] ?? 0) * (rich ? 1 : 0.6)
    o.wait = 0
    busy.add(i)
    if (document.hidden) return
    if (mat === 'wood') play.crack(at.x, at.y, at.z)
    else if (mat === 'glass') play.shatter(at.x, at.y, at.z)
    else if (mat === 'stone') play.crumble(at.x, at.y, at.z)
    else play.crunch(at.x, at.y, at.z)
    if (kind === 'house') {
      boom(at.x, at.y, at.z, 0.5)
      shatter(i, 14, 10, 2.1)
      fx.planks(at.x, at.y, at.z, 16)
      fx.collapse(at.x, it.y, at.z, 6)
    } else if (kind === 'sail') {
      shatter(i, 9, 8, 1.3)
      fx.planks(at.x, 3, at.z, 20)
      fx.splash(at.x, at.z, 0.7)
    } else if (kind === 'column') {
      shatter(i, 7, 9, 1.9)
      fx.collapse(at.x, it.y, at.z, 4)
    } else if (kind === 'containers') {
      boom(at.x, at.y, at.z, 1.1)
      shatter(i, 14, 6, 3)
    } else if (kind === 'chapel') {
      shatter(i, 20, 6, 2.4)
      fx.collapse(at.x, it.y, at.z, 11)
    } else if (kind === 'warehouse' || kind === 'radar') {
      boom(at.x, at.y, at.z, 1.7)
      shatter(i, 26, 5, 3.4)
      fx.collapse(at.x, it.y, at.z, 15)
      shake(at.x, at.y, at.z, 0.6)
    } else if (kind === 'tower') {
      const b = it.boxes[0]
      for (let k = 0; k < 5; k++) fx.glass(it.x + rnd(b.w / 2), it.y + b.h * (0.35 + Math.random() * 0.6), it.z + rnd(b.d / 2), 26)
      fx.explosion(it.x, it.y + b.h * 0.8, it.z, 2)
      play.explosion(it.x, it.y + b.h * 0.8, it.z, 2)
      shake(at.x, at.y, at.z, 0.5)
    } else if (kind === 'arch') {
      play.groan(at.x, at.y, at.z)
      shake(at.x, at.y, at.z, 1)
    } else if (SINK[kind]) {
      boom(at.x, at.y, at.z, big ? 2.6 : 1.3)
      shatter(i, big ? 26 : 10, 4, big ? 3.6 : 1.8)
      if (big) {
        play.groan(at.x, at.y, at.z)
        shake(at.x, at.y, at.z, 1)
      }
    } else {
      // Falls over: a jolt at its foot first.
      fx.collapse(it.x, it.y + 1, it.z, 5)
      play.groan(at.x, at.y, at.z)
      if (blast) fx.explosion(it.x, it.y + 5, it.z, 0.6)
      // The blades fly off.
      if (kind === 'turbine') for (let k = 0; k < 9; k++) debris.add(it.x + rnd(9), it.y + 48 + rnd(9), it.z + rnd(9), rnd(34), 4 + Math.random() * 16, rnd(34), 4.2, k % 3 ? '#f7f9ff' : '#ff5a4a', 8)
    }
    if (big && o.by) fx.celebrate(o.by, at.x, at.y + 12, at.z)
  }

  // Later moments, once each.
  function follow(i, before, t) {
    const it = map.breakables[i], o = parts[i], kind = it.kind
    const at = (s) => before < s && t >= s
    if (BREAKS[kind].fall) {
      if (!at(FALL_TIME)) return
      // It lies: a line of dust, chunks and noise as long as it was tall.
      const dx = -Math.sin(o.yaw), dz = -Math.cos(o.yaw), long = it.top
      for (let k = 0; k < 4; k++) {
        const s = (k + 0.7) / 4, x = it.x + dx * long * s, z = it.z + dz * long * s, y = floorAt(map, x, z)
        if (y < 0) fx.splash(x, z, 1.3)
        else fx.collapse(x, y, z, 7)
        for (let c = rich ? 7 : 3; c > 0; c--) debris.add(x + rnd(4), Math.max(1, y) + 2, z + rnd(4), rnd(14), 8 + Math.random() * 15, rnd(14), kind === 'lighthouse' ? 3 : 2.1, pick(PALETTE[kind]), 8)
      }
      const x = it.x + dx * long * 0.6, z = it.z + dz * long * 0.6, y = Math.max(1, floorAt(map, x, z))
      if (BREAKS[kind].blast) boom(x, y + 3, z, 1.5)
      else play.crunch(x, y, z)
      play.explosion(x, y, z, 1.2)
      shake(x, y, z, 0.9)
    } else if (kind === 'arch') {
      if (at(0.35)) {
        shatter(i, 60, 0, 7)
        const caps = map.capsules.filter((c) => c.item === i)
        caps.forEach((c, k) => { if (k % (rich ? 1 : 2) === 0) fx.collapse(c.ax, Math.max(2, c.ay - 6), c.az, 13) })
        play.crumble(it.x, 30, it.z)
      }
      if (at(1.7)) {
        for (const s of [-1, 0, 1]) fx.splash(it.x + Math.cos(it.yaw) * s * 50, it.z - Math.sin(it.yaw) * s * 50, 2.2)
        play.splash(it.x, 0, it.z, 1)
        play.explosion(it.x, 5, it.z, 2)
        shake(it.x, 10, it.z, 1.2)
      }
    } else if (kind === 'tower') {
      for (const s of [0.5, 1, 1.6, 2.3]) if (at(s)) {
        const b = it.boxes[0], y = it.y + b.h * (0.95 - s * 0.2), a = Math.random() * 6.3
        for (let c = rich ? 9 : 4; c > 0; c--) debris.add(it.x + Math.cos(a) * b.w * 0.55, y + rnd(5), it.z + Math.sin(a) * b.d * 0.55, Math.cos(a) * 16 + rnd(6), 4 + Math.random() * 6, Math.sin(a) * 16 + rnd(6), 3, pick(PALETTE.tower), 9)
        fx.glass(it.x + Math.cos(a) * b.w * 0.55, y, it.z + Math.sin(a) * b.d * 0.55, 18)
        play.shatter(it.x, y, it.z)
      }
    } else if (kind === 'cargo' || kind === 'carrier') {
      for (const s of [1.4, 3, 4.8]) if (at(s)) {
        const p = place(i), k = rnd(it.r * 0.6)
        boom(p.x - Math.sin(p.yaw) * k, 8, p.z - Math.cos(p.yaw) * k, 1.3 + Math.random())
      }
      if (at(8)) {
        const p = place(i)
        fx.splash(p.x, p.z, 2.4)
        play.splash(p.x, 0, p.z, 1)
      }
    }
  }

  function burn(i, dt) {
    const it = map.breakables[i], o = parts[i], t = map.since[i]
    o.wait -= dt
    if (o.wait > 0) return
    const p = place(i), wide = Math.min(it.r * 0.3, 16)
    if (o.stage < BROKEN) {
      if (o.stage === 0) return
      o.wait = o.stage === 2 ? 0.13 : 0.3
      fx.burn(p.x + rnd(wide), p.y + it.r * 0.15, p.z + rnd(wide), 0, 0, 0, o.stage === 2 ? 1.1 : 0.4, true)
      return
    }
    if (o.fire <= 0 || t < (BREAKS[it.kind].fall ? FALL_TIME : 0.3)) return
    o.wait = rich ? 0.2 : 0.36
    const big = Math.min(1, o.fire / 5)
    const y = it.ship >= 0 ? 4 : it.kind === 'tower' ? it.y + it.top * 0.7 : it.y + 2
    fx.burn(p.x + rnd(wide), y, p.z + rnd(wide), 0, 0, 0, (it.r > 14 ? 1.5 : 0.8) * big, true)
    if (it.r > 14 && Math.random() < 0.55) fx.plume(p.x + rnd(wide * 0.5), y + 5, p.z + rnd(wide * 0.5), big)
  }

  return {
    // What the server says is not whole: a map from number (as text) to stage.
    set(broken) {
      for (let i = 0; i < n; i++) {
        const stage = broken?.get?.(String(i)) ?? 0, o = parts[i]
        if (stage === o.stage) continue
        const was = o.stage
        o.stage = map.gone[i] = stage
        busy.add(i)
        if (stage === BROKEN && now - o.seen > 1.5) {
          // Broken before we were here, or the news of it was lost.
          map.since[i] = 99
          o.fire = 0
          o.landed = true
        } else if (was === BROKEN) {
          map.since[i] = -1
          o.grown = settled ? 0 : 1
        }
        view.dress?.(i, stage, o.grown)
      }
      settled = true
    },
    // The server's `break`. style: the explosion style of whoever did it.
    smash(d, style) {
      const o = parts[d.i]
      if (!o) return
      o.yaw = d.yaw
      o.by = style
      o.seen = now
      o.stage = map.gone[d.i] = BROKEN
      map.turned[d.i] = d.yaw
      start(d.i)
      view.dress?.(d.i, BROKEN, 1)
    },
    // A bullet leaves (x, y, z) along the unit vector d: shows where it lands. Returns how far it gets.
    shoot(x, y, z, dx, dy, dz) {
      const o = shots[nextShot]
      o.x = x
      o.y = y
      o.z = z
      o.dx = dx
      o.dy = dy
      o.dz = dz
      map.ray(o, { x: dx, y: dy, z: dz }, 700, clock, map.gone, hit)
      if (!hit.what) return 700
      nextShot = (nextShot + 1) % SHOTS
      Object.assign(o, { left: hit.t / SPEED, what: hit.what, item: hit.item, x: x + dx * hit.t, y: y + dy * hit.t, z: z + dz * hit.t })
      return hit.t
    },
    // Something else goes off here: plants around it go, too.
    scorch: (x, z, r) => view.fell?.(x, z, r, fx),
    parts,
    get busy() { return busy.size },
    // serverTime: for the ships.
    update(dt, serverTime, camera) {
      now += dt
      clock = serverTime
      for (const o of shots) {
        if (o.left < 0) continue
        o.left -= dt
        if (o.left >= 0) continue
        const far = Math.hypot(o.x - camera.position.x, o.y - camera.position.y, o.z - camera.position.z)
        if (far > 1100) continue
        if (o.what === 'sea') fx.plip(o.x, o.z)
        else if (o.what === 'land') {
          fx.dirt(o.x, o.y, o.z, 0, 0, 0.1)
          if (far < 500) view.fell?.(o.x, o.z, 2.6, fx)
        } else {
          const mat = o.item >= 0 ? BREAKS[map.breakables[o.item].kind].mat : 'metal'
          if (mat === 'metal') fx.spark(o.x, o.y, o.z)
          else if (mat === 'glass') fx.glass(o.x, o.y, o.z, 5)
          else if (mat === 'wood') fx.planks(o.x, o.y, o.z, 4)
          else fx.dirt(o.x, o.y, o.z, -o.dx * 10, -o.dz * 10, 0.12)
          if (far < 420) play.impact(mat, o.x, o.y, o.z)
        }
      }
      for (const i of busy) {
        const o = parts[i], t = map.since[i]
        if (t >= 0) {
          map.since[i] = t + dt
          if (t < 90) follow(i, t, t + dt)
          o.fire -= dt
        } else if (o.grown < 1) {
          o.grown = Math.min(1, o.grown + dt * 1.2)
          view.dress?.(i, 0, o.grown)
        }
        const p = place(i)
        const far = Math.hypot(p.x - camera.position.x, p.z - camera.position.z)
        if (far < 2300 && !document.hidden) burn(i, dt * (far > 1000 ? 0.5 : 1))
        if (t >= 0 && t < 2.5) view.dress?.(i, BROKEN, 1)
        else if (o.stage === 0 && o.grown >= 1) busy.delete(i)
      }
    },
  }
}
export { fallAngle }
