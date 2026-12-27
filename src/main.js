// Boot: Bloxity SDK -> renderer -> sky and map -> connection -> loop. The SDK is optional everywhere.
import { Mesh, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, WebGLRenderer } from 'three'
import * as bloxity from './bloxity.js'
import { CHASE, COARSE_POINTER, GRAPHICS_PRESETS, graphicsPreset, SKY, VIEW } from './config.js'
import { install as installInput, inputState, press, requestLock, setSensitivity } from './input.js'
import { installTouch } from './touch.js'
import { installAudio, meter, play, setVolume, silence } from './audio/audio.js'
import { createLighting } from './lighting.js'
import { createPostFx } from './postfx.js'
import { createGovernor, qualityLevels } from './quality.js'
import { createMapView } from './render/map.js'
import { Fx } from './render/fx.js'
import { JetView, missileGeometry, missileMaterial } from './render/jet.js'
import { setJetEnvironment } from './render/jetMaterial.js'
import { createSunGlow } from './render/sunGlow.js'
import { createShadows } from './render/shadows.js'
import { loadOwnPilot } from './render/pilot.js'
import { createHud } from './hud.js'
import { createHangar } from './hangar.js'
import { takePicture } from './render/jetPictures.js'
import { createGame } from './game.js'
import { createWrecks } from './render/wreck.js'
import { createNet, LAG } from './net/net.js'
import { getMap } from './shared/maps.js'
import { useMood } from './moods.js'
import { createWeather } from './render/weather.js'
import { WALK } from './deck/config.js'

bloxity.init()

// ?bench: see bench/bench.js. Loaded only then.
const query = new URLSearchParams(location.search)
const benchModule = query.has('bench') ? await import('./bench/bench.js') : null
const chosen = () => (benchModule && GRAPHICS_PRESETS[query.get('bench')] ? query.get('bench') : bloxity.settings.graphics_quality)
const autoQuality = !benchModule || query.has('auto')

let preset = graphicsPreset(chosen())
const renderer = new WebGLRenderer({ antialias: preset.antialias, powerPreference: 'high-performance' })
renderer.outputColorSpace = SRGBColorSpace
renderer.toneMapping = NeutralToneMapping // keeps the toy colours saturated
renderer.toneMappingExposure = SKY.exposure
renderer.shadowMap.enabled = true // the light decides: lighting.setShadows
renderer.shadowMap.type = PCFShadowMap
document.body.append(renderer.domElement)

const scene = new Scene()
const camera = new PerspectiveCamera(CHASE.fov, 1, VIEW.near, VIEW.far)
// The map everybody holds on to: a new round puts the next one's contents into it.
const map = { ...getMap(0) }
let mood = useMood(map.id)
const lighting = createLighting(scene, renderer)
const postfx = createPostFx(renderer, scene, camera, lighting.sun)
setJetEnvironment(lighting.environment)
let mapView = createMapView(scene, map, renderer, lighting.sun, !COARSE_POINTER, postfx.last, mood)
postfx.setClouds(mapView.clouds)
const sunGlow = createSunGlow(scene, lighting.sun)
const shadows = createShadows(scene, map, lighting.sun)
const weather = createWeather(scene, COARSE_POINTER ? 500 : 1400)
const fx = new Fx(scene, COARSE_POINTER ? 1100 : 3200, lighting.sun)

let game = null
installInput(renderer.domElement, { showMenu: bloxity.showMenu })
installAudio()
const touchUi = installTouch(renderer.domElement)
const hud = createHud({
  onScoreTap: () => game.toggleBoard(),
  onAction(kind, e) {
    press[kind]()
    if (e.pointerType === 'mouse') requestLock()
  },
})

function resize() {
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  postfx.setSize(innerWidth, innerHeight)
}
window.addEventListener('resize', resize)

// The chosen preset, lowered by automatic quality when this device cannot keep up.
let levels = []
let governor = null
let built = '' // what the post effects were last built for
function applyQuality() {
  const level = levels[governor.level]
  preset = level.preset
  fx.density = preset.particles
  lighting.setShadows(preset.shadows)
  sunGlow.mesh.visible = !preset.bloom
  renderer.setPixelRatio(level.dpr)
  const need = `${preset.bloom} ${preset.antialias}`
  if (need !== built) postfx.configure(preset)
  built = need
  resize()
}

