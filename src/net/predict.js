// The local jet flies the moment you move: inputs are simulated here at once, kept until the server
// has done the same, and replayed on top of the server's answer whenever one arrives.
import { copyFlight, createFlight, drawnRoll, stepFlight, unpackFlight } from '../shared/flight.js'
import { lerp, wrapAngle } from '../shared/math.js'
import { TICK_RATE } from '../shared/tuning.js'

const SNAP = 60 // m: a bigger correction than this is a jump, not a glide
const BLEND = 9 // 1/s the leftover error fades
const CATCH_UP = TICK_RATE // steps
const KEEP = 90 // inputs kept while waiting for an answer (3 s)

export class Predictor {
  constructor() {
    this.state = createFlight()
    this.prev = createFlight() // one step earlier, to draw between steps
    this.pending = []
    this.seq = 0
    this.off = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 } // drawn minus predicted, fading out
    this.lastError = 0 // m, size of the last correction (debug overlay)
  }

  // Simulates one step and returns whether a shot was fired. The input keeps its seq.
  step(input) {
    input.seq = ++this.seq
    this.pending.push(input)
    if (this.pending.length > KEEP) this.pending.shift()
    copyFlight(this.state, this.prev)
    return stepFlight(this.state, input)
  }

  // Server state after input `ack`. snap: a new life, so nothing is blended.
  reconcile(packed, ack, snap = false) {
    const s = this.state
    const o = this.off
    const was = { x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: s.pitch }
    // The server flew on without us (hidden tab, long stall) and is still counting: continue well
    // ahead of it, or every input would arrive already out of date.
    if (ack > this.seq) this.seq = ack + CATCH_UP
    let done = 0
    while (done < this.pending.length && this.pending[done].seq <= ack) done++
    if (done) this.pending.splice(0, done)
    unpackFlight(packed, s)
    copyFlight(s, this.prev)
    for (const input of this.pending) {
      copyFlight(s, this.prev)
      stepFlight(s, input)
    }
    const ex = was.x - s.x
    const ey = was.y - s.y
    const ez = was.z - s.z
    this.lastError = Math.hypot(ex, ey, ez)
    if (snap || Math.hypot(o.x + ex, o.y + ey, o.z + ez) > SNAP) {
      o.x = o.y = o.z = o.yaw = o.pitch = 0
      return
    }
    o.x += ex
    o.y += ey
    o.z += ez
    o.yaw = wrapAngle(o.yaw + was.yaw - s.yaw)
    o.pitch += was.pitch - s.pitch
  }

  // Pose to draw, `alpha` (0..1) of the way from the previous step to the current one.
  draw(alpha, dt, out) {
    const a = this.prev
    const b = this.state
    const o = this.off
    const keep = Math.exp(-BLEND * dt)
    for (const k in o) o[k] *= keep
    out.x = lerp(a.x, b.x, alpha) + o.x
    out.y = lerp(a.y, b.y, alpha) + o.y
    out.z = lerp(a.z, b.z, alpha) + o.z
    out.yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * alpha + o.yaw
    out.pitch = lerp(a.pitch, b.pitch, alpha) + o.pitch
    out.roll = lerp(drawnRoll(a), drawnRoll(b), alpha)
    // A finished barrel roll wraps from -2 PI to 0: don't unwind it in one frame.
    if (Math.abs(drawnRoll(a) - drawnRoll(b)) > Math.PI) out.roll = drawnRoll(b)
    out.bank = lerp(a.roll, b.roll, alpha) // without the barrel roll, for the camera
    out.speed = lerp(a.speed, b.speed, alpha)
    return out
  }
}
