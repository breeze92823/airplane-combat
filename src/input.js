// Mouse, keyboard and touch all end up in `inputState`; nothing else in the game knows the device.
//   Mouse (pointer lock)  moves the aim itself.
//   Sticks and held keys  push the aim off the nose, and let go = fly straight.
import { CONTROLS } from './config.js'
import { BTN, FLIGHT } from './shared/tuning.js'
import { clamp, wrapAngle } from './shared/math.js'

export const inputState = {
  aimYaw: 0, // rad, world space
  aimPitch: 0,
  throttle: 0, // -1 brake, 0, 1 boost
  fire: false,
  scoreboard: false,
  parked: false, // on the runway: Space and the left button launch (set by game.js)
  menu: false, // a panel is open: the keys are not ours (set by game.js)
  revive: false, // a video for it was asked for
  double: false, // likewise, for the Cash of the round
  hangar: false, // the hangar was asked for
  dead: false, // Space asks for the next life (set by game.js)
  respawn: false, // it was asked for
  falling: false, // the own wreck is being watched: Space, a click or a tap goes on (set by game.js)
  skip: false, // it was asked for
  foot: false, // walking: the same controls move the player instead (set by game.js)
  move: { x: 0, z: 0 }, // on foot: right, forward
  look: { x: 0, y: 0 }, // rad the view was turned since the last frame
  zoom: 0, // wheel notches
  sprint: false,
  jump: false,
  action: false, // land / get out / get in was asked for
  touch: false, // the last thing used was a finger
}

let canvas = null
let sensitivity = 1
let mouseX = 0 // px since the last frame
let mouseY = 0
let usingStick = false
let offYaw = 0 // smoothed stick offset, rad
let offPitch = 0
const held = new Set()
const touch = { x: 0, y: 0, fire: false, boost: false, brake: false, stick: false }
// One-shot actions wait here until a simulation step has carried them.
const once = { missile: false, flare: false, launch: false, land: false, roll: 0 }
let noLock = false // pointer lock refused: the cursor's place on screen steers instead
let everLocked = false // until the first lock the cursor steers too: a newcomer flies before clicking
let cursor = null
let mouseFire = false
let lastTap = { code: '', at: 0 }

export const setSensitivity = (v) => (sensitivity = v)
export const isLocked = () => !!canvas && document.pointerLockElement === canvas
export const canAim = () => isLocked() || noLock || inputState.touch
export const press = {
  missile: () => (once.missile = true),
  flare: () => (once.flare = true),
  launch: () => (once.launch = true),
  land: () => (once.land = true),
  revive: () => (inputState.revive = true),
  double: () => (inputState.double = true),
  hangar: () => (inputState.hangar = true),
  respawn: () => (inputState.respawn = true),
  action: () => (inputState.action = true),
  jump: () => (inputState.jump = true),
  roll: (dir) => (once.roll = dir),
}
// A finger dragging the view, in px.
export function dragLook(dx, dy) {
  inputState.look.x += dx * CONTROLS.touchLook
  inputState.look.y += dy * CONTROLS.touchLook
}
export function setTouch(values) {
  Object.assign(touch, values)
}

export function requestLock() {
  if (!canvas || isLocked()) return
  try {
    const r = canvas.requestPointerLock?.()
    if (r instanceof Promise) r.catch(refused)
    else if (!canvas.requestPointerLock) noLock = true
  } catch {
    noLock = true
  }
}
// Browsers refuse a lock for about a second after Escape. Any other refusal means this frame does
// not allow it, so the cursor steers from then on (each click still asks again).
let unlockedAt = -1e9
function refused() {
  if (performance.now() - unlockedAt > 2000) noLock = true
}

export function resetAim(yaw, pitch = 0) {
  inputState.aimYaw = yaw
  inputState.aimPitch = pitch
  offYaw = offPitch = 0
}

const curve = (v) => {
  const a = Math.abs(v)
  if (a < CONTROLS.deadZone) return 0
  return Math.sign(v) * Math.pow((a - CONTROLS.deadZone) / (1 - CONTROLS.deadZone), CONTROLS.stickCurve)
}