function applySetting(key, value) {
  if (key === 'master_volume') setVolume('master', value / 100)
  else if (key === 'music_volume') setVolume('music', value / 100)
  else if (key === 'camera_sensitivity') setSensitivity(value)
  else if (key === 'show_fps') hud.fps(value ? '…' : '')
  else if (key === 'graphics_quality') {
    levels = qualityLevels(chosen(), devicePixelRatio)
    governor = createGovernor(levels.length)
    applyQuality()
  }
}
for (const key of Object.keys(bloxity.settings)) applySetting(key, bloxity.settings[key])
bloxity.onSetting(applySetting)
bloxity.triggerSettings()

// The next map: built while everybody is parked at the start of a round. Takes a moment.
let mapIndex = 0
let knobs = {} // what a Bloxity event has changed (the server's events.ts)
function switchMap(index) {
  if (index === mapIndex || benchModule) return
  mapIndex = index
  hud.status(`Flying to ${getMap(index).name}…`)
  setTimeout(() => {
    if (mapIndex !== index) return
    Object.assign(map, getMap(index))
    mood = useMood(map.id, knobs)
    mapView.dispose()
    mapView = createMapView(scene, map, renderer, lighting.sun, !COARSE_POINTER, postfx.last, mood)
    postfx.setClouds(mapView.clouds)
    repaint()
    game.useMap(mapView, index)
    built = ''
    applyQuality()
    hud.status('')
  }, 60)
}
function repaint() {
  setJetEnvironment(lighting.repaint())
  postfx.setSun()
  weather.set(mood.weather)
}
// The sky, the light and the weather of an event at once; sea and land with the next map.
function useKnobs(next) {
  const { skyColor, fogColor, fogDensity, lightTint, lightIntensity, weather: falls, timeOfDay } = next
  const look = JSON.stringify([skyColor, fogColor, fogDensity, lightTint, lightIntensity, falls, timeOfDay])
  const was = knobs.look
  knobs = { ...next, look }
  WALK.gravity = GRAVITY * (next.gravity ?? 1)
  if (look === was || (!was && look === PLAIN)) return
  mood = useMood(map.id, knobs)
  repaint()
}
const GRAVITY = WALK.gravity
const PLAIN = JSON.stringify(['', '', 0, '', 1, 'none', 'day'])

const on = {
  status: (line) => hud.status(line),
  patch: (state) => game.on.patch(state),
  me: (m) => game.on.me(m),
  event: (type, data) => (type === 'knobs' ? useKnobs(data) : game.on.event(type, data)),
}
const bench = benchModule?.createBench({ on, renderer, describe })
const net = bench?.net ?? createNet(
  on,
  () => ({ name: bloxity.authState.user || bloxity.authState.guest ? bloxity.displayName() : 'Pilot', touch: inputState.touch }),
)
const hangar = createHangar({
  ask: (m) => net.ask?.('shop', m),
  picture: (id) => takePicture(renderer, id, game.ownPaint),
  watch: (id) => game.watch('item', id),
  canWatch: bloxity.canWatch,
  onClose: () => (inputState.menu = false),
})
const wrecks = createWrecks(scene, map, fx, play, COARSE_POINTER ? 16 : 40)
game = createGame({ wrecks, hangar, scene, camera, map, mapView, onMap: switchMap, fx, shadows, sun: lighting.sun, rich: !COARSE_POINTER, hud, touchUi, net, preset: () => preset, loadPilot: loadOwnPilot, drive: bench?.drive })

// One frame with everything that will ever be drawn, so no shader is left to compile in a fight.
bloxity.loadingStep('Warming up the engines')
{
  const jet = new JetView(0, false)
  const missile = new Mesh(missileGeometry, missileMaterial)
  jet.shield.visible = jet.gear.visible = true
  shadows.begin()
  shadows.add({ x: 0, y: 20, z: 1900, yaw: 0, pitch: 0, roll: 0 }, 0, false)
  shadows.end()
  for (const o of [jet.root, missile]) o.traverse((c) => (c.frustumCulled = false))
  scene.add(jet.root, missile)
  fx.warm()
  const cool = wrecks.warm()
  game.warm()
  postfx.render()
  // Automatic quality may switch bloom and shadows off in a fight: have the shaders for that too.
  if (preset.bloom || preset.shadows) {
    lighting.setShadows(false)
    postfx.configure({ ...preset, bloom: false })
    renderer.render(scene, camera)
    lighting.setShadows(preset.shadows)
    postfx.configure(preset)
  }
  cool()
  scene.remove(jet.root, missile)
  jet.dispose()
}

