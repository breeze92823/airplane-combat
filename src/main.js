// Boot: Bloxity SDK -> renderer -> sky and map -> connection -> loop. The SDK is optional everywhere.
import { Mesh, NeutralToneMapping, PerspectiveCamera, Scene, SRGBColorSpace, WebGLRenderer } from 'three'
import * as bloxity from './bloxity.js'
import { CHASE, graphicsPreset, SKY, VIEW } from './config.js'
import { install as installInput, inputState, press, requestLock, setSensitivity } from './input.js'
import { installTouch } from './touch.js'
import { installAudio, setVolume } from './audio.js'
import { createLighting } from './lighting.js'
import { createPostFx } from './postfx.js'
import { createMapView } from './render/map.js'
import { Fx } from './render/fx.js'
import { JetView, missileGeometry, missileMaterial } from './render/jet.js'
import { loadOwnPilot } from './render/pilot.js'
import { createHud } from './hud.js'
import { createGame } from './game.js'
import { createNet, LAG } from './net/net.js'
import { CORAL_ISLES } from './shared/map.js'

bloxity.init()

let preset = graphicsPreset(bloxity.settings.graphics_quality)
const renderer = new WebGLRenderer({ antialias: preset.antialias, powerPreference: 'high-performance' })
renderer.outputColorSpace = SRGBColorSpace
renderer.toneMapping = NeutralToneMapping // keeps the toy colours saturated
renderer.toneMappingExposure = SKY.exposure
document.body.append(renderer.domElement)

const scene = new Scene()
const camera = new PerspectiveCamera(CHASE.fov, 1, VIEW.near, VIEW.far)
const postfx = createPostFx(renderer, scene, camera)
const lighting = createLighting(scene, renderer)
const mapView = createMapView(scene, CORAL_ISLES)
const fx = new Fx(scene)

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

function applySetting(key, value) {
  if (key === 'master_volume') setVolume('master', value / 100)
  else if (key === 'music_volume') setVolume('music', value / 100)
  else if (key === 'camera_sensitivity') setSensitivity(value)
  else if (key === 'show_fps') hud.fps(value ? '…' : '')
  else if (key === 'graphics_quality') {
    preset = graphicsPreset(value)
    fx.density = preset.particles
    renderer.setPixelRatio(Math.min(devicePixelRatio, preset.dpr))
    postfx.configure(preset)
    resize()
  }
}
for (const key of Object.keys(bloxity.settings)) applySetting(key, bloxity.settings[key])
bloxity.onSetting(applySetting)
bloxity.triggerSettings()

const net = createNet(
  {
    status: (line) => hud.status(line),
    patch: (state) => game.on.patch(state),
    me: (m) => game.on.me(m),
    event: (type, data) => game.on.event(type, data),
  },
  () => ({ name: bloxity.authState.user || bloxity.authState.guest ? bloxity.displayName() : 'Pilot', touch: inputState.touch }),
)
game = createGame({ scene, camera, map: CORAL_ISLES, mapView, fx, hud, touchUi, net, preset: () => preset, loadPilot: loadOwnPilot })

// One frame with everything that will ever be drawn, so no shader is left to compile in a fight.
bloxity.loadingStep('Warming up the engines')
{
  const jet = new JetView(0, false)
  const missile = new Mesh(missileGeometry, missileMaterial)
  jet.shield.visible = jet.gear.visible = true
  for (const o of [jet.root, missile]) o.traverse((c) => (c.frustumCulled = false))
  scene.add(jet.root, missile)
  fx.warm()
  postfx.render()
  scene.remove(jet.root, missile)
}

bloxity.loadingStep('Finding a sky')
net.connect()

// The portal's loading screen goes away once a real frame of flying is on screen, or after 12 s.
setTimeout(bloxity.notifyFirstFrame, 12_000)

let last = performance.now()
let frames = 0
let since = last
renderer.setAnimationLoop(() => {
  const now = performance.now()
  const dt = Math.min((now - last) / 1000, 0.25)
  last = now
  game.update(dt)
  lighting.update(camera)
  renderer.info.reset()
  postfx.render()
  if (game.playing) bloxity.notifyFirstFrame()
  frames++
  if (now - since >= 500) {
    if (bloxity.settings.show_fps || LAG.ms) {
      const info = renderer.info.render
      const lag = LAG.ms ? `  lag ${LAG.ms} ms  fix ${game.debug.predictor.lastError.toFixed(2)} m` : ''
      hud.fps(`${Math.round((frames * 1000) / (now - since))} fps  ${info.calls} calls  ${Math.round(info.triangles / 1000)}k${lag}`)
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

// Dev only: __game in the console.
if (import.meta.env.DEV) window.__game = { game, net, renderer, scene, camera, hud, fx, inputState, applySetting }
