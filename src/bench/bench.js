// ?bench flies the benchmark instead of joining a server and shows the numbers at the end (also in
// window.__bench). ?bench=Low|Medium|High|Ultra picks the preset, &auto leaves automatic quality on.
import './bench.css'
import { CORAL_ISLES as MAP } from '../shared/map.js'
import { TICK_RATE } from '../shared/tuning.js'
import { createGpuTimer } from './gpuTimer.js'
import { createDriver, crowdPose, OTHERS, SCENES, SCENE_SECONDS, startState, toButtons } from './route.js'
import { summarize } from './stats.js'

const FLAG = { ALIVE: 1, FIRING: 2, BOOSTING: 4 }
const SKIP = 1 // s at the start of a scene that are not measured: the jump there is no normal frame
const WARM = 2.5 // s before the first scene
const NAMES = Array.from({ length: OTHERS }, (_, i) => `Bot ${i + 1}`)

export function createBench({ on, renderer, describe }) {
  const gpu = createGpuTimer(renderer.getContext())
  const rows = SCENES.map((s) => ({ name: s.name, frame: [], cpu: [], gpu: [], calls: 0, triangles: 0 }))
  const state = { tick: 0, pilots: new Map(), missiles: new Map(), broken: new Map() }
  let smashed = 0
  const me = {
    ack: 1e9, life: 0, alive: true, s: null, hp: 70, protect: 0, respawn: 0, missiles: 2, reload: 1, flare: 0,
    lock: '', lockT: 0, warn: 0, nemesis: '', cash: 1200, wings: [0, 0],
  }
  const input = {}
  let order = null
  let start = 0
  let index = -1
  let entered = 0
  let driver = null
  let step = 0
  let patched = -1
  let downs = 0
  let hidden = false
  let done = false
  let began = 0
  document.addEventListener('visibilitychange', () => (hidden ||= document.hidden))

  function pilot(id, i) {
    return { id, name: i < 0 ? 'You' : NAMES[i], bot: i >= 0, leader: '', base: (i + 1) % 5, paint: (i + 1) % 5, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, flags: FLAG.ALIVE, hp: 70, score: 0, kills: 0, deaths: 0, streak: 0, life: 0 }
  }
  state.pilots.set('bench', pilot('bench', -1))
  for (let i = 0; i < OTHERS; i++) state.pilots.set(`b${i}`, pilot(`b${i}`, i))
  for (let i = 0; i < 6; i++) state.missiles.set(`m${i}`, { owner: `b${i}`, target: '', x: 0, y: 0, z: 0, yaw: 0, pitch: 0 })

  function enter(i) {
    index = i
    step = downs = smashed = 0
    state.broken.clear()
    const scene = SCENES[i]
    driver = createDriver(scene)
    for (const p of state.pilots.values()) p.life++
    patch((performance.now() - start) / 1000)
    // Every scene starts as a new life: the jet and the camera jump there. ack is past every input,
    // so nothing of the last scene is replayed.
    on.me(Object.assign(me, { life: me.life + 1, ack: ++entered * 1e6, s: startState(scene), lock: scene.war ? 'b0' : '', lockT: scene.war ? 0.7 : 0 }))
  }

  // What a server would send, 20 times a second.
  function patch(t) {
    const scene = SCENES[Math.max(0, index)]
    const tick = Math.floor(t * TICK_RATE)
    state.tick = tick
    for (let i = 0; i < OTHERS; i++) {
      const p = state.pilots.get(`b${i}`)
      crowdPose(scene, i, t, p)
      p.hp = i % 4 === 0 ? 12 : i % 4 === 1 ? 30 : 70 // some burn, some trail smoke
      p.wounds = i % 4 === 0 ? 0b01111011 : i % 4 === 1 ? 0b00001110 : 0b00000001
      p.flags = FLAG.ALIVE | (scene.war && (tick + i * 7) % 60 < 25 ? FLAG.FIRING : 0) | (i % 3 === 0 ? FLAG.BOOSTING : 0)
    }
    let i = 0
    for (const m of state.missiles.values()) {
      crowdPose(scene, i++, t * 1.6, m)
      if (!scene.war) m.y = -500 // out of sight
    }
    on.patch(state)
  }

  function finish() {
    done = true
    const report = {
      ...describe(), ran: hidden ? 'INVALID: the page was hidden' : 'ok', gpuTimer: gpu.ok,
      scenes: rows.map((r) => ({ name: r.name, frames: r.frame.length, frame: summarize(r.frame), cpu: summarize(r.cpu), gpu: summarize(r.gpu), calls: r.calls, triangles: r.triangles })),
    }
    window.__bench = report
    show(report)
  }

  return {
    net: { id: 'bench', live: true, connect: () => on.status(''), send() {}, close() {} },
    // Called by game.js for every simulation step.
    drive(s, message) {
      if (!driver) return message
      driver(s, step++, input)
      return Object.assign(message, { aimYaw: input.aimYaw, aimPitch: input.aimPitch, throttle: input.throttle, roll: 0, buttons: toButtons(input) })
    },
    before(ms) {
      const now = performance.now()
      if (!start) {
        start = now
        enter(0)
      }
      began = now
      if (done) return
      const t = (now - start) / 1000
      const at = t - WARM
      const i = Math.floor(at / SCENE_SECONDS)
      if (i >= SCENES.length) return finish()
      if (at >= 0 && (i > index || (i === 0 && rows[0].began === undefined))) {
        rows[i].began = t
        enter(i)
      }
      const p = Math.floor(t * 20)
      if (p !== patched) {
        patched = p
        patch(t)
      }
      // One jet goes down every 0.8 s, and is back at once.
      if (SCENES[index].war && at - i * SCENE_SECONDS > (downs + 1) * 0.8) {
        const n = 1 + (downs++ % (OTHERS - 1))
        const v = state.pilots.get(`b${n}`)
        on.event('down', { id: `b${n}`, by: 'b0', byWing: false, weapon: 'missile', baseOf: '', points: 0, streak: 0, assists: [], x: v.x, y: v.y, z: v.z })
        v.life++
      }
      // And something on the ground breaks every 0.6 s, the closest first.
      if (SCENES[index].war && at - i * SCENE_SECONDS > (smashed + 1) * 0.6) {
        const [x, , z] = SCENES[index].start
        order ||= MAP.breakables.filter((b) => b.ship < 0).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
        const b = order[smashed++ % order.length]
        state.broken.set(String(b.index), 3)
        on.event('break', { i: b.index, by: '', yaw: smashed })
      }
      const row = at >= 0 && at - i * SCENE_SECONDS > SKIP ? rows[i] : null
      if (row) row.frame.push(ms)
      this.row = row
      gpu.begin(row)
    },
    row: null,
    after() {
      gpu.end()
      gpu.read((ms, row) => row?.gpu.push(ms))
      if (!this.row || done) return
      this.row.cpu.push(performance.now() - began)
      this.row.calls = Math.max(this.row.calls, renderer.info.render.calls)
      this.row.triangles = Math.max(this.row.triangles, renderer.info.render.triangles)
    },
  }
}

