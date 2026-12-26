// The chase camera: behind the jet, looking between the nose and the aim, banking with the jet and
// widening with speed. It only reads the drawn pose, never the simulation.
import { Euler, Quaternion, Vector3 } from 'three'
import { CHASE } from './config.js'
import { FLIGHT } from './shared/tuning.js'
import { clamp, wrapAngle } from './shared/math.js'

const calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }

export function createFlightCamera(camera, map) {
  const look = { yaw: 0, pitch: 0, roll: 0 }
  const follow = new Vector3()
  const back = new Vector3()
  const euler = new Euler(0, 0, 0, 'YXZ')
  const q = new Quaternion()
  let fast = 0
  let shake = 0
  let time = 0
  let snap = true

  return {
    snap: () => (snap = true),
    shake: (k) => (shake = Math.min(1.6, shake + k * (calm.matches ? 0.15 : 1))),
    // pose: the jet as drawn. aim: { aimYaw, aimPitch }.
    update(dt, pose, aim) {
      time += dt
      const yaw = pose.yaw + wrapAngle(aim.aimYaw - pose.yaw) * CHASE.aimBias
      const pitch = pose.pitch + (aim.aimPitch - pose.pitch) * CHASE.aimBias
      const ease = snap ? 1 : 1 - Math.exp(-CHASE.lookEase * dt)
      look.yaw = wrapAngle(look.yaw + wrapAngle(yaw - look.yaw) * ease)
      look.pitch += (pitch - look.pitch) * ease
      const bank = clamp(pose.bank, -FLIGHT.bank, FLIGHT.bank) * CHASE.bank * (calm.matches ? 0.4 : 1)
      look.roll += (bank - look.roll) * (snap ? 1 : 1 - Math.exp(-5 * dt))
      const speed = clamp((pose.speed - FLIGHT.cruise) / (FLIGHT.boost - FLIGHT.cruise), -0.5, 1)
      fast += (speed - fast) * (snap ? 1 : 1 - Math.exp(-4 * dt))

      q.setFromEuler(euler.set(look.pitch, look.yaw, 0))
      const upright = camera.aspect < 1
      back.set(0, CHASE.height, CHASE.distance * (upright ? 1.25 : 1) + fast * 5).applyQuaternion(q)
      follow.set(pose.x + back.x, pose.y + back.y, pose.z + back.z)
      if (snap || camera.position.distanceToSquared(follow) > 200 * 200) camera.position.copy(follow)
      else {
        // Lag without falling behind: travel with the jet, ease the rest.
        back.set(-Math.sin(pose.yaw) * Math.cos(pose.pitch), Math.sin(pose.pitch), -Math.cos(pose.yaw) * Math.cos(pose.pitch))
        camera.position.addScaledVector(back, pose.speed * dt)
        camera.position.lerp(follow, 1 - Math.exp(-CHASE.followEase * dt))
      }
      camera.position.y = Math.max(camera.position.y, 3, map.heightAt(camera.position.x, camera.position.z) + 4)

      shake = Math.max(0, shake - shake * CHASE.shakeDecay * dt - 0.02 * dt)
      const k = shake * shake * 0.035
      euler.set(look.pitch + Math.sin(time * 47) * k, look.yaw + Math.sin(time * 39 + 1) * k, look.roll + Math.sin(time * 53 + 2) * k)
      camera.quaternion.setFromEuler(euler)

      let fov = CHASE.fov + Math.max(0, fast) * CHASE.boostFov * (calm.matches ? 0.4 : 1)
      const wide = 2 * Math.atan(Math.tan((CHASE.minHorizontalFov * Math.PI) / 360) / camera.aspect) * (180 / Math.PI)
      fov = Math.min(96, Math.max(fov, wide))
      if (Math.abs(fov - camera.fov) > 0.02) {
        camera.fov = fov
        camera.updateProjectionMatrix()
      }
      camera.updateMatrixWorld()
      snap = false
    },
  }
}
