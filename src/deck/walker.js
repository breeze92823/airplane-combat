// The player on foot at the own base: movement, the avatar and a camera that orbits it. Only this
// client knows: for the server the jet is simply parked, and nobody else gets close enough to see.
import { Group, Vector3 } from 'three'
import { inputState } from '../input.js'
import { play } from '../audio/audio.js'
import { PILOT_SCALE } from '../render/pilot.js'
import { BASE_PADS, BASE_PARK, baseToWorld } from '../shared/map.js'
import { BASE } from '../shared/tuning.js'
import { clamp, wrapAngle } from '../shared/math.js'
import { ORBIT, WALK } from './config.js'
import { createWalker, DECK_SOLIDS, jetSolids, sight, stepWalker } from './physics.js'

const STEP = 1 / 60

export function createWalk(scene) {
  const body = new Group()
  body.scale.setScalar(PILOT_SCALE)
  body.visible = false
  scene.add(body)
  let on = false
  let pilot = null
  let base = null
  let w = null
  let owed = 0
  let yaw = 0 // the view, in the base's axes
  let pitch = ORBIT.pitch
  let boom = ORBIT.distance
  let boomWant = ORBIT.distance
  let clear = 1
  let looked = 0 // s since the player last turned the view
  let stride = 0
  let solids = DECK_SOLIDS
  const wish = { x: 0, z: 0, sprint: false, jump: false }
  const look = new Vector3()

  function take() {
    body.add(pilot.character)
  }

  return {
    get on() {
      return on
    },
    get near() {
      return on && Math.hypot(w.x - BASE_PARK.x, w.z - BASE_PARK.z) < WALK.reach
    },
    get debug() {
      return w
    },
    body,
    // The avatar was (re)built.
    setPilot(p) {
      pilot = p
      if (on) take()
    },
    enter(b) {
      if (on || !pilot) return
      on = true
      base = b
      w = createWalker(BASE_PARK.x - 11, BASE_PARK.z - 2, Math.PI)
      owed = stride = looked = 0
      yaw = 0
      pitch = ORBIT.pitch
      boom = boomWant = ORBIT.distance
      clear = 1
      take()
      body.visible = true
    },
    leave() {
      if (!on) return
      on = false
      body.visible = false
      pilot.sit()
    },
    // padsTaken: which duplicates stand on their pads.
    update(dt, camera, padsTaken) {
      const s = inputState
      const turned = s.look.x || s.look.y
      yaw = wrapAngle(yaw - s.look.x)
      pitch = clamp(pitch + s.look.y, ORBIT.minPitch, ORBIT.maxPitch)
      boomWant = clamp(boomWant + s.zoom * ORBIT.zoomStep, ORBIT.min, ORBIT.max)
      s.look.x = s.look.y = s.zoom = 0
      looked = turned ? 0 : looked + dt

      solids = [...DECK_SOLIDS, ...jetSolids(BASE_PARK.x, BASE_PARK.z)]
      BASE_PADS.forEach((p, i) => padsTaken[i] && solids.push(...jetSolids(p.x, p.z)))

      // The wish follows the view.
      const c = Math.cos(yaw)
      const n = Math.sin(yaw)
      const len = Math.max(1, Math.hypot(s.move.x, s.move.z))
      wish.x = (s.move.x * c - s.move.z * n) / len
      wish.z = (-s.move.x * n - s.move.z * c) / len
      wish.sprint = s.sprint
      if (s.jump) wish.jump = true
      s.jump = false
      owed = Math.min(owed + dt, 0.25)
      while (owed >= STEP) {
        owed -= STEP
        stepWalker(w, wish, solids, STEP)
        wish.jump = false
      }
      const speed = Math.hypot(w.vx, w.vz)

      // Without a hand on the view it swings in behind the walker.
      if (looked > 0.8 && speed > 1) {
        const behind = wrapAngle(w.facing + Math.PI - yaw)
        // Not when walking towards the camera: it would spin.
        if (Math.abs(behind) < 2.4) yaw = wrapAngle(yaw + behind * (1 - Math.exp(-ORBIT.follow * dt)))
      }

      const at = baseToWorld(base, w.x + w.vx * owed, w.z + w.vz * owed)
      body.position.set(at.x, w.y, at.z)
      body.rotation.y = w.facing + base.yaw
      pilot.animator.update(dt, { grounded: w.grounded, speed: speed / PILOT_SCALE, verticalVelocity: w.vy, turn: 0 })
      const strolling = w.grounded && speed > 0.5 && speed < WALK.speed * 1.25
      if (speed > 0.5 || !w.grounded) pilot.emote.stop()
      if (!pilot.emote.update(dt) && strolling) pilot.walk.update(dt, { rate: speed / WALK.speed })
      if (w.grounded) stride += speed * dt
      if (stride > WALK.stride) {
        stride = 0
        play.step()
      }

      // Camera.
      boom += (boomWant - boom) * (1 - Math.exp(-10 * dt))
      const eye = { x: w.x, y: w.y + WALK.height * 0.85, z: w.z }
      const cp = Math.cos(pitch)
      const back = { x: eye.x + Math.sin(yaw) * cp * boom, y: Math.max(BASE.deck + 0.6, eye.y + Math.sin(pitch) * boom), z: eye.z + Math.cos(yaw) * cp * boom }
      const free = sight(eye, back, solids)
      const want = free < 1 ? Math.max(0.12, free - 0.06) : 1
      clear = want < clear ? want : clear + (want - clear) * (1 - Math.exp(-6 * dt))
      const from = baseToWorld(base, eye.x + (back.x - eye.x) * clear, eye.z + (back.z - eye.z) * clear)
      const to = baseToWorld(base, eye.x, eye.z)
      camera.position.set(from.x, eye.y + (back.y - eye.y) * clear, from.z)
      camera.lookAt(look.set(to.x, eye.y, to.z))
      if (camera.fov !== ORBIT.fov) {
        camera.fov = ORBIT.fov
        camera.updateProjectionMatrix()
      }
      camera.updateMatrixWorld()
    },
  }
}
