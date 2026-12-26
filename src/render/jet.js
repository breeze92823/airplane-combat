// The jet: chunky, two levels of detail, one draw call per body. The nose points to -Z.
import {
  AdditiveBlending, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, SphereGeometry,
} from 'three'
import { PAINTS } from '../config.js'
import { Builder } from './builder.js'

const DARK = '#363c4e'
const METAL = '#9aa5b8'
const WHITE = '#f7f9ff'

// Fuselage sections, nose to tail: z, half width, half height, centre height.
const HULL = [
  [-10.4, 0.18, 0.16, -0.1],
  [-8.6, 0.72, 0.6, -0.05],
  [-6.2, 1.25, 1.05, 0],
  [-3, 1.62, 1.35, 0.1],
  [1.5, 1.85, 1.42, 0.15],
  [5.2, 1.8, 1.25, 0.15],
  [7.6, 1.5, 1.0, 0.1],
]
const OCT = [[1, 0.42], [0.55, 1], [-0.55, 1], [-1, 0.42], [-1, -0.42], [-0.6, -1], [0.6, -1], [1, -0.42]]
const HEX = [[1, 0], [0.55, 1], [-0.55, 1], [-1, 0], [-0.55, -1], [0.55, -1]]

function buildBody(main, accent, simple) {
  const b = new Builder()
  const outline = simple ? HEX : OCT
  const hull = (simple ? [0, 2, 4, 6].map((i) => HULL[i]) : HULL).map(([z, w, h, y]) => ({ at: [0, y, z], points: outline.map(([x, v]) => [x * w, y + v * h, z]) }))
  const belly = new Color(main).lerp(new Color(WHITE), 0.75).getStyle()
  const under = simple ? [4, 5] : [4, 5, 6]
  b.tube(hull, (i, k) => (i <= (simple ? 1 : 2) && i < 2 ? accent : under.includes(k) ? belly : main))

  for (const s of [-1, 1]) {
    // Swept main wing with an accent stripe and a missile rail on the tip.
    b.plate([[s * 1.3, 0, -2.8], [s * 8.2, -0.25, 3], [s * 8.2, -0.25, 5.2], [s * 1.3, 0, 5.6]], [0, 0.42, 0], main)
    b.plate([[s * 5.6, -0.2, 0.85], [s * 6.9, -0.25, 1.95], [s * 6.9, -0.25, 5.35], [s * 5.6, -0.2, 5.45]], [0, 0.56, 0], accent)
    // Twin tail fins, leaning out.
    b.plate([[s * 1.25, 1, 3.4], [s * 2.5, 4.4, 7.1], [s * 2.5, 4.4, 8.7], [s * 1.25, 1, 7.6]], [s * 0.36, 0, 0], main)
    // Tailplanes and nozzles.
    b.plate([[s * 1.2, -0.1, 5.4], [s * 4.7, -0.3, 8.2], [s * 4.7, -0.3, 9.6], [s * 1.2, -0.1, 8.6]], [0, 0.32, 0], accent)
    b.pole([s * 0.82, 0.1, 7.2], [s * 0.82, 0.1, 9], 0.86, 0.68, DARK, simple ? 5 : 8)
    if (simple) continue
    b.plate([[s * 2.12, 3.45, 6.05], [s * 2.5, 4.4, 7.1], [s * 2.5, 4.4, 8.75], [s * 2.12, 3.45, 8.4]], [s * 0.42, 0, 0], accent)
    b.box([s * 1.95, -0.25, -0.6], [1.15, 1.5, 4.6], main) // intakes
    b.box([s * 1.95, -0.25, -2.95], [0.9, 1.2, 0.3], DARK)
    b.box([s * 8.25, -0.05, 3.9], [0.36, 0.36, 3.6], METAL) // wingtip rails
    b.box([s * 4.2, -0.75, 2.2], [0.42, 0.42, 3.6], WHITE) // missiles under the wings
    b.pole([s * 4.2, -0.75, 0.45], [s * 4.2, -0.75, -0.4], 0.28, 0.04, '#ff5a4a', 6)
    b.box([s * 4.2, -0.42, 2.2], [0.16, 0.5, 1.4], METAL)
  }
  if (!simple) {
    b.box([0, 1.32, -3.4], [2.1, 0.5, 3.7], DARK, { top: 0.92 }) // cockpit rim
    b.box([0, 1.75, -1.8], [1.5, 1.1, 0.4], DARK, { rot: [-0.15, 0, 0], top: 0.75 }) // seat back
    b.box([0, 1.75, 0.9], [1.5, 1, 4.6], main, { top: 0.55 }) // spine
    b.box([0, -1.35, -1.8], [0.5, 0.35, 2.6], DARK) // gun
  }
  return b
}

// The stand-in pilot of every jet but your own: a blocky Bloxity head and shoulders.
function addPilot(b, main) {
  b.box([0, 2.05, -3.1], [1.35, 1.15, 0.7], main)
  b.box([0, 3.05, -3.1], [0.95, 0.95, 0.95], '#f2c79a')
  b.box([0, 3.32, -3.05], [1.12, 0.75, 1.12], WHITE)
  b.box([0, 3.2, -3.62], [0.95, 0.34, 0.12], DARK)
}

