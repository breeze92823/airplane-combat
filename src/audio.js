// All sound is synthesised here with Web Audio: no files to download or license.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

let ctx = null
let master = null
let sfx = null
let music = null
let volume = { master: 0.8, music: 0.6 }
let noise = null
let engine = null
let ear = { x: 0, y: 0, z: 0, rx: 1, rz: 0 } // listener position and its right-hand direction
let hits = 0
let lastHit = 0

export function setVolume(kind, v) {
  volume[kind] = clamp(v, 0, 1)
  if (!ctx) return
  master.gain.setTargetAtTime(volume.master ** 1.5, ctx.currentTime, 0.05)
  music.gain.setTargetAtTime(volume.music ** 1.5 * 0.5, ctx.currentTime, 0.05)
}

// Browsers only allow sound after a click, key or tap.
export function installAudio() {
  const unlock = () => {
    if (!ctx) start()
    if (ctx?.state === 'suspended') ctx.resume().catch(() => {})
  }
  for (const type of ['pointerdown', 'pointerup', 'keydown', 'touchend']) window.addEventListener(type, unlock, { passive: true })
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return
    if (document.hidden) ctx.suspend().catch(() => {})
    else ctx.resume().catch(() => {})
  })
}

function start() {
  const Ctx = window.AudioContext || window.webkitAudioContext
  if (!Ctx) return
  try {
    ctx = new Ctx()
  } catch {
    return
  }
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -14
  limiter.ratio.value = 8
  limiter.connect(ctx.destination)
  master = gain(0, limiter)
  sfx = gain(1, master)
  music = gain(0, master)
  setVolume('master', volume.master)
  setVolume('music', volume.music)
  noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const d = noise.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  engine = makeEngine()
  startMusic()
}

function gain(value, to) {
  const g = ctx.createGain()
  g.gain.value = value
  g.connect(to)
  return g
}
// A gain that jumps to `peak` and dies away over `time`, freeing itself afterwards.
function envelope(peak, time, to = sfx, attack = 0.004, at = ctx.currentTime) {
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + time)
  g.connect(to)
  return g
}
function tone(type, from, to, time, peak, out = sfx, at = ctx.currentTime, attack = 0.004) {
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(from, at)
  if (to !== from) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + time)
  o.connect(envelope(peak, time, out, attack, at))
  o.start(at)
  o.stop(at + time + attack + 0.05)
}
function hiss(filter, from, to, time, peak, out = sfx, at = ctx.currentTime, attack = 0.004, Q = 0.8) {
  const s = ctx.createBufferSource()
  s.buffer = noise
  s.loop = true
  const f = ctx.createBiquadFilter()
  f.type = filter
  f.Q.value = Q
  f.frequency.setValueAtTime(from, at)
  f.frequency.exponentialRampToValueAtTime(Math.max(30, to), at + time)
  s.connect(f).connect(envelope(peak, time, out, attack, at))
  s.start(at, Math.random())
  s.stop(at + time + attack + 0.05)
}

// Volume and side for a sound at a place. Returns null when it is too far to hear.
function place(x, y, z, reach) {
  const dx = x - ear.x
  const dz = z - ear.z
  const d = Math.hypot(dx, y - ear.y, dz)
  if (d > reach * 5) return null
  const g = gain(1 / (1 + (d / reach) ** 2), sfx)
  if (!ctx.createStereoPanner) return g
  const p = ctx.createStereoPanner()
  p.pan.value = clamp(((dx * ear.rx + dz * ear.rz) / (d || 1)) * 0.8, -1, 1)
  p.connect(g)
  return p
}

function makeEngine() {
  const out = gain(0, sfx)
  const rumble = ctx.createBufferSource()
  rumble.buffer = noise
  rumble.loop = true
  const low = ctx.createBiquadFilter()
  low.type = 'lowpass'
  low.frequency.value = 400
  rumble.connect(low).connect(gain(0.55, out))
  const whine = ctx.createOscillator()
  whine.type = 'sawtooth'
  const band = ctx.createBiquadFilter()
  band.type = 'bandpass'
  band.Q.value = 3
  whine.connect(band).connect(gain(0.1, out))
  const sub = ctx.createOscillator()
  sub.type = 'triangle'
  sub.connect(gain(0.3, out))
  for (const n of [rumble, whine, sub]) n.start()
  return { out, low, whine, band, sub }
}

