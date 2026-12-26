// The benchmark flight: five short scenes, the same steps every time. No three.js here, so the tests
// can fly it too and check that it never goes through a mountain.
import { createFlight, packFlight } from '../shared/flight.js'
import { CORAL_ISLES as MAP } from '../shared/map.js'
import { pitchOf, yawOf } from '../shared/math.js'
import { BTN, GROUND, STEP } from '../shared/tuning.js'

export const SCENE_SECONDS = 8
export const OTHERS = 14 // with the own jet: a full room, 5 players and 10 duplicates

const base = MAP.bases[0]
const cloud = MAP.clouds[0]
const deg = Math.PI / 180
const inward = yawOf(-cloud.x, -cloud.z)

// start: x, y, z, yaw. to: points to fly through. circle: turn all the time instead.
// crowd: where the other jets circle, how wide. war: they shoot, launch missiles and go down.
export const SCENES = [
  { name: 'Launch', start: [base.park.x, base.park.y, base.park.z, base.yaw], ground: GROUND.PARKED, to: [[0, 330, 0]], crowd: [base.x * 0.72, 190, base.z * 0.72, 260] },
  { name: 'Sea', start: [1900, 14, 260, 95 * deg], to: [[1010, 45, -170], [500, 30, -900]], crowd: [1010, 150, -170, 300] },
  { name: 'Canyon', start: [270, 60, -880, 180 * deg], to: [[270, 55, -300], [270, 55, 300], [270, 80, 1200]], crowd: [270, 260, 300, 330] },
  { name: 'Dogfight', start: [-560, 330, 760, 60 * deg], circle: 1, crowd: [-560, 340, 900, 170], war: true },
  {
    name: 'Clouds', start: [cloud.x - Math.sin(inward + Math.PI) * 420, cloud.y, cloud.z - Math.cos(inward + Math.PI) * 420, inward + Math.PI],
    turn: Math.PI, to: [[cloud.x, cloud.y, cloud.z], [cloud.x * 1.5, cloud.y, cloud.z * 1.5]], crowd: [cloud.x, cloud.y, cloud.z, 240],
  },
]

export const startState = (scene) => packFlight(createFlight(...scene.start, 0, scene.ground ?? GROUND.AIR))

// The controls for one step of a scene, written into `input`.
export function createDriver(scene) {
  let next = 0
  return (s, step, input) => {
    input.fire = !!scene.war && step % 60 < 40
    input.throttle = !scene.war && step % 120 > 70 ? 1 : 0
    input.launch = !!scene.ground && step === 15
    if (scene.circle) {
      input.aimYaw = s.yaw + scene.circle * 0.6
      input.aimPitch = Math.sin(step / 40) * 0.12
      return input
    }
    let p = scene.to[next]
    if (next < scene.to.length - 1 && Math.hypot(p[0] - s.x, p[2] - s.z) < 130) p = scene.to[++next]
    input.aimYaw = yawOf(p[0] - s.x, p[2] - s.z)
    input.aimPitch = pitchOf(p[0] - s.x, p[1] - s.y, p[2] - s.z)
    return input
  }
}
// Jet `i` of the crowd at `t` seconds.
export function crowdPose(scene, i, t, out) {
  const [x, y, z, wide] = scene.crowd
  const r = wide * (0.55 + (i % 5) * 0.22)
  const w = (i / OTHERS) * Math.PI * 2 * 3 + (t * 125) / r
  out.x = x + Math.cos(w) * r
  out.y = y + ((i % 7) - 3) * 18 + Math.sin(t + i) * 6
  out.z = z + Math.sin(w) * r
  out.yaw = Math.atan2(Math.sin(w), -Math.cos(w))
  out.pitch = Math.cos(t + i) * 0.05
  out.roll = -0.9
  out.speed = 125
  return out
}
export const toButtons = (input) => (input.fire ? BTN.FIRE : 0) | (input.launch ? BTN.LAUNCH : 0)
export const SCENE_STEPS = Math.round(SCENE_SECONDS / STEP)
