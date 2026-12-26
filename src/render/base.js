// Draws the home bases. The solid boxes come from shared/map.js (BASE_PARTS), so what you see is
// what you hit; everything else is paint and trim. One draw call per base, one for all gun barrels.
import { CylinderGeometry, DoubleSide, DynamicDrawUsage, InstancedMesh, Mesh, MeshBasicMaterial, Object3D } from 'three'
import { PAINTS } from '../config.js'
import { BASE_GUNS, BASE_PADS, BASE_PARK, BASE_PARTS, baseToWorld, GUN_Y } from '../shared/map.js'
import { clamp, pitchOf, wrapAngle, yawOf } from '../shared/math.js'
import { AA, BASE } from '../shared/tuning.js'
import { Builder } from './builder.js'
import { platedMaterial } from './places.js'

const material = platedMaterial()
const WHITE = '#f7f9ff'
const TARMAC = '#5b6780'
const DECK = '#a9b7cc'
const TOP = BASE.deck

function buildBase([main, accent]) {
  const b = new Builder()
  const { deck, hangar, tower } = BASE_PARTS
  const solid = (p, color) => b.box([p.x, p.y, p.z], [p.w, p.h, p.d], color)
  // Flat paint on the deck. Layers sit well apart: they are seen from far away.
  const paint = (x, z, w, d, color, layer = 1) => b.box([x, TOP + layer * 0.12 - 0.3, z], [w, 0.6, d], color)

  solid(deck, DECK)
  b.box([0, TOP - 3, 0], [deck.w + 2, 3, deck.d + 2], main) // band in the owner's colour
  b.box([0, 0.5, 0], [deck.w + 8, 3, deck.d + 8], WHITE) // float
  for (const x of [-46, 46]) for (const z of [-118, -40, 40, 118]) b.pole([x, -8, z], [x, 6, z], 7, 7, WHITE, 8)

  // Runway: centre line, threshold bars and edge lights.
  paint(0, 0, 32, 252, TARMAC)
  for (let z = -100; z <= 70; z += 24) paint(0, z, 1.6, 12, WHITE, 2)
  for (const x of [-11, -6.6, -2.2, 2.2, 6.6, 11]) paint(x, -118, 2, 10, WHITE, 2)
  for (const x of [-15, 15]) paint(x, 0, 0.8, 252, accent, 2)
  for (let z = -120; z <= 120; z += 20) for (const x of [-17.5, 17.5]) b.box([x, TOP + 0.4, z], [0.9, 0.9, 0.9], '#ffe14d')
  paint(BASE_PARK.x, BASE_PARK.z, 23, 25, main, 2)
  paint(BASE_PARK.x, BASE_PARK.z, 20, 22, TARMAC, 3)

  // Pads for the two duplicates.
  for (const p of BASE_PADS) {
    paint(p.x, p.z, 26, 28, main, 1)
    paint(p.x, p.z, 23, 25, TARMAC, 2)
    paint(p.x, p.z, 2, 14, WHITE, 3)
    paint(p.x, p.z, 10, 2, WHITE, 3)
  }

  // Hangar, its door facing the runway.
  solid(hangar, WHITE)
  const side = hangar.x + hangar.w / 2
  b.box([hangar.x, TOP + hangar.h - 0.6, hangar.z], [hangar.w + 1.5, 2, hangar.d + 1.5], main)
  b.box([side, TOP + 6, hangar.z], [0.8, 12, 32], '#363c4e')
  for (let i = 0; i < 4; i++) b.box([side + 0.3, TOP + 2 + i * 3, hangar.z], [0.5, 0.4, 32], '#6c7890')
  b.box([side, TOP + 12.8, hangar.z], [1.2, 1.2, 34], accent)

  // Control tower.
  solid(tower, WHITE)
  const roof = TOP + tower.h
  b.box([tower.x, roof - 5, tower.z], [tower.w + 1, 4.4, tower.d + 1], '#2e4a78')
  b.box([tower.x, roof - 9, tower.z], [tower.w + 0.8, 2, tower.d + 0.8], main)
  b.box([tower.x, roof - 1.6, tower.z], [tower.w + 1.6, 1.8, tower.d + 1.6], main)
  b.pole([tower.x, roof - 1, tower.z], [tower.x, roof + 9, tower.z], 0.35, 0.15, '#9aa5b8', 5)

  // Life on deck: fuel tanks and pipes, crates, a mast with a wind sock, railings, floodlights.
  for (const z of [22, 32]) {
    b.pole([-44, TOP + 3.2, z - 3.6], [-44, TOP + 3.2, z + 3.6], 2.6, 2.6, WHITE, 12)
    b.pole([-44, TOP + 3.2, z - 0.6], [-44, TOP + 3.2, z + 0.6], 2.75, 2.75, accent, 12)
    b.box([-44, TOP + 0.7, z], [4, 1.4, 6], '#6c7890')
  }
  b.pole([-40, TOP + 0.4, 18], [-40, TOP + 0.4, 46], 0.3, 0.3, '#ffb720', 5)
  for (const [x, z, h, c] of [[-46, -62, 1, main], [-46, -55.5, 1, '#9aa5b8'], [-46, -58.8, 2, accent], [-42.5, -58, 1, main], [47, 68, 1, main], [47, 61, 1, accent]]) b.box([x, TOP + h * 3 - 1.5, z], [3.2, 3, 6], c)
  b.pole([46, TOP, -90], [46, TOP + 11, -90], 0.25, 0.18, WHITE, 5)
  b.pole([46, TOP + 10.4, -90], [46, TOP + 9.6, -84.5], 1, 0.5, '#ff8f3a', 7)
  for (let z = -125; z <= 125; z += 10) for (const x of [-54.6, 54.6]) b.pole([x, TOP, z], [x, TOP + 2, z], 0.12, 0.12, WHITE, 4)
  for (const x of [-54.6, 54.6]) b.box([x, TOP + 2, 0], [0.16, 0.16, 250], WHITE)
  for (const [x, z] of [[-50, -100], [50, -40], [-50, 50], [50, 124]]) {
    b.pole([x, TOP, z], [x, TOP + 15, z], 0.35, 0.25, '#9aa5b8', 5)
    b.box([x, TOP + 15, z], [3.4, 1.4, 1], '#fff3c4')
  }

  // Gun turrets; their barrels move, see createBaseGuns.
  BASE_GUNS.forEach((_, i) => {
    const p = BASE_PARTS[`gun${i}`]
    b.box([p.x, p.y - 1.5, p.z], [p.w, p.h - 3, p.d], '#6c7890', { top: 0.8 })
    b.box([p.x, TOP + 1, p.z], [p.w + 1.5, 2, p.d + 1.5], main)
  })
  return b.build()
}