function show(report) {
  const el = (tag, parent, text) => {
    const e = document.createElement(tag)
    if (text !== undefined) e.textContent = text
    parent.append(e)
    return e
  }
  const box = el('div', document.body)
  box.className = 'bench'
  el('h2', box, 'Benchmark')
  if (report.ran !== 'ok') el('p', box, report.ran)
  el('p', box, `${report.preset}, ${report.pixels}, auto quality ${report.auto}`)
  el('p', box, report.gpu)
  const table = el('table', box)
  const head = el('tr', table)
  for (const t of ['Scene', 'fps', 'worst 1%', 'CPU ms', 'GPU ms', 'Draws', 'Triangles']) el('th', head, t)
  const n = (v) => (v === undefined ? '–' : v.toFixed(1))
  for (const s of report.scenes) {
    const r = el('tr', table)
    for (const t of [s.name, s.frame ? Math.round(1000 / s.frame.mean) : '–', s.frame ? Math.round(1000 / s.frame.worst1) : '–', n(s.cpu?.mean), n(s.gpu?.mean), s.calls, `${Math.round(s.triangles / 1000)}k`]) el('td', r, String(t))
  }
  const copy = el('button', box, 'Copy numbers')
  copy.addEventListener('click', () => {
    const text = JSON.stringify(report)
    // The clipboard needs https; over plain http show the text to copy by hand.
    const manual = () => (el('p', box, text), copy.remove())
    navigator.clipboard ? navigator.clipboard.writeText(text).then(() => (copy.textContent = 'Copied'), manual) : manual()
  })
  el('button', box, 'Run again').addEventListener('click', () => location.reload())
}