performance.mark('ready') // everything is built; see BENCHMARKS.md
bloxity.loadingStep('Finding a sky')
net.connect()
// Playing never waits for the account: Cash and name arrive when the server has checked it.
bloxity.onAdBreak((on) => {
  silence(on)
  net.ask?.('hold', { on })
})
bloxity.onRespawnRequest(() => net.ask?.('reset'))
let asked = 0
bloxity.subscribeAuth(async (auth) => {
  if (!auth.ready) return
  const mine = ++asked
  const token = await bloxity.getToken()
  if (mine === asked) net.signIn?.(token)
})

// The portal's loading screen goes away once a real frame of flying is on screen, or after 12 s.
setTimeout(bloxity.notifyFirstFrame, 12_000)

// For the benchmark's report.
function describe() {
  const gl = renderer.getContext()
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  return {
    preset: chosen(), auto: autoQuality ? `on, ended ${governor.level} of ${levels.length - 1} steps down` : 'off', coarsePointer: COARSE_POINTER,
    pixels: `${renderer.domElement.width}x${renderer.domElement.height} (${renderer.getPixelRatio().toFixed(2)} per CSS pixel)`,
    gpu: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER), browser: navigator.userAgent, date: new Date().toISOString(),
  }
}

// Phones take the graphics chip away from pages now and then. three.js brings back what it uploaded;
// what was drawn once at load, we draw again.
let lost = false
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault()
  lost = true
  hud.status('One moment…')
})
renderer.domElement.addEventListener('webglcontextrestored', () => {
  setTimeout(() => {
    setJetEnvironment(lighting.restore())
    mapView.restore()
    built = ''
    applyQuality()
    lost = false
    hud.status('')
  })
})

let last = performance.now()
let frames = 0
let since = last
renderer.setAnimationLoop(() => {
  const now = performance.now()
  const ms = now - last
  const dt = Math.min(ms / 1000, 0.25)
  last = now
  if (lost) return
  if (autoQuality && game.playing && governor.frame(ms)) applyQuality()
  bench?.before(ms)
  game.update(dt)
  lighting.update(camera, game.focus)
  sunGlow.update(now / 1000, camera)
  weather.update(now / 1000, camera, renderer.domElement.height)
  postfx.heat(game.focus, game.heat)
  renderer.info.reset()
  postfx.render()
  bench?.after()
  if (game.playing) bloxity.notifyFirstFrame()
  frames++
  if (now - since >= 500) {
    if (bloxity.settings.show_fps || LAG.ms) {
      const info = renderer.info.render
      const lag = LAG.ms ? `  lag ${LAG.ms} ms  fix ${game.debug.predictor.lastError.toFixed(2)} m` : ''
      const eased = governor.level ? `  quality -${governor.level}` : ''
      hud.fps(`${Math.round((frames * 1000) / (now - since))} fps  ${info.calls} calls  ${Math.round(info.triangles / 1000)}k${eased}${lag}`)
    }
    frames = 0
    since = now
  }
})
renderer.info.autoReset = false

window.addEventListener('beforeunload', () => {
  net.close()
  bloxity.teardown()
})

// Dev only: __game in the console. __game.cam([x, y, z], [x, y, z] to look at, fov) stops the game and
// draws one picture from there, without the HUD; returns triangles and draw calls.
if (import.meta.env.DEV) {
  const cam = (from, to, fov = 60, time = 20) => {
    renderer.setAnimationLoop(null)
    for (const e of document.querySelectorAll('#hud, .hud-launch, .touch, #touch')) e.style.display = 'none'
    camera.position.set(...from)
    camera.lookAt(...to)
    camera.fov = fov
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    lighting.update(camera, game.focus)
    mapView.update(time, camera, preset.land)
    sunGlow.update(time, camera)
    renderer.info.reset()
    postfx.render()
    return [renderer.info.render.triangles, renderer.info.render.calls]
  }
  window.__game = { game, hangar, switchMap, useKnobs, get mapView() { return mapView }, net, renderer, scene, camera, hud, fx, inputState, applySetting, cam, meter, get governor() { return governor } }
}
