// Plays Bloxity's emote and walk clips on the standard rig: degrees over the bind pose, per bone.
import { Euler, Quaternion } from 'three'

const RAD = Math.PI / 180
const euler = new Euler()
const turn = new Quaternion()
const UPPER = /^(Arm|Neck|Head)/ // what can move in the cockpit

// keys: [[s, x, y, z], ...]. Writes degrees into out.
export function sampleTrack(keys, t, out) {
  const last = keys.length - 1
  if (t <= keys[0][0]) return copy(keys[0], out)
  if (t >= keys[last][0]) return copy(keys[last], out)
  let i = 1
  while (keys[i][0] < t) i++
  const a = keys[i - 1], b = keys[i]
  const s = (t - a[0]) / (b[0] - a[0] || 1)
  const k = s * s * (3 - 2 * s)
  for (let n = 0; n < 3; n++) out[n] = a[n + 1] + (b[n + 1] - a[n + 1]) * k
  return out
}
const copy = (key, out) => {
  for (let n = 0; n < 3; n++) out[n] = key[n + 1]
  return out
}

// Create it while the character is still in its bind pose.
export class ClipPlayer {
  constructor(character) {
    this.bones = new Map()
    character.traverse((o) => o.name && !this.bones.has(o.name) && this.bones.set(o.name, { bone: o, bind: o.quaternion.clone() }))
    this.clip = null
    this.time = 0
  }
  play(clip) {
    this.clip = clip && typeof clip.tracks === 'object' && clip.len > 0 ? clip : null
    this.time = 0
  }
  stop() {
    this.clip = null
  }
  // Over whatever pose is there. Returns false when it has ended.
  update(dt, { rate = 1, seated = false } = {}) {
    const { clip } = this
    if (!clip) return false
    this.time += dt * rate
    if (!clip.loop && this.time > clip.len) {
      this.clip = null
      return false
    }
    const t = clip.loop ? this.time % clip.len : this.time
    const blend = Math.min(1, this.time / 0.1)
    for (const name in clip.tracks) {
      const b = this.bones.get(name)
      const keys = clip.tracks[name]
      if (!b || !Array.isArray(keys) || !keys.length || (seated && !UPPER.test(name))) continue
      const d = sampleTrack(keys, t, [0, 0, 0])
      turn.setFromEuler(euler.set(d[0] * RAD, d[1] * RAD, d[2] * RAD, 'XYZ')).premultiply(b.bind)
      b.bone.quaternion.slerp(turn, blend)
    }
    return true
  }
}
