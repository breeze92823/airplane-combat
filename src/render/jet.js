// A jet on screen: body in three levels of detail (jetModel.js), one draw call each, with control
// surfaces, nozzles and landing gear that move with the flight. The nose points to -Z.
import {
  AdditiveBlending, DoubleSide, Group, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, ShaderMaterial, SphereGeometry, Vector3,
} from 'three'
import { PAINTS } from '../config.js'
import { ZONE } from '../shared/damage.js'
import { clamp, wrapAngle } from '../shared/math.js'
import { Builder } from './builder.js'
import { createJetMaterial } from './jetMaterial.js'
import { crazedGlass, JetDamage, spotOf } from './damage.js'
import { createVapor } from './vapor.js'
import { shapeOf } from './jetShapes.js'
import { buildGear, buildJet, CANOPY, paintColors, painted, PART } from './jetModel.js'

const WHITE = '#f7f9ff'

const calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }

// Built once per level of detail; the paints share all buffers but the colours.
const shapes = []
const shape = (level, id) => ((shapes[level] ||= {})[id] ||= buildJet(level, id))
const cache = new Map()
function geometry(paint, level, id, withPilot = true) {
  const key = `${paint % PAINTS.length}/${level}/${id}/${withPilot}`
  let g = cache.get(key)
  if (!g) cache.set(key, (g = painted(shape(level, id), paintColors(PAINTS[paint % PAINTS.length]), withPilot)))
  return g
}
// The middle level without its stand-in pilot, for wrecks.
export const bodyOf = (paint, id) => geometry(paint, 1, id, false)
const gearShape = buildGear()

