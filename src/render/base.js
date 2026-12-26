// Draws the home bases. The solid boxes come from shared/map.js (BASE_PARTS), so what you see is
// what you hit; everything else is paint and trim. One draw call per base.
import { Mesh, MeshLambertMaterial } from 'three'
import { PAINTS } from '../config.js'
import { BASE_PADS, BASE_PARK, BASE_PARTS } from '../shared/map.js'
import { BASE } from '../shared/tuning.js'
import { Builder } from './builder.js'

const material = new MeshLambertMaterial({ vertexColors: true })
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
  return b.build()
}

export function buildBases(scene, map) {
  for (const base of map.bases) {
    const mesh = new Mesh(buildBase(PAINTS[base.index]), material)
    mesh.position.set(base.x, 0, base.z)
    mesh.rotation.y = base.yaw
    mesh.updateMatrix()
    mesh.matrixAutoUpdate = false
    scene.add(mesh)
  }
}