export function buildBases(scene, map) {
  for (const base of map.bases) {
    const mesh = new Mesh(buildBase(PAINTS[base.index]), material)
    mesh.receiveShadow = true
    mesh.position.set(base.x, 0, base.z)
    mesh.rotation.y = base.yaw
    mesh.updateMatrix()
    mesh.matrixAutoUpdate = false
    scene.add(mesh)
  }
}

const BURST = 0.1 // s between two shots of one gun
const TURN = 5 // rad/s

// The barrels: they follow strangers and fire at them. This is only the show; the server deals the
// damage by the same distances (shared/tuning.js AA).
export function createBaseGuns(scene, map, fx, play) {
  const b = new Builder()
  b.box([0, 0, 0.6], [4.6, 3.4, 5], '#4a556c', { top: 0.8 })
  for (const x of [-1.2, 1.2]) {
    b.pole([x, 0.3, -1], [x, 0.3, -9], 0.5, 0.38, '#363c4e', 6)
    b.pole([x, 0.3, -8.2], [x, 0.3, -9.6], 0.7, 0.7, '#ff5a4a', 6)
  }
  const guns = map.bases.flatMap((base) => BASE_GUNS.map((g) => ({ base: base.index, ...baseToWorld(base, g.x, g.z), home: base.yaw, yaw: base.yaw, pitch: 0.35, wait: Math.random() * BURST })))
  const mesh = new InstancedMesh(b.build(), material, guns.length)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.frustumCulled = false
  scene.add(mesh)

  // The edge of the danger zone: a red curtain on the sea, around the nearest foreign base only.
  const curtain = new Mesh(
    new CylinderGeometry(AA.range, AA.range, 70, 72, 1, true).translate(0, 35, 0),
    new MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0, depthWrite: false, side: DoubleSide }),
  )
  curtain.visible = false
  scene.add(curtain)

  const o = new Object3D()
  o.rotation.order = 'YXZ'
  let sound = 0
  return {
    // targets: per base index, the strangers in its range ({ x, y, z, yaw, pitch, speed }).
    update(dt, time, targets) {
      sound -= dt
      guns.forEach((g, i) => {
        const list = targets[g.base]
        const t = list.length ? list[i % list.length] : null
        let yaw = g.home + Math.sin(time * 0.4 + i) * 0.9
        let pitch = 0.35
        let dist = 0
        if (t) {
          // Lead the target by the tracers' flight time.
          dist = Math.hypot(t.x - g.x, t.y - GUN_Y, t.z - g.z)
          const lead = (dist / 980) * t.speed
          const x = t.x - Math.sin(t.yaw) * Math.cos(t.pitch) * lead - g.x
          const y = t.y + Math.sin(t.pitch) * lead - GUN_Y
          const z = t.z - Math.cos(t.yaw) * Math.cos(t.pitch) * lead - g.z
          yaw = yawOf(x, z)
          pitch = clamp(pitchOf(x, y, z), -0.1, 1.5)
        }
        const off = wrapAngle(yaw - g.yaw)
        g.yaw = wrapAngle(g.yaw + clamp(off, -TURN * dt, TURN * dt))
        g.pitch += clamp(pitch - g.pitch, -TURN * dt, TURN * dt)
        g.wait -= dt
        if (t && g.wait <= 0 && Math.abs(off) < 0.25) {
          g.wait = BURST
          const a = g.yaw + (Math.random() - 0.5) * 0.03
          const e = g.pitch + (Math.random() - 0.5) * 0.03
          const dx = -Math.sin(a) * Math.cos(e)
          const dy = Math.sin(e)
          const dz = -Math.cos(a) * Math.cos(e)
          fx.shoot(g.x + dx * 10, GUN_Y + dy * 10, g.z + dz * 10, dx, dy, dz)
          if (sound <= 0) {
            sound = 0.07
            play.flak(g.x, GUN_Y, g.z)
          }
        }
        o.position.set(g.x, GUN_Y, g.z)
        o.rotation.set(g.pitch, g.yaw, 0)
        o.updateMatrix()
        mesh.setMatrixAt(i, o.matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
    },
    // base: the nearest foreign base, dist: m from its middle.
    danger(base, dist) {
      const near = clamp((AA.warn + 500 - dist) / 500, 0, 1)
      curtain.visible = near > 0
      if (!curtain.visible) return
      curtain.position.set(base.x, 0, base.z)
      curtain.material.opacity = near * 0.32
    },
  }
}
