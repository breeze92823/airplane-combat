// A tiny sound studio: writes samples into an array, once, so that nothing has to be synthesised
// while playing. Pure numbers, no Web Audio.
export const RATE = 32000

export class Clip {
  constructor(seconds, rand) {
    this.data = new Float32Array(Math.ceil(seconds * RATE))
    this.rand = rand
  }
  // Loudness at `t` s after the start of a layer: a quick rise, then dying away over `time`.
  static fall(t, attack, time) {
    return t < attack ? t / attack : Math.exp((-(t - attack) / time) * 5)
  }
  // Filtered noise. type low | band | high, sweeping from f0 to f1 Hz.
  noise({ type = 'band', f0, f1 = f0, q = 0.8, amp = 1, time, attack = 0.003, at = 0, grain = 0 }) {
    const d = this.data, start = Math.floor(at * RATE), end = Math.min(d.length, start + Math.ceil((attack + time * 1.4) * RATE))
    const damp = 1 / q
    let lo = 0, ba = 0, a1 = 0, a2 = 0, a3 = 0, crack = 1
    for (let i = start; i < end; i++) {
      const t = (i - start) / RATE
      if (((i - start) & 15) === 0) {
        const f = f0 * (f1 / f0) ** Math.min(1, t / time)
        const g = Math.tan((Math.PI * Math.min(f, RATE * 0.45)) / RATE)
        a1 = 1 / (1 + g * (g + damp))
        a2 = g * a1
        a3 = g * a2
        // grain: the noise comes in bursts, like crackling.
        if (grain) crack = this.rand() < grain ? 0.15 : 0.15 + this.rand() * 0.9
      }
      const x = (this.rand() * 2 - 1) * crack
      const v3 = x - lo, v1 = a1 * ba + a2 * v3, v2 = lo + a2 * ba + a3 * v3
      ba = 2 * v1 - ba
      lo = 2 * v2 - lo
      const y = type === 'low' ? v2 : type === 'high' ? x - damp * v1 - v2 : v1 * damp
      d[i] += y * amp * Clip.fall(t, attack, time)
    }
    return this
  }
  // A pitched layer. type sine | tri | saw | square; wobble: share of the pitch it shakes by, at 11 Hz.
  tone({ type = 'sine', f0, f1 = f0, amp = 1, time, attack = 0.003, at = 0, wobble = 0 }) {
    const d = this.data, start = Math.floor(at * RATE), end = Math.min(d.length, start + Math.ceil((attack + time * 1.4) * RATE))
    let phase = 0
    for (let i = start; i < end; i++) {
      const t = (i - start) / RATE
      const f = f0 * (f1 / f0) ** Math.min(1, t / time) * (1 + wobble * Math.sin(t * 69))
      phase = (phase + f / RATE) % 1
      const s = type === 'sine' ? Math.sin(phase * Math.PI * 2) : type === 'tri' ? 1 - 4 * Math.abs(phase - 0.5) : type === 'saw' ? phase * 2 - 1 : phase < 0.5 ? 0.8 : -0.8
      d[i] += s * amp * Clip.fall(t, attack, time)
    }
    return this
  }
  // Room: a few fading repeats.
  echo(delays, amp) {
    const d = this.data
    delays.forEach((s, k) => {
      const n = Math.floor(s * RATE), g = amp * 0.62 ** k
      for (let i = d.length - 1; i >= n; i--) d[i] += d[i - n] * g
    })
    return this
  }
  // Warmth: rounds off the peaks.
  drive(k) {
    const d = this.data, n = Math.tanh(k)
    for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * k) / n
    return this
  }
  // Loudest sample at `peak`, and a clean end.
  done(peak = 0.9) {
    const d = this.data
    let top = 1e-6
    for (let i = 0; i < d.length; i++) top = Math.max(top, Math.abs(d[i]))
    const out = Math.min(d.length, Math.floor(0.012 * RATE))
    for (let i = 0; i < d.length; i++) d[i] *= (peak / top) * Math.min(1, (d.length - 1 - i) / out)
    return d
  }
  // For loops: the end runs into the beginning.
  loop(peak = 0.8, blend = 0.25) {
    const n = Math.floor(blend * RATE), d = this.data, m = d.length - n
    const out = d.slice(0, m)
    for (let i = 0; i < n; i++) {
      const k = i / n
      out[i] = d[i] * Math.sqrt(k) + d[m + i] * Math.sqrt(1 - k)
    }
    let top = 1e-6
    for (const v of out) top = Math.max(top, Math.abs(v))
    for (let i = 0; i < m; i++) out[i] *= peak / top
    return out
  }
}