const bodyMaterial = new MeshLambertMaterial({ vertexColors: true }) // far jets and missiles
const canopyGeometry = new SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)
canopyGeometry.scale(...CANOPY.size)
const canopyMaterial = new MeshStandardMaterial({ color: '#8fd8f5', transparent: true, opacity: 0.24, roughness: 0.04, metalness: 0.35, depthWrite: false })
const flameTime = { value: 0 }
// Exhaust: a bright core with shock diamonds inside a soft orange cone. One unit long, stretched by power.
const flameGeometry = (() => {
  const b = new Builder()
  for (const s of [-1, 1]) {
    b.pole([s * 0.86, 0, 0], [s * 0.86, 0, 1], 0.62, 0.05, '#ffffff', 12)
  }
  return b.build()
})()
const gears = new Map()
function gearFor(paint) {
  const k = paint % PAINTS.length
  if (!gears.has(k)) gears.set(k, painted(gearShape, paintColors(PAINTS[k])))
  return gears.get(k)
}
const flameMaterial = new ShaderMaterial({
  transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
  uniforms: { time: flameTime },
  vertexShader: /* glsl */ `
    varying float vLong, vFace;
    void main() {
      vLong = position.z;
      vec3 n = normalize(normalMatrix * normal);
      vec4 p = modelViewMatrix * vec4(position, 1.0);
      vFace = abs(dot(n, normalize(p.xyz)));
      gl_Position = projectionMatrix * p;
    }`,
  fragmentShader: /* glsl */ `
    uniform float time;
    varying float vLong, vFace;
    void main() {
      float core = smoothstep(0.35, 0.95, vFace);
      float rings = 0.6 + 0.4 * sin(vLong * 46.0 - 1.0 + sin(time * 90.0) * 0.4);
      vec3 c = mix(vec3(2.6, 0.85, 0.16), vec3(0.7, 0.55, 2.2), smoothstep(0.35, 0.0, vLong) * 0.7);
      c = mix(c, vec3(3.6, 3.0, 2.2) * mix(1.0, rings, smoothstep(0.02, 0.2, vLong)), core * (1.0 - smoothstep(0.15, 0.62, vLong)));
      gl_FragColor = vec4(c * (0.25 + vFace) * pow(clamp(1.0 - vLong, 0.0, 1.0), 1.1) * 1.25, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
})
const shieldGeometry = new SphereGeometry(11, 14, 10)
const shieldMaterial = new MeshBasicMaterial({ color: '#8fe9ff', transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide })

const KICK = [['p', 'vp'], ['y', 'vy'], ['r', 'vr']]
const vapors = new Set() // jets whose vapor is marched right now
const VAPORS = 3
const local = new Matrix4()
const seen = new Vector3()

export class JetView {
  // own: this is the player's jet; its real avatar sits in the cockpit (setAvatar).
  constructor(paint, own, id = 'sparrow') {
    this.root = new Group()
    this.root.rotation.order = 'YXZ'
    this.own = own
    this.look = `${id}/${paint}` // changes: the owner builds a new view
    this.id = id
    this.material = createJetMaterial(id)
    this.damage = new JetDamage(id, this.material)
    this.kick = { p: 0, y: 0, r: 0, vp: 0, vy: 0, vr: 0 } // how a hit rocks the drawn jet, rad
    this.span = shapeOf(id).span
    this.sweep = shapeOf(id).sweep
    this.near = new Mesh(geometry(paint, 2, id, !own), this.material)
    this.middle = new Mesh(geometry(paint, 1, id), this.material)
    this.far = new Mesh(geometry(paint, 0, id), bodyMaterial)
    this.near.castShadow = this.near.receiveShadow = this.middle.receiveShadow = true
    this.canopy = new Mesh(canopyGeometry, canopyMaterial)
    this.canopy.position.set(...CANOPY.at)
    this.canopy.renderOrder = 2
    this.flame = new Mesh(flameGeometry, flameMaterial)
    this.flame.position.set(0, 0.1, 8.9)
    this.shield = new Mesh(shieldGeometry, shieldMaterial)
    this.shield.visible = false
    this.gear = new Mesh(gearFor(paint), this.material)
    this.gear.castShadow = true
    this.gear.visible = false
    this.root.add(this.near, this.middle, this.far, this.canopy, this.flame, this.shield, this.gear)
    this.power = 0.5
    this.avatar = null
    // What the moving parts follow: the pose of the last frame and the smoothed rates of turn.
    this.was = null
    this.rate = { yaw: 0, pitch: 0, roll: 0 }
    this.down = 0 // landing gear, 0 stowed .. 1 out
    this.brake = 0
    this.flap = 0
    this.pull = 0 // vapor of a hard turn, 0..1
    this.cone = 0 // s left of the vapor cone
    this.vapor = null
  }

  dispose() {
    this.material.dispose()
    this.vapor?.material.dispose()
    vapors.delete(this)
  }

  // Sets the control surfaces. Rates come from the drawn pose, so every jet moves them, not only ours.
  animate(pose, dt, time, { boosting, braking, ground }) {
    const w = (this.was ||= { yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll })
    const r = this.rate
    if (dt > 0) {
      const ease = 1 - Math.exp(-14 * dt)
      const jump = Math.abs(wrapAngle(pose.yaw - w.yaw)) > 0.8 // a new life
      for (const k in r) r[k] += ((jump ? 0 : clamp(wrapAngle(pose[k] - w[k]) / dt, -6, 6)) - r[k]) * ease
    }
    w.yaw = pose.yaw
    w.pitch = pose.pitch
    w.roll = pose.roll

    const parked = ground && pose.speed < 1
    const toward = (now, want, seconds) => now + clamp(want - now, -dt / seconds, dt / seconds)
    this.down = parked && !this.seen ? 1 : toward(this.down, ground ? 1 : 0, 1.1)
    this.seen = true
    this.brake = toward(this.brake, braking && !parked ? 1 : 0, 0.3)
    this.flap = toward(this.flap, ground || braking ? 1 : 0, 0.5)

    const a = this.material.userData.motion
    // Before a launch the pilot waggles everything once in a while.
    const check = parked && !calm.matches ? Math.max(0, Math.sin(time * 0.9 + pose.x)) ** 6 * Math.sin(time * 7) : 0
    const roll = clamp(r.roll * 0.14, -0.42, 0.42) + check * 0.4
    // In a bank the turn is flown with the elevators.
    const pull = clamp(r.pitch * Math.cos(pose.roll) * 0.3 + Math.abs(r.yaw * Math.sin(pose.roll)) * 0.24, -0.4, 0.4) + check * 0.25
    const flap = this.flap * 0.5
    a[PART.AILERON_R] = roll + flap * 0.4
    a[PART.AILERON_L] = -roll + flap * 0.4
    a[PART.FLAP_R] = a[PART.FLAP_L] = flap
    a[PART.STAB_R] = roll * 0.45 - pull
    a[PART.STAB_L] = -roll * 0.45 - pull
    // The two rudders also open against each other as an extra brake.
    const yaw = clamp(-r.yaw * Math.cos(pose.roll) * 0.3, -0.35, 0.35) + check * 0.3
    a[PART.RUDDER_R] = yaw + this.brake * 0.3
    a[PART.RUDDER_L] = yaw - this.brake * 0.3
    a[PART.BRAKE] = -this.brake * 0.95
    a[PART.NOZZLE_R] = a[PART.NOZZLE_L] = boosting ? 0.2 * this.power : -0.22 * (1 - this.power)
    const fold = (1 - this.down * this.down * (3 - 2 * this.down)) * 1.55
    a[PART.GEAR_N] = fold
    a[PART.GEAR_R] = a[PART.GEAR_L] = -fold
    this.material.userData.power.value = this.power
  }

  // A hit on `zone` for `share` of the health: the jet is knocked away from it. Only drawn.
  struck(zone, share) {
    const k = this.kick, hard = Math.min(5, 1 + share * 9) * (this.own && calm.matches ? 0.25 : 1), side = zone === ZONE.LEFT ? -1 : zone === ZONE.RIGHT ? 1 : Math.random() < 0.5 ? -0.5 : 0.5
    k.vr += side * hard
    k.vy += side * hard * 0.25
    k.vp += (zone === ZONE.NOSE ? 0.5 : zone === ZONE.TAIL ? -0.5 : 0.15) * hard
  }
  // A point on the skin of a zone, in the world.
  spot(zone, out, spread = 0) {
    return spotOf(zone, this.id, out, spread).applyMatrix4(this.root.matrixWorld)
  }
  // Half the wing that is still there on this side (1 right, -1 left).
  tip(side) {
    return this.span * (this.damage.missing.has(side > 0 ? 'tipR' : 'tipL') ? 0.72 : 1)
  }

  setAvatar(group) {
    if (this.avatar) this.root.remove(this.avatar)
    this.avatar = group
    if (group) this.root.add(group)
  }

  // Vapor: marched for the few jets close by on strong devices. Returns how much there is, so that
  // wisps can stand in for it elsewhere.
  steam(pose, dt, time, camera, sun, rich, distance, boosting) {
    const turn = Math.hypot(this.rate.yaw * Math.cos(pose.pitch), this.rate.pitch)
    const want = pose.speed > 60 ? clamp((turn - 0.95) / 0.45, 0, 1) : 0
    this.pull += (want - this.pull) * Math.min(1, dt * (want > this.pull ? 6 : 3))
    // Speeding up through 175 m/s.
    if (this.lastSpeed < 175 && pose.speed >= 175 && boosting) this.cone = 1.1
    this.lastSpeed = pose.speed
    this.cone = Math.max(0, this.cone - dt)
    const cone = Math.min(1, this.cone * 3) * Math.min(1, (1.1 - this.cone) * 6)
    const on = rich && distance < 170 && (this.pull > 0.03 || cone > 0.02) && (vapors.has(this) || vapors.size < VAPORS)
    if (on) {
      if (!this.vapor) {
        this.vapor = createVapor()
        this.root.add(this.vapor)
      }
      vapors.add(this)
      const u = this.vapor.material.uniforms
      u.pull.value = this.pull
      u.cone.value = cone
      u.time.value = time % 100
      this.root.updateMatrixWorld()
      local.copy(this.root.matrixWorld).invert()
      u.eye.value.copy(camera.position).applyMatrix4(local)
      u.sun.value.copy(sun).transformDirection(local)
    } else vapors.delete(this)
    if (this.vapor) this.vapor.visible = on
    return on ? 0 : Math.max(this.pull, cone)
  }

  // On the ground or far away: no vapor.
  dry() {
    this.pull = this.cone = this.lastSpeed = 0
    if (!this.vapor?.visible) return
    this.vapor.visible = false
    vapors.delete(this)
  }

  // pose: { x, y, z, yaw, pitch, roll, speed }
  update(pose, dt, time, { boosting, braking, protect, ground, distance, lod }) {
    const r = this.root
    r.position.set(pose.x, pose.y, pose.z)
    const k = this.kick
    for (const [a, v] of KICK) {
      k[v] += (-k[a] * 110 - k[v] * 8) * Math.min(dt, 0.03)
      k[a] += k[v] * Math.min(dt, 0.03)
    }
    r.rotation.set(pose.pitch + k.p, pose.yaw + k.y, pose.roll + k.r)
    this.damage.ease(dt)
    this.canopy.material = this.damage.want[ZONE.NOSE] > 0.5 ? crazedGlass() : canopyMaterial
    const near = distance < lod
    this.near.visible = this.own || distance < lod * 0.4
    this.middle.visible = near && !this.near.visible
    this.canopy.visible = near
    this.far.visible = !near
    if (this.avatar) this.avatar.visible = near
    const want = boosting ? 1 : braking ? 0.15 : 0.45
    this.power += (want - this.power) * Math.min(1, dt * 8)
    const flicker = 1 + Math.sin(time * 61 + pose.x) * 0.08 + Math.sin(time * 97) * 0.06
    const wide = 0.7 + this.power * 0.45
    // Hurt engines cough.
    const cough = this.damage.want[ZONE.TAIL] > 0.5 && Math.sin(time * 23) * Math.sin(time * 7.3 + 1) > 0.25 ? 0.3 : 1
    this.flame.scale.set(1, wide, (1.5 + this.power * 8.5) * flicker * cough)
    flameTime.value = time % 100
    if (near) this.animate(pose, dt, time, { boosting, braking, ground })
    else this.was = null
    this.gear.visible = near && this.down > 0.02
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
