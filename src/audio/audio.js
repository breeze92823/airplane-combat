// All sound is made here: samples are worked out once (bank.js), then played on a fixed set of voices
// (voices.js), so a big fight costs no more than a small one and stays clear. No files to download.
import { mulberry32 } from '../shared/math.js'
import { DRUMS, LOOPS, SOUNDS } from './bank.js'
import { RATE } from './clip.js'
import { Voices } from './voices.js'

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
const VOICES = COARSE ? 16 : 32
const FLYBYS = 3 // other jets whose engines are heard

let ctx = null
let early = null // opened while loading, asleep until the first input
let master = null
let last = null // what the speakers get
let busy = null // everything that steps back for important sounds
let front = null // alarms and your own hits: never ducked
let music = null
let duckMusic = null
let volume = { master: 0.8, music: 0.6 }
let engine = null
let beds = null // the loops
let voices = null
let ear = { x: 0, y: 0, z: 0, rx: 1, rz: 0 } // listener position and its right-hand direction
let hits = 0
let lastHit = 0
let ducked = 0 // until when

// --- Samples: made in small portions while the browser has time, or at once when needed ---------
const rand = mulberry32(99)
const made = {} // name -> [Float32Array]
const buffers = {} // name -> [AudioBuffer]
const jobs = []
for (const [name, s] of Object.entries(SOUNDS)) for (let n = 0; n < (s.takes ?? 1); n++) jobs.push([name, n, () => s.make(rand, n)])
for (const [name, f] of [...Object.entries(LOOPS), ...Object.entries(DRUMS)]) jobs.push([name, 0, () => f(rand)])
function make(job) {
  const [name, n, f] = job
  ;(made[name] ||= [])[n] ||= f()
}
export function prepareSounds() {
  const portion = () => {
    const until = performance.now() + 6
    while (jobs.length && performance.now() < until) make(jobs.shift())
    if (jobs.length) setTimeout(portion, 20)
  }
  portion()
}
function buffer(name, n = 0) {
  const list = (buffers[name] ||= [])
  if (list[n]) return list[n]
  if (!made[name]?.[n]) {
    const i = jobs.findIndex((j) => j[0] === name && j[1] === n)
    make(jobs.splice(i, 1)[0])
  }
  const data = made[name][n]
  const b = ctx.createBuffer(1, data.length, RATE)
  b.copyToChannel(data, 0)
  made[name][n] = [] // the buffer has it now
  return (list[n] = b)
}

export function setVolume(kind, v) {
  volume[kind] = clamp(v, 0, 1)
  if (!ctx) return
  master.gain.setTargetAtTime(volume.master ** 1.5, ctx.currentTime, 0.05)
  music.gain.setTargetAtTime(volume.music ** 1.5 * 0.5, ctx.currentTime, 0.05)
}

// An ad has the speakers.
let silenced = false
export function silence(on) {
  silenced = on
  if (!ctx) return
  if (on) ctx.suspend().catch(() => {})
  else if (!document.hidden) ctx.resume().catch(() => {})
}

// Browsers only allow sound after a click, key or tap.
// Opening the speakers can take over 0.1 s: done while loading, not at the first click in the game.
function open() {
  const Ctx = window.AudioContext || window.webkitAudioContext
  try {
    return Ctx ? new Ctx({ latencyHint: 'interactive' }) : null
  } catch {
    return null
  }
}
export function installAudio() {
  prepareSounds()
  early = open()
  const unlock = () => {
    if (!ctx) start()
    if (ctx?.state === 'suspended' && !document.hidden && !silenced) ctx.resume().catch(() => {})
  }
  for (const type of ['pointerdown', 'pointerup', 'keydown', 'touchend']) window.addEventListener(type, unlock, { passive: true })
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return
    if (document.hidden) ctx.suspend().catch(() => {})
    else if (!silenced) ctx.resume().catch(() => {})
  })
}

