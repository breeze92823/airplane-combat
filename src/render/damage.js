// How a hurt jet looks: turns the health and wounds the server sends (shared/damage.js) into holes,
// soot and missing parts for jetMaterial.js, and says what just came off or was repaired.
//   a zone scratched (1): holes; badly hit (2): soot, a control surface gone; broken (3): the end gone
import { MeshStandardMaterial, DataTexture, LinearFilter, RepeatWrapping, RGBAFormat } from 'three'
import { woundIn, ZONE } from '../shared/damage.js'
import { mulberry32 } from '../shared/math.js'
import { PART } from './jetModel.js'
import { shapeOf } from './jetShapes.js'

const TIP = 0.74 // of the span, where a broken wing ends
const { RIGHT, LEFT, TAIL, NOSE } = ZONE
// Everything that can be missing: which zone, from which wound, and what the material has to hide.
// side: the tail loses one side only, the one its jet was hit on more.
const PIECES = [
  { kind: 'aileronR', zone: RIGHT, from: 2, part: PART.AILERON_R }, { kind: 'aileronL', zone: LEFT, from: 2, part: PART.AILERON_L },
  { kind: 'flapR', zone: RIGHT, from: 3, part: PART.FLAP_R }, { kind: 'flapL', zone: LEFT, from: 3, part: PART.FLAP_L },
  { kind: 'tipR', zone: RIGHT, from: 3, gone: 0 }, { kind: 'tipL', zone: LEFT, from: 3, gone: 1 },
  { kind: 'rudderR', zone: TAIL, from: 2, side: 1, part: PART.RUDDER_R }, { kind: 'rudderL', zone: TAIL, from: 2, side: -1, part: PART.RUDDER_L },
  { kind: 'finR', zone: TAIL, from: 3, side: 1, gone: 2 }, { kind: 'finL', zone: TAIL, from: 3, side: -1, gone: 3 },
  { kind: 'stabR', zone: TAIL, from: 3, side: 1, part: PART.STAB_R }, { kind: 'stabL', zone: TAIL, from: 3, side: -1, part: PART.STAB_L },
]
export const KINDS = PIECES.map((p) => p.kind)
// Is the point (x, y, z) on a jet in what `kind` takes away? part: the moving part it belongs to.
export function inPiece(kind, id, x, y, z, part) {
  const o = PIECES.find((p) => p.kind === kind)
  if (o.part) return part === o.part
  const S = shapeOf(id), side = o.gone % 2 ? -1 : 1
  if (o.gone < 2) return x * side > S.span * TIP && z < 6.8 + Math.max(0, S.sweep)
  return x * side > 1 && y > finAt(S) && z > 3 + (4 * (y - 0.8)) / (3.7 * S.fin)
}
const finAt = (S) => 0.8 + 3.7 * S.fin * 0.4
// For the shader: where a wing ends, where a fin ends, how high the fins are.
export const cutsOf = (id) => { const S = shapeOf(id); return [S.span * TIP, finAt(S), 3.7 * S.fin] }

// Where the middle of a zone is, in the jet's own axes.
export function spotOf(zone, id, out, spread = 0) {
  const r = () => (Math.random() - 0.5) * 2 * spread
  const span = shapeOf(id).span
  if (zone === RIGHT || zone === LEFT) out.set((zone === RIGHT ? 1 : -1) * (span * 0.55 + r() * 1.6), r() * 0.2, 2.6 + r() * 1.4)
  else if (zone === TAIL) out.set(r() * 1.4, 0.5 + r() * 0.5, 6.6 + r())
  else out.set(r() * 0.8, 0.5 + r() * 0.5, -5.4 + r() * 1.8)
  return out
}

export class JetDamage {
  constructor(id, material) {
    this.id = id
    this.u = material.userData.damage
    this.want = [0, 0, 0, 0]
    this.harm = 0 // share of the health that is missing
    this.side = 0 // of the tail
    this.missing = new Set()
    this.off = [] // kinds that just came off, for the game to throw around; emptied by it
    this.on = [] // and those that are back
    this.worst = TAIL // where fire and smoke come from
  }
  // health: 0..1. code: PilotState.wounds. quiet: a new life or a new view, nothing flies off.
  set(health, code, quiet) {
    this.harm = 1 - health
    let most = 0
    for (let z = 0; z < 4; z++) {
      const w = woundIn(code, z)
      this.want[z] = w / 3
      if (w > most) {
        most = w
        this.worst = z
      }
    }
    const tail = woundIn(code, TAIL)
    if (tail < 2) this.side = 0
    else this.side ||= woundIn(code, LEFT) > woundIn(code, RIGHT) ? -1 : 1
    for (const p of PIECES) {
      const gone = woundIn(code, p.zone) >= p.from && (!p.side || p.side === this.side)
      if (gone === this.missing.has(p.kind)) continue
      if (gone) this.missing.add(p.kind)
      else this.missing.delete(p.kind)
      if (p.part) this.u.lost.value[p.part] = gone ? 1 : 0
      else this.u.gone.value.setComponent(p.gone, gone ? 1 : 0)
      if (!quiet) (gone ? this.off : this.on).push(p.kind)
    }
    if (quiet) {
      this.off.length = this.on.length = 0
      this.ease(1e3)
    }
  }
  // Marks appear at once and fade slowly.
  ease(dt) {
    const w = this.u.wounds.value
    for (let z = 0; z < 4; z++) {
      const now = w.getComponent(z), to = this.want[z]
      w.setComponent(z, now + (to - now) * (1 - Math.exp(-dt * (to > now ? 14 : 1.1))))
    }
    const h = this.u.harm
    h.value += (this.harm - h.value) * (1 - Math.exp(-dt * (this.harm > h.value ? 14 : 1.6)))
    if (h.value < 0.002 && this.harm === 0) h.value = 0
  }
}

// The canopy after a bad hit: a web of cracks, one material for all jets.
let crazed = null
export function crazedGlass() {
  if (crazed) return crazed
  const n = 128, rand = mulberry32(12), data = new Uint8Array(n * n * 4)
  const at = Array.from({ length: 26 }, () => [rand() * n, rand() * n])
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let a = 1e9, b = 1e9
    for (const [x, y] of at) {
      const dx = Math.min(Math.abs(i - x), n - Math.abs(i - x)), dy = Math.min(Math.abs(j - y), n - Math.abs(j - y)), d = Math.hypot(dx, dy)
      if (d < a) [a, b] = [d, a]
      else if (d < b) b = d
    }
    const crack = b - a < 1.3, k = (j * n + i) * 4
    data.set(crack ? [255, 255, 255, 235] : [143, 216, 245, 70], k)
  }
  const map = new DataTexture(data, n, n, RGBAFormat)
  map.wrapS = map.wrapT = RepeatWrapping
  map.magFilter = map.minFilter = LinearFilter
  map.repeat.set(2, 1)
  map.needsUpdate = true
  return (crazed = new MeshStandardMaterial({ map, transparent: true, roughness: 0.3, metalness: 0.1, depthWrite: false }))
}