const cache = new Map()
function geometry(paint, kind) {
  const key = `${paint}/${kind}`
  let g = cache.get(key)
  if (!g) {
    const [main, accent] = PAINTS[paint % PAINTS.length]
    const b = buildBody(main, accent, kind === 'far')
    if (kind === 'near') addPilot(b, main)
    g = b.build()
    cache.set(key, g)
  }
  return g
}

const bodyMaterial = new MeshLambertMaterial({ vertexColors: true })
const canopyGeometry = new SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2)
canopyGeometry.scale(1.62, 3, 2.9)
const canopyMaterial = new MeshStandardMaterial({ color: '#9fe4ff', transparent: true, opacity: 0.26, roughness: 0.05, metalness: 0.2, depthWrite: false })
const flameGeometry = (() => {
  const b = new Builder()
  for (const s of [-1, 1]) {
    b.pole([s * 0.82, 0, 0], [s * 0.82, 0, 1], 0.6, 0.03, '#ff8a2a', 6)
    b.pole([s * 0.82, 0, 0], [s * 0.82, 0, 0.6], 0.36, 0.03, '#fff2b0', 6)
  }
  return b.build()
})()
// Wheels, shown on the runway only.
const gearGeometry = (() => {
  const b = new Builder()
  for (const [x, z] of [[0, -5.6], [-2.4, 3.4], [2.4, 3.4]]) {
    b.pole([x, -0.3, z], [x, -2.1, z], 0.2, 0.2, METAL, 5)
    b.pole([x - 0.32, -2.1, z], [x + 0.32, -2.1, z], 0.72, 0.72, DARK, 9)
  }
  return b.build()
})()
const flameMaterial = new MeshBasicMaterial({ vertexColors: true, color: new Color(2.4, 2.4, 2.4), transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false })
const shieldGeometry = new SphereGeometry(11, 14, 10)
const shieldMaterial = new MeshBasicMaterial({ color: '#8fe9ff', transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide })

export class JetView {
  // own: this is the player's jet; its real avatar sits in the cockpit (addAvatar).
  constructor(paint, own) {
    this.root = new Group()
    this.root.rotation.order = 'YXZ'
    this.near = new Mesh(geometry(paint, own ? 'own' : 'near'), bodyMaterial)
    this.far = new Mesh(geometry(paint, 'far'), bodyMaterial)
    this.canopy = new Mesh(canopyGeometry, canopyMaterial)
    this.canopy.position.set(0, 1.45, -3.1)
    this.canopy.renderOrder = 2
    this.flame = new Mesh(flameGeometry, flameMaterial)
    this.flame.position.set(0, 0.1, 8.9)
    this.shield = new Mesh(shieldGeometry, shieldMaterial)
    this.shield.visible = false
    this.gear = new Mesh(gearGeometry, bodyMaterial)
    this.gear.visible = false
    this.root.add(this.near, this.far, this.canopy, this.flame, this.shield, this.gear)
    this.power = 0.5
    this.avatar = null
  }

  setAvatar(group) {
    if (this.avatar) this.root.remove(this.avatar)
    this.avatar = group
    if (group) this.root.add(group)
  }

  // pose: { x, y, z, yaw, pitch, roll, speed }
  update(pose, dt, time, { boosting, braking, protect, ground, distance, lod }) {
    const r = this.root
    r.position.set(pose.x, pose.y, pose.z)
    r.rotation.set(pose.pitch, pose.yaw, pose.roll)
    const near = distance < lod
    this.near.visible = near
    this.canopy.visible = near
    this.far.visible = !near
    if (this.avatar) this.avatar.visible = near
    const want = boosting ? 1 : braking ? 0.15 : 0.45
    this.power += (want - this.power) * Math.min(1, dt * 8)
    const flicker = 1 + Math.sin(time * 61 + pose.x) * 0.08 + Math.sin(time * 97) * 0.06
    const wide = 0.75 + this.power * 0.5
    this.flame.scale.set(1, wide, (1 + this.power * 6.5) * flicker)
    this.gear.visible = ground && near
    this.shield.visible = protect
    if (protect) this.shield.scale.setScalar(1 + Math.sin(time * 7) * 0.03)
  }
}

export const missileGeometry = (() => {
  const b = new Builder()
  b.pole([0, 0, 1.8], [0, 0, -1.2], 0.34, 0.34, WHITE, 7)
  b.pole([0, 0, -1.2], [0, 0, -2.3], 0.34, 0.03, '#ff5a4a', 7)
  b.box([0, 0, 1.4], [1.9, 0.1, 0.8], '#ff5a4a')
  b.box([0, 0, 1.4], [0.1, 1.9, 0.8], '#ff5a4a')
  return b.build().scale(1.5, 1.5, 1.5)
})()
export const missileMaterial = bodyMaterial
