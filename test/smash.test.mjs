import assert from 'node:assert'
import test from 'node:test'
import { PerspectiveCamera, Scene } from 'three'
import { createDebris } from '../src/render/debris.js'
import { createSmash } from '../src/render/smash.js'
import { BREAKS, BROKEN } from '../src/shared/breakables.js'
import { getMap, MAP_COUNT } from '../src/shared/maps.js'

globalThis.document ??= { hidden: false }
const names = (from) => new Set([...from.matchAll(/(?:fx|play)\.(\w+)\(/g)].map((m) => m[1]))

test('everything on every map breaks with a show, burns out, and is whole again', () => {
  for (let m = 0; m < MAP_COUNT; m++) {
    const map = { ...getMap(m) }
    const n = map.breakables.length
    Object.assign(map, { gone: new Uint8Array(n), since: new Float32Array(n).fill(-1), turned: new Float32Array(n) })
    const seen = {}
    const note = (name) => (...a) => { assert.ok(a.every((x) => typeof x !== 'number' || Number.isFinite(x)), name); seen[name] = (seen[name] ?? 0) + 1 }
    const spy = new Proxy({ density: 1 }, { get: (o, k) => o[k] ?? note(k) })
    const debris = createDebris(new Scene(), map, spy, spy, 260)
    const smash = createSmash(map, spy, spy, spy, debris, true, () => {})
    const camera = new PerspectiveCamera()
    const broken = new Map()
    smash.set(broken)
    for (let i = 0; i < n; i++) {
      smash.smash({ i, by: '', yaw: i }, i % 9 ? '' : 'b-nova')
      broken.set(String(i), BROKEN)
      smash.set(broken)
      smash.shoot(-600, 200, i * 9, 0.95, -0.31, 0)
      for (let k = 0; k < 6; k++) { smash.update(1 / 30, i / 5, camera); debris.update(1 / 30) }
    }
    for (let k = 0; k < 900; k++) { smash.update(1 / 15, 30, camera); debris.update(1 / 15) }
    assert.equal(debris.count, 0)
    assert.ok(seen.explosion > 60 && seen.dress > n, JSON.stringify(seen))
    broken.clear()
    smash.set(broken)
    for (let k = 0; k < 40; k++) smash.update(1 / 20, 90, camera)
    assert.ok(map.gone.every((g) => g === 0) && map.since.every((t) => t === -1))
    assert.equal(smash.busy, 0)
  }
})

test('who comes late sees the result, not the show', () => {
  const map = { ...getMap(0) }
  const n = map.breakables.length
  Object.assign(map, { gone: new Uint8Array(n), since: new Float32Array(n).fill(-1), turned: new Float32Array(n) })
  let bangs = 0
  const spy = new Proxy({ density: 1 }, { get: (o, k) => o[k] ?? (() => { if (k === 'explosion') bangs++ }) })
  const smash = createSmash(map, spy, spy, spy, createDebris(new Scene(), map, spy, spy, 20), true, () => {})
  smash.set(new Map([['0', BROKEN], ['5', BROKEN]]))
  for (let k = 0; k < 60; k++) smash.update(1 / 30, 1, new PerspectiveCamera())
  assert.equal(bangs, 0)
  assert.equal(map.gone[0], BROKEN)
})

test('every effect and sound that destruction asks for exists', async () => {
  const { readFile } = await import('node:fs/promises')
  const read = (f) => readFile(new URL(`../src/${f}`, import.meta.url), 'utf8')
  const code = (await Promise.all(['render/smash.js', 'render/debris.js', 'render/wreck.js', 'game.js'].map(read))).join('\n')
  const fx = await read('render/fx.js'), audio = await read('audio/audio.js')
  for (const k of names(code)) assert.ok(new RegExp(`\\n  ${k}(\\(|:)`).test(fx + audio), k)
  for (const k in BREAKS) assert.ok(BREAKS[k].cash > 0 && BREAKS[k].back >= 90, k)
})