function start() {
  ctx = early ?? open()
  if (!ctx) return
  // Glue first, then a ceiling nothing gets through.
  const ceiling = ctx.createDynamicsCompressor()
  Object.assign(ceiling.threshold, { value: -3 })
  ceiling.knee.value = 0
  ceiling.ratio.value = 20
  ceiling.attack.value = 0.001
  ceiling.release.value = 0.09
  ceiling.connect(ctx.destination)
  last = ceiling
  const glue = ctx.createDynamicsCompressor()
  glue.threshold.value = -18
  glue.knee.value = 14
  glue.ratio.value = 3
  glue.attack.value = 0.006
  glue.release.value = 0.2
  glue.connect(gain(0.8, ceiling))
  master = gain(0, glue)
  busy = gain(1, master)
  front = gain(1, master)
  duckMusic = gain(1, master)
  music = gain(0, duckMusic)
  setVolume('master', volume.master)
  setVolume('music', volume.music)
  voices = new Voices(VOICES, SOUNDS)
  // Every voice keeps its filter, gain and side for good; only the sample player is new each time.
  for (const v of voices.list) {
    v.gain = ctx.createGain()
    v.gain.gain.value = 0
    v.filter = ctx.createBiquadFilter()
    v.filter.type = 'lowpass'
    v.filter.frequency.value = 18000
    v.pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain()
    v.filter.connect(v.gain).connect(v.pan)
    v.player = null
    v.bus = null
  }
  engine = makeEngine()
  const loop = (name) => {
    const s = ctx.createBufferSource()
    s.buffer = buffer(name)
    s.loop = true
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = 16000
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain()
    const g = gain(0, busy)
    s.connect(f).connect(pan).connect(g)
    s.start(0, Math.random() * s.buffer.duration)
    return { s, f, pan, g }
  }
  beds = { burner: loop('burner'), wind: loop('wind'), rattle: loop('rattle'), sea: loop('sea'), jungle: loop('jungle'), jets: Array.from({ length: FLYBYS }, () => ({ ...loop('jet'), of: null })) }
  startMusic()
}

function gain(value, to) {
  const g = ctx.createGain()
  g.gain.value = value
  g.connect(to)
  return g
}

// Plays a sound. at: { x, y, z } in the world, else it is yours. rate: pitch.
function cast(name, at = null, k = 1, rate = 1, take = -1) {
  if (!ctx || ctx.state !== 'running') return
  const s = SOUNDS[name]
  const now = ctx.currentTime
  let vol = s.vol * k, pan = 0, clear = 18000, late = 0
  if (at) {
    const dx = at.x - ear.x, dy = at.y - ear.y, dz = at.z - ear.z
    const d = Math.hypot(dx, dy, dz)
    vol /= 1 + (d / s.reach) ** 2
    pan = clamp(((dx * ear.rx + dz * ear.rz) / (d || 1)) * 0.8, -1, 1)
    clear = clamp(17000 * Math.exp(-d / (s.reach * 1.9)), 380, 17000) // air swallows the high notes
    if (s.late) late = Math.min(0.55, d / 1100) // far blasts are heard after they are seen
  }
  const n = take >= 0 ? take : Math.floor(Math.random() * (s.takes ?? 1))
  const b = buffer(name, n)
  const pitch = rate * (s.takes > 1 ? 0.96 + Math.random() * 0.08 : 1)
  const got = voices.ask(name, now, late + b.duration / pitch, vol)
  if (!got) return
  if (got.merge) {
    // One bigger blast instead of a wall of them.
    const v = got.merge
    v.volume = Math.min(1.1, Math.hypot(v.volume, vol * 0.7))
    v.gain.gain.setTargetAtTime(v.volume, now, 0.02)
    return
  }
  const v = got.voice
  let from = now
  if (got.steal && v.player) {
    // A very short fade, so taking over a voice never clicks.
    v.gain.gain.cancelScheduledValues(now)
    v.gain.gain.setTargetAtTime(0, now, 0.003)
    v.player.stop(now + 0.014)
    from = now + 0.015
  }
  const player = ctx.createBufferSource()
  player.buffer = b
  player.playbackRate.value = pitch
  player.connect(v.filter)
  v.gain.gain.setValueAtTime(vol, from)
  v.filter.frequency.setValueAtTime(clear, from)
  if (v.pan.pan) v.pan.pan.setValueAtTime(pan, from)
  const bus = s.pri >= 4 ? front : busy
  if (v.bus !== bus) {
    if (v.bus) v.pan.disconnect()
    v.pan.connect((v.bus = bus))
  }
  player.start(from + late)
  player.onended = () => {
    player.disconnect()
    if (v.player === player) v.player = null
  }
  v.player = player
  if (s.duck && (!at || vol > 0.3)) duck(s.duck[0], s.duck[1])
}
// Everything less important steps back to `level` for `time` s.
function duck(level, time) {
  const now = ctx.currentTime
  if (now + time < ducked) return
  ducked = now + time
  for (const [g, l] of [[busy.gain, level], [duckMusic.gain, 0.35 + level * 0.65]]) {
    g.cancelScheduledValues(now)
    g.setTargetAtTime(l, now, 0.012)
    g.setTargetAtTime(1, now + time, 0.16)
  }
}
// For the music only: its notes run on their own.
function tone(type, from, to, time, peak, out, at, attack = 0.004) {
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(from, at)
  if (to !== from) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + time)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + time)
  o.connect(g).connect(out)
  o.start(at)
  o.stop(at + time + attack + 0.05)
  o.onended = () => g.disconnect()
}
const drumGains = {}
function drum(name, level, out, at) {
  const s = ctx.createBufferSource()
  s.buffer = buffer(name)
  s.connect((drumGains[`${name}${level}`] ||= gain(level, out)))
  s.start(at)
}