// Once per frame. flight: { speed, boosting } or null when there is no jet.
export function updateAudio(camera, flight, intensity) {
  if (!ctx) return
  const e = camera.matrixWorld.elements
  ear.x = camera.position.x
  ear.y = camera.position.y
  ear.z = camera.position.z
  ear.rx = e[0]
  ear.rz = e[2]
  const t = ctx.currentTime
  const k = flight ? clamp((flight.speed - 60) / 140, 0, 1) : 0
  engine.out.gain.setTargetAtTime(flight ? 0.11 + k * 0.1 + (flight.boosting ? 0.07 : 0) : 0, t, 0.12)
  engine.low.frequency.setTargetAtTime(260 + k * 1500, t, 0.1)
  engine.whine.frequency.setTargetAtTime(150 + k * 330, t, 0.1)
  engine.band.frequency.setTargetAtTime(500 + k * 1500, t, 0.1)
  engine.sub.frequency.setTargetAtTime(46 + k * 44, t, 0.1)
  tension += (intensity - tension) * 0.02
}

const guard = (fn) => (...a) => {
  if (ctx && ctx.state === 'running') fn(...a)
}

export const play = {
  gun: guard(() => {
    hiss('bandpass', 1900, 500, 0.07, 0.2)
    tone('square', 210, 70, 0.06, 0.07)
  }),
  gunAt: guard((x, y, z) => {
    const p = place(x, y, z, 130)
    if (p) hiss('bandpass', 1300, 400, 0.08, 0.22, p)
  }),
  // Base guns: deeper than a jet's, heard from further off.
  flak: guard((x, y, z) => {
    const p = place(x, y, z, 260)
    if (!p) return
    hiss('lowpass', 1100, 160, 0.13, 0.4, p)
    tone('square', 130, 48, 0.09, 0.14, p)
  }),
  // Each hit in a row ticks a little higher.
  hit: guard(() => {
    const now = ctx.currentTime
    hits = now - lastHit < 0.8 ? Math.min(hits + 1, 14) : 0
    lastHit = now
    tone('triangle', 720 * 2 ** (hits / 12), 720 * 2 ** (hits / 12), 0.06, 0.26)
  }),
  takedown: guard(() => {
    const t = ctx.currentTime
    for (const [i, f] of [[0, 880], [1, 1318.5], [2, 1760]]) tone('sine', f, f, 0.5, 0.26, sfx, t + i * 0.055)
    hiss('highpass', 5000, 9000, 0.25, 0.05)
  }),
  streak: guard((n) => {
    const t = ctx.currentTime
    ;[523.3, 659.3, 784, 1046.5, 1318.5].slice(0, n >= 8 ? 5 : 4).forEach((f, i) => tone('square', f, f, 0.18, 0.09, sfx, t + 0.12 + i * 0.08))
  }),
  bonus: guard(() => {
    tone('sine', 990, 990, 0.12, 0.16)
    tone('sine', 1485, 1485, 0.2, 0.13, sfx, ctx.currentTime + 0.07)
  }),
  // Money: two coins.
  cash: guard(() => {
    const t = ctx.currentTime + 0.16
    tone('triangle', 1568, 1568, 0.07, 0.13, sfx, t)
    tone('triangle', 2093, 2093, 0.22, 0.13, sfx, t + 0.07)
  }),
  step: guard(() => hiss('lowpass', 700, 180, 0.06, 0.12)),
  hurt: guard(() => {
    hiss('lowpass', 900, 200, 0.14, 0.4)
    tone('square', 120, 60, 0.1, 0.12)
  }),
  explosion: guard((x, y, z, size = 1) => {
    const p = place(x, y, z, 330 * size)
    if (!p) return
    hiss('lowpass', 1500, 60, 1.1 * size, 0.95, p, ctx.currentTime, 0.008)
    tone('sine', 110, 28, 0.7 * size, 0.7, p)
  }),
  missile: guard(() => {
    hiss('bandpass', 500, 2600, 0.65, 0.4, sfx, ctx.currentTime, 0.03)
    tone('sawtooth', 90, 260, 0.45, 0.06)
  }),
  missileAt: guard((x, y, z) => {
    const p = place(x, y, z, 200)
    if (p) hiss('bandpass', 500, 2200, 0.6, 0.4, p, ctx.currentTime, 0.03)
  }),
  // A balloon, a crate, startled birds, the volcano.
  pop: guard((x, y, z) => {
    const p = place(x, y, z, 300)
    if (!p) return
    hiss('bandpass', 2600, 500, 0.12, 0.9, p)
    tone('sine', 520, 130, 0.16, 0.5, p)
  }),
  crack: guard((x, y, z) => {
    const p = place(x, y, z, 260)
    if (p) hiss('bandpass', 900, 260, 0.22, 0.9, p, ctx.currentTime, 0.004, 1.4)
  }),
  birds: guard((x, y, z) => {
    const p = place(x, y, z, 140)
    if (p) for (let i = 0; i < 5; i++) tone('sine', 2300 + Math.random() * 900, 1500 + Math.random() * 500, 0.11, 0.16, p, ctx.currentTime + i * 0.09 + Math.random() * 0.05)
  }),
  rumble: guard((x, y, z) => {
    const p = place(x, y, z, 700)
    if (p) hiss('lowpass', 130, 50, 1.4, 1, p, ctx.currentTime, 0.3)
  }),
  denied: guard(() => tone('square', 170, 130, 0.1, 0.07)),
  flare: guard(() => {
    for (let i = 0; i < 4; i++) hiss('highpass', 2500, 900, 0.16, 0.17, sfx, ctx.currentTime + i * 0.07)
  }),
  boost: guard(() => hiss('bandpass', 260, 1500, 0.5, 0.36, sfx, ctx.currentTime, 0.06)),
  roll: guard(() => hiss('bandpass', 420, 1500, 0.4, 0.28, sfx, ctx.currentTime, 0.12, 1.6)),
  whoosh: guard(() => hiss('bandpass', 1900, 260, 0.5, 0.6, sfx, ctx.currentTime, 0.09, 1.3)),
  overheat: guard(() => hiss('highpass', 3500, 1200, 0.7, 0.16)),
  lock: guard((k) => tone('square', k >= 1 ? 1250 : 820, k >= 1 ? 1250 : 820, 0.045, 0.055)),
  warning: guard((missile) => {
    if (missile) {
      tone('square', 1080, 1080, 0.07, 0.12)
      tone('square', 760, 760, 0.07, 0.12, sfx, ctx.currentTime + 0.085)
    } else tone('triangle', 560, 560, 0.09, 0.1)
  }),
  spawn: guard(() => {
    hiss('bandpass', 200, 1900, 0.9, 0.36, sfx, ctx.currentTime, 0.2)
    tone('triangle', 392, 784, 0.35, 0.12)
  }),
}

