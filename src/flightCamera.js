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

  const seen = new Vector3() // the point the wreck camera looks at
  let watching = false
  let loose = 0 // 0..1: a hurt jet trembles
  const jolt = { y: 0, r: 0, vy: 0, vr: 0 } // a hit from one side, rad
  function decay(dt) {
    shake = Math.max(0, shake - shake * CHASE.shakeDecay * dt - 0.02 * dt)
    return shake * shake * 0.035
  }

  return {
    // Swings out beside the own wreck, clear of its smoke, and keeps it in the picture, always upright.
    wreck(dt, at) {
      time += dt
      if (!watching) {
        // From where the chase camera was looking.
        back.set(0, 0, -30).applyQuaternion(camera.quaternion)
        seen.copy(camera.position).add(back)
        watching = true
      }
      const flat = Math.hypot(at.vx, at.vz)
      if (flat > 6) {
        const x = at.vx / flat, z = at.vz / flat
        follow.set(at.x - x * 16 - z * 36, at.y + 9, at.z - z * 16 + x * 36)
      }
      else follow.set(camera.position.x, Math.max(camera.position.y, at.y + 15), camera.position.z)
      camera.position.x += at.vx * dt * 0.8
      camera.position.z += at.vz * dt * 0.8
      camera.position.lerp(follow, 1 - Math.exp(-2.6 * dt))
      camera.position.y = Math.max(camera.position.y, 5, map.heightAt(camera.position.x, camera.position.z) + 7)
      seen.lerp(back.set(at.x, at.y, at.z), 1 - Math.exp(-7 * dt))
      camera.lookAt(seen)
      const k = decay(dt)
      camera.rotateX(Math.sin(time * 47) * k)
      camera.rotateY(Math.sin(time * 39 + 1) * k)
      camera.updateMatrixWorld()
    },
    snap: () => {
      snap = true
      loose = jolt.y = jolt.r = jolt.vy = jolt.vr = 0
    },
    // side: 1 = hit on the right. hard: 0..1.
    jolt(side, hard) {
      if (calm.matches) return
      jolt.vr += side * hard * 1.3
      jolt.vy += side * hard * 0.6
    },
    rattle: (k) => (loose = calm.matches ? 0 : k),
    shake: (k) => (shake = Math.min(1.6, shake + k * (calm.matches ? 0.15 : 1))),
    // pose: the jet as drawn. aim: { aimYaw, aimPitch }.
    update(dt, pose, aim) {
      time += dt
      watching = false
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

      const k = decay(dt) + loose * 0.0022
      const step = Math.min(dt, 0.03)
      jolt.vy += (-jolt.y * 120 - jolt.vy * 11) * step
      jolt.vr += (-jolt.r * 120 - jolt.vr * 11) * step
      jolt.y += jolt.vy * step
      jolt.r += jolt.vr * step
      euler.set(look.pitch + Math.sin(time * 47) * k, look.yaw + Math.sin(time * 39 + 1) * k + jolt.y, look.roll + Math.sin(time * 53 + 2) * k + jolt.r)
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