function makeEngine() {
  const out = gain(0, busy)
  const low = ctx.createBiquadFilter()
  low.type = 'lowpass'
  low.frequency.value = 400
  const rumble = ctx.createBufferSource()
  rumble.buffer = buffer('jet')
  rumble.loop = true
  rumble.connect(low).connect(gain(0.8, out))
  const whine = ctx.createOscillator()
  whine.type = 'sawtooth'
  const band = ctx.createBiquadFilter()
  band.type = 'bandpass'
  band.Q.value = 3
  whine.connect(band).connect(gain(0.09, out))
  const sub = ctx.createOscillator()
  sub.type = 'triangle'
  sub.connect(gain(0.3, out))
  for (const n of [rumble, whine, sub]) n.start()
  return { out, low, whine, band, sub }
}

// Once per frame. flight: { speed, boosting, pull (0..1, how hard it turns), rough (0..1, how hurt) } or null without a jet.
// self: the own pose, not heard among `jets`.
// place: { height: m above the ground, land: is that ground dry }. jets: the other jets' poses.
export function updateAudio(camera, flight, intensity, place, jets = [], self = null) {
  if (!ctx || ctx.state !== 'running') return
  const e = camera.matrixWorld.elements
  ear.x = camera.position.x
  ear.y = camera.position.y
  ear.z = camera.position.z
  ear.rx = e[0]
  ear.rz = e[2]
  const t = ctx.currentTime
  const set = (param, value, ease = 0.1) => param.setTargetAtTime(value, t, ease)
  const k = flight ? clamp((flight.speed - 60) / 140, 0, 1) : 0
  const moving = flight ? clamp(flight.speed / 60, 0.35, 1) : 0
  // rough 0..1: hurt engines choke and drop in pitch, plates rattle.
  const rough = flight?.rough ?? 0
  const choke = rough > 0 && Math.sin(t * 23) * Math.sin(t * 7.3 + 1) > 0.55 - rough * 0.45 ? rough : 0
  set(engine.out.gain, flight ? (0.12 + k * 0.1) * moving * (1 - choke * 0.75) : 0, choke || rough ? 0.02 : 0.12)
  set(beds.rattle.g.gain, flight ? rough * rough * (0.1 + k * 0.12) : 0, 0.15)
  set(engine.low.frequency, 260 + k * 1500)
  set(engine.whine.frequency, (150 + k * 330) * (1 - choke * 0.3), rough ? 0.03 : 0.1)
  set(engine.band.frequency, 500 + k * 1500)
  set(engine.sub.frequency, 46 + k * 44)
  set(beds.burner.g.gain, flight?.boosting ? 0.2 : 0, flight?.boosting ? 0.08 : 0.25)
  set(beds.burner.s.playbackRate, 0.85 + k * 0.4)
  set(beds.wind.g.gain, flight ? k * k * 0.07 + (flight.pull ?? 0) * 0.1 : 0.012, 0.15)
  set(beds.wind.s.playbackRate, 0.75 + k * 0.45 + (flight?.pull ?? 0) * 0.15)
  const low = place ? clamp(1 - place.height / 130, 0, 1) : 0
  set(beds.sea.g.gain, place && !place.land ? low * low * 0.16 : low * 0.03, 0.5)
  set(beds.jungle.g.gain, place?.land ? low * low * 0.15 : 0, 0.5)

  // Engines of the nearest jets, with the change of pitch as they pass.
  near.length = 0
  for (const j of jets) {
    if (j === self) continue
    const d = Math.hypot(j.x - ear.x, j.y - ear.y, j.z - ear.z)
    if (d < 420 && j.speed > 5) near.push(j)
    j.earshot = d
  }
  near.sort((a, b) => a.earshot - b.earshot)
  near.length = Math.min(near.length, FLYBYS)
  for (const b of beds.jets) if (b.of && !near.includes(b.of)) b.of = null
  for (const j of near) if (!beds.jets.some((b) => b.of === j)) { const free = beds.jets.find((b) => !b.of); if (free) free.of = j }
  for (const b of beds.jets) {
    const j = b.of
    if (!j) {
      set(b.g.gain, 0, 0.12)
      continue
    }
    const dx = j.x - ear.x, dy = j.y - ear.y, dz = j.z - ear.z, d = j.earshot || 1
    const c = Math.cos(j.pitch) * j.speed
    const away = (dx * -Math.sin(j.yaw) * c + dy * Math.sin(j.pitch) * j.speed + dz * -Math.cos(j.yaw) * c) / d // m/s
    const own = flight ? (flight.vx * dx + flight.vy * dy + flight.vz * dz) / d : 0
    set(b.s.playbackRate, clamp(1.15 * (340 / (340 + clamp(away - own, -230, 260) * 0.75)), 0.55, 2.4), 0.05)
    set(b.g.gain, 0.42 / (1 + (d / 75) ** 2), 0.06)
    set(b.f.frequency, clamp(15000 * Math.exp(-d / 170), 500, 15000), 0.08)
    if (b.pan.pan) set(b.pan.pan, clamp(((dx * ear.rx + dz * ear.rz) / d) * 0.85, -1, 1), 0.05)
  }
  tension += (intensity - tension) * 0.02
}
const near = []