// --- Music: one loop with a calm layer, and a combat layer that fades in while fighting --------
let tension = 0 // 0 calm .. 1 fighting
const BPM = 116
const CHORDS = [[45, 60, 64, 69], [41, 60, 65, 69], [48, 60, 64, 67], [43, 59, 62, 67]] // Am F C G
const hz = (n) => 440 * 2 ** ((n - 69) / 12)

function startMusic() {
  const calm = gain(0.9, music)
  const fight = gain(0, music)
  const beat = 60 / BPM / 4 // a sixteenth
  let step = 0
  let next = ctx.currentTime + 0.1
  setInterval(() => {
    if (ctx.state !== 'running') return
    if (next < ctx.currentTime - 0.3) next = ctx.currentTime + 0.05 // back from a pause
    fight.gain.setTargetAtTime(clamp(tension * 1.2, 0, 1), ctx.currentTime, 0.4)
    for (; next < ctx.currentTime + 0.25; next += beat, step++) {
      const bar = Math.floor(step / 16)
      const s = step % 16
      const chord = CHORDS[bar % 4]
      if (s === 0) for (const n of chord.slice(1)) tone('triangle', hz(n), hz(n), beat * 15, 0.1, calm, next, 0.15)
      if (s % 8 === 0 || s === 6) tone('sine', hz(chord[0]), hz(chord[0]), beat * 4, 0.3, calm, next, 0.01)
      if ([2, 5, 8, 11, 14].includes(s)) {
        const n = chord[1 + ((step * 7 + bar) % 3)] + 12
        tone('sine', hz(n), hz(n), beat * 3, 0.09, calm, next, 0.01)
      }
      if (tension < 0.04) continue
      if (s % 4 === 0) tone('sine', 150, 45, 0.16, 0.6, fight, next)
      if (s % 8 === 4) hiss('bandpass', 1900, 1200, 0.13, 0.34, fight, next)
      hiss('highpass', 7500, 7500, s % 4 === 2 ? 0.07 : 0.025, 0.1, fight, next)
      tone('sawtooth', hz(chord[0] - (s % 4 === 2 ? 0 : 12)), hz(chord[0] - (s % 4 === 2 ? 0 : 12)), beat * 0.8, 0.13, fight, next)
      if (bar % 2 && s % 2 === 0) tone('square', hz(chord[1 + ((s / 2) % 3)] + 12), hz(chord[1 + ((s / 2) % 3)] + 12), beat, 0.045, fight, next)
    }
  }, 60)
}