// Once per frame. nose: the local jet's { yaw, pitch }.
export function updateInput(dt, nose) {
  const key = (a, b) => (held.has(a) || held.has(b) ? 1 : 0)
  if (inputState.foot) return walkInput(key)
  let x = (key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft')) * CONTROLS.keySteer
  let y = (key('ArrowUp') - key('ArrowDown')) * CONTROLS.keySteer
  if (touch.stick) {
    x = curve(touch.x)
    y = curve(touch.y)
  } else if ((noLock || !everLocked) && cursor && !inputState.touch) {
    x += curve(clamp(cursor.x, -1, 1))
    y += curve(clamp(cursor.y, -1, 1))
  }
  const steering = x !== 0 || y !== 0
  const moved = mouseX !== 0 || mouseY !== 0

  if (moved && isLocked()) {
    usingStick = false
    const k = CONTROLS.mouse * sensitivity
    inputState.aimYaw -= mouseX * k
    inputState.aimPitch -= mouseY * k
  } else if (steering || touch.stick) usingStick = true
  mouseX = mouseY = 0

  if (usingStick || inputState.touch) {
    const ease = 1 - Math.exp(-CONTROLS.stickEase * dt)
    offYaw += (-x * CONTROLS.stickLead - offYaw) * ease
    offPitch += (y * CONTROLS.stickLead - offPitch) * ease
    inputState.aimYaw = nose.yaw + offYaw / Math.max(0.3, Math.cos(nose.pitch))
    inputState.aimPitch = nose.pitch + offPitch
  } else {
    offYaw = offPitch = 0
    // The aim may only run so far ahead of the nose.
    const lead = CONTROLS.mouseLead
    inputState.aimYaw = nose.yaw + clamp(wrapAngle(inputState.aimYaw - nose.yaw), -lead / Math.max(0.3, Math.cos(nose.pitch)), lead / Math.max(0.3, Math.cos(nose.pitch)))
    inputState.aimPitch = nose.pitch + clamp(inputState.aimPitch - nose.pitch, -lead, lead)
  }
  inputState.aimYaw = wrapAngle(inputState.aimYaw)
  inputState.aimPitch = clamp(inputState.aimPitch, -FLIGHT.maxPitch, FLIGHT.maxPitch)

  const boost = key('ShiftLeft', 'ShiftRight') || key('KeyW') || touch.boost
  const brake = key('KeyS') || touch.brake
  inputState.throttle = boost ? 1 : brake ? -1 : 0
  inputState.fire = mouseFire || touch.fire
}

function walkInput(key) {
  const s = inputState
  s.move.x = key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft')
  s.move.z = key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown')
  s.sprint = !!key('ShiftLeft', 'ShiftRight')
  if (touch.stick) {
    const len = Math.hypot(touch.x, touch.y)
    s.move.x = len > 0.12 ? touch.x : 0
    s.move.z = len > 0.12 ? touch.y : 0
    s.sprint = len > 0.93
  }
  s.look.x += mouseX * CONTROLS.mouse * sensitivity
  s.look.y += mouseY * CONTROLS.mouse * sensitivity
  mouseX = mouseY = 0
  s.throttle = 0
  s.fire = false
}

// The input message for one simulation step. autoFire: touch players shoot when on target.
export function stepInput(autoFire, view) {
  let buttons = 0
  if (inputState.fire || autoFire) buttons |= BTN.FIRE
  if (once.missile) buttons |= BTN.MISSILE
  if (once.flare) buttons |= BTN.FLARE
  if (once.launch) buttons |= BTN.LAUNCH
  if (once.land) buttons |= BTN.LAND
  const roll = once.roll
  once.missile = once.flare = once.launch = once.land = false
  once.roll = 0
  return { seq: 0, aimYaw: inputState.aimYaw, aimPitch: inputState.aimPitch, throttle: inputState.throttle, roll, buttons, view }
}

export function install(canvasEl, { showMenu }) {
  canvas = canvasEl
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return
    if (inputState.menu) {
      if (e.code === 'Escape' || e.code === 'KeyH') inputState.hangar = true // close it
      return
    }
    if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault()
    if (e.repeat) return
    if (e.code === 'Escape') return showMenu() // while the mouse is locked, Esc only frees it
    held.add(e.code)
    inputState.touch = false
    if (e.code === 'KeyH') press.hangar()
    else if (e.code === 'KeyG') press.action()
    else if (e.code === 'Space' && inputState.falling) inputState.skip = true
    else if (e.code === 'Space' && inputState.dead) press.respawn()
    else if (e.code === 'Space' && inputState.foot) press.jump()
    else if (e.code === 'Space' && inputState.parked) press.launch()
    else if (e.code === 'KeyE') press.missile()
    else if (e.code === 'KeyF' || e.code === 'Space') press.flare()
    else if (e.code === 'Tab') inputState.scoreboard = true
    else if (e.code === 'KeyA' || e.code === 'KeyD') {
      if (lastTap.code === e.code && e.timeStamp - lastTap.at < CONTROLS.doubleTap) {
        press.roll(e.code === 'KeyD' ? 1 : -1)
        lastTap.code = ''
      } else lastTap = { code: e.code, at: e.timeStamp }
    }
  })
  window.addEventListener('keyup', (e) => {
    held.delete(e.code)
    if (e.code === 'Tab') inputState.scoreboard = false
  })
  window.addEventListener('pointerdown', () => (inputState.skip = inputState.falling), true)
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return
    inputState.touch = false
    if (e.target !== canvas) return
    if (!isLocked()) requestLock()
    if (!canAim()) return // the first click only takes the mouse
    if (inputState.foot) return
    if (e.button === 0 && inputState.parked) return press.launch()
    if (e.button === 0) mouseFire = true
    if (e.button === 2) press.missile()
  })
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse' && e.button === 0) mouseFire = false
  })
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return
    // On foot, without the lock, dragging turns the view.
    if (isLocked() || (inputState.foot && e.buttons)) {
      mouseX += e.movementX || 0
      mouseY += e.movementY || 0
    } else {
      cursor ||= { x: 0, y: 0 }
      const r = Math.min(innerWidth, innerHeight) * 0.4
      cursor.x = (e.clientX - innerWidth / 2) / r
      cursor.y = -(e.clientY - innerHeight / 2) / r
    }
  })
  document.addEventListener('pointerlockchange', () => {
    mouseX = mouseY = 0
    if (isLocked()) {
      noLock = false
      everLocked = true
    } else {
      mouseFire = false
      unlockedAt = performance.now()
    }
  })
  window.addEventListener('wheel', (e) => {
    if (inputState.foot) inputState.zoom += Math.sign(e.deltaY)
  }, { passive: true })
  window.addEventListener('contextmenu', (e) => e.preventDefault())
  window.addEventListener('blur', () => {
    held.clear()
    mouseFire = false
    inputState.scoreboard = false
  })
}
