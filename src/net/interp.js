// Other jets are drawn INTERP_MS in the past, between two known positions.
import { EXTRAPOLATE_MS, INTERP_MS, TICK_RATE } from '../shared/tuning.js'
import { forward, lerp, wrapAngle } from '../shared/math.js'

const MS_PER_TICK = 1000 / TICK_RATE
const INTERP_TICKS = INTERP_MS / MS_PER_TICK
const EXTRA_TICKS = EXTRAPOLATE_MS / MS_PER_TICK

// Follows the server's tick from the patches as they arrive, smoothing out network jitter.
export class TickClock {
  constructor() {
    this.offset = null
    this.last = 0
  }
  onPatch(tick, now) {
    const seen = tick - now / MS_PER_TICK
    if (this.offset === null || Math.abs(seen - this.offset) > 15) {
      this.offset = seen
      this.last = 0
    } else this.offset += (seen - this.offset) * 0.06
  }
  // The (fractional) server tick to draw other jets at. Never runs backwards.
  renderTick(now) {
    if (this.offset === null) return 0
    this.last = Math.max(this.last, now / MS_PER_TICK + this.offset - INTERP_TICKS)
    return this.last
  }
}

const SIZE = 16
const make = () => ({ tick: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0 })

// The last positions of one jet or missile. No allocation after construction.
export class Track {
  constructor() {
    this.samples = Array.from({ length: SIZE }, make)
    this.head = 0
    this.count = 0
  }
  clear() {
    this.count = 0
  }
  push(tick, o) {
    const newest = this.count ? this.samples[(this.head + SIZE - 1) % SIZE] : null
    if (newest && tick <= newest.tick) return
    const s = this.samples[this.head]
    s.tick = tick
    s.x = o.x
    s.y = o.y
    s.z = o.z
    s.yaw = o.yaw
    s.pitch = o.pitch
    s.roll = o.roll ?? 0
    s.speed = o.speed ?? 0
    this.head = (this.head + 1) % SIZE
    this.count = Math.min(SIZE, this.count + 1)
  }
  // Writes the pose at `tick` into out. False when nothing is known yet.
  sample(tick, out) {
    if (!this.count) return false
    let b = this.samples[(this.head + SIZE - 1) % SIZE]
    if (tick >= b.tick) {
      // Late packets: carry on along the nose, but not for long.
      const dt = (Math.min(tick - b.tick, EXTRA_TICKS) * MS_PER_TICK) / 1000
      copy(b, out)
      forward(b.yaw, b.pitch, dir)
      out.x += dir.x * b.speed * dt
      out.y += dir.y * b.speed * dt
      out.z += dir.z * b.speed * dt
      return true
    }
    for (let i = 2; i <= this.count; i++) {
      const a = this.samples[(this.head + SIZE - i) % SIZE]
      if (a.tick <= tick) {
        const t = (tick - a.tick) / (b.tick - a.tick)
        out.x = lerp(a.x, b.x, t)
        out.y = lerp(a.y, b.y, t)
        out.z = lerp(a.z, b.z, t)
        out.yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * t
        out.pitch = lerp(a.pitch, b.pitch, t)
        out.roll = a.roll + wrapAngle(b.roll - a.roll) * t
        out.speed = lerp(a.speed, b.speed, t)
        return true
      }
      b = a
    }
    copy(b, out) // older than everything we have
    return true
  }
}
const dir = { x: 0, y: 0, z: 0 }
function copy(s, out) {
  out.x = s.x
  out.y = s.y
  out.z = s.z
  out.yaw = s.yaw
  out.pitch = s.pitch
  out.roll = s.roll
  out.speed = s.speed
}