const world = {}
const at = (x, y, z) => Object.assign(world, { x, y, z })
export const play = {
  gun: () => cast('gun'),
  gunAt: (x, y, z) => cast('gunAt', at(x, y, z)),
  flak: (x, y, z) => cast('flak', at(x, y, z)),
  // Each hit in a row ticks a little higher.
  hit() {
    if (!ctx) return
    const now = ctx.currentTime
    hits = now - lastHit < 0.8 ? Math.min(hits + 1, 14) : 0
    lastHit = now
    cast('hit', null, 1, 2 ** (hits / 12))
  },
  takedown: () => cast('takedown'),
  streak: (n) => cast('streak', null, 1, 1, n >= 8 ? 1 : 0),
  bonus: () => cast('bonus'),
  cash: () => cast('cash'),
  hurt: () => cast('hurt'),
  hurtBig: () => cast('hurtBig'),
  critical: () => cast('critical'),
  mend: (x, y, z, near) => cast('mend', null, near),
  clank: (x, y, z) => cast('clank', at(x, y, z)),
  explosion: (x, y, z, size = 1) => cast(size < 0.9 ? 'boom' : 'explosion', at(x, y, z), 0.7 + size * 0.3),
  missile: () => cast('missile'),
  missileAt: (x, y, z) => cast('missileAt', at(x, y, z)),
  denied: () => cast('denied'),
  flare: () => cast('flare'),
  boost: () => cast('boost'),
  sonic: () => cast('sonic'),
  roll: () => cast('roll'),
  whoosh: () => cast('whoosh'),
  overheat: () => cast('overheat'),
  lock: (k) => cast('lock', null, 1, k >= 1 ? 1.52 : 1),
  warning: (missile) => cast(missile ? 'warnMissile' : 'warnLock'),
  spawn: () => cast('spawn'),
  step: () => cast('step'),
  pop: (x, y, z) => cast('pop', at(x, y, z)),
  crack: (x, y, z) => cast('crack', at(x, y, z)),
  birds: (x, y, z) => cast('birds', at(x, y, z)),
  rumble: (x, y, z) => cast('rumble', at(x, y, z)),
  shatter: (x, y, z) => cast('shatter', at(x, y, z)),
  crumble: (x, y, z) => cast('crumble', at(x, y, z)),
  groan: (x, y, z) => cast('groan', at(x, y, z)),
  clatter: (x, y, z) => cast('clatter', at(x, y, z)),
  impact: (mat, x, y, z) => cast(mat === 'metal' ? 'clank' : 'tick', at(x, y, z), 0.6),
  combo: (n) => cast('combo', null, 1, 2 ** (Math.min(n, 14) / 12)),
  tear: (x, y, z) => cast('tear', at(x, y, z)),
  sputter: (x, y, z) => cast('sputter', at(x, y, z)),
  falling: (x, y, z) => cast('falling', at(x, y, z)),
  crunch: (x, y, z) => cast('crunch', at(x, y, z)),
  clang: (x, y, z) => cast('clang', at(x, y, z)),
  splash: (x, y, z, k) => cast('splash', at(x, y, z), k, k < 0.7 ? 1.25 : 1),
}

// Dev only: what comes out of the speakers. Returns { peak(), busy() }.
export function meter() {
  if (!ctx) return null
  const a = ctx.createAnalyser()
  a.fftSize = 2048
  last.connect(a)
  const d = new Float32Array(2048)
  return { state: () => ctx.state, busy: () => voices.busy(ctx.currentTime), of: () => voices.list.length, peak() { a.getFloatTimeDomainData(d); return d.reduce((m, x) => Math.max(m, Math.abs(x)), 0) } }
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
      if (s % 4 === 0) drum('kick', 0.6, fight, next)
      if (s % 8 === 4) drum('snare', 0.3, fight, next)
      drum('hat', s % 4 === 2 ? 0.12 : 0.05, fight, next)
      tone('sawtooth', hz(chord[0] - (s % 4 === 2 ? 0 : 12)), hz(chord[0] - (s % 4 === 2 ? 0 : 12)), beat * 0.8, 0.13, fight, next)
      if (bar % 2 && s % 2 === 0) tone('square', hz(chord[1 + ((s / 2) % 3)] + 12), hz(chord[1 + ((s / 2) % 3)] + 12), beat, 0.045, fight, next)
    }
  }, 60)
}
