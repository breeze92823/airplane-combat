// Touch controls: a floating stick under the left thumb, buttons under the right one, and a sideways
// swipe on the right half for a barrel roll. Shown on touch devices and whenever a finger is used.
import './touch.css'
import { COARSE_POINTER, CONTROLS } from './config.js'
import { dragLook, inputState, press, setTouch } from './input.js'

const ICON = {
  fire: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6.5"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/></svg>',
  missile: '<svg viewBox="0 0 24 24"><path d="M14 4c3-1.5 5-1.5 6-1-.1 1.5-.5 3.5-1.5 6L10 17l-4-4 8-9Z"/><path d="m8 11-4 1 2 2M13 16l-1 4-2-2M5 19l-2 2"/></svg>',
  flare: '<svg viewBox="0 0 24 24"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/></svg>',
  boost: '<svg viewBox="0 0 24 24"><path d="m6 12 6-6 6 6M6 18l6-6 6 6"/></svg>',
  jump: '<svg viewBox="0 0 24 24"><path d="M12 19V6M6 12l6-6 6 6"/></svg>',
  brake: '<svg viewBox="0 0 24 24"><path d="m6 6 6 6 6-6M6 12l6 6 6-6"/></svg>',
}

function el(tag, className, html = '') {
  const e = document.createElement(tag)
  e.className = className
  e.innerHTML = html
  return e
}
const isFinger = (e) => e.pointerType === 'touch' || e.pointerType === 'pen'

// Keeps a finger on its control even when it slides off. Throws if the pointer is already gone.
function capture(target, id) {
  try {
    target.setPointerCapture(id)
  } catch {
    // Works without it.
  }
}

function button(name, label, down, up) {
  const b = el('button', `touch-btn ${name}`, `${ICON[name]}<i></i>`)
  b.type = 'button'
  b.setAttribute('aria-label', label)
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    inputState.touch = true
    capture(b, e.pointerId)
    b.classList.add('down')
    down()
  })
  const end = () => {
    b.classList.remove('down')
    up?.()
  }
  b.addEventListener('pointerup', end)
  b.addEventListener('pointercancel', end)
  return b
}

function installStick(zone) {
  const base = el('div', 'stick-base')
  const knob = el('div', 'stick-knob')
  base.append(knob)
  zone.append(base)
  let id = null
  let cx = 0
  let cy = 0
  zone.addEventListener('pointerdown', (e) => {
    if (!isFinger(e) || id !== null) return
    e.preventDefault()
    inputState.touch = true
    id = e.pointerId
    capture(zone, id)
    const r = zone.getBoundingClientRect()
    cx = e.clientX
    cy = e.clientY
    base.style.left = `${cx - r.left}px`
    base.style.top = `${cy - r.top}px`
    base.classList.add('active')
    setTouch({ stick: true, x: 0, y: 0 })
  })
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return
    const radius = base.offsetWidth / 2
    let dx = (e.clientX - cx) / radius
    let dy = (e.clientY - cy) / radius
    const len = Math.hypot(dx, dy)
    if (len > 1) {
      dx /= len
      dy /= len
    }
    knob.style.transform = `translate(${dx * radius}px, ${dy * radius}px)`
    setTouch({ x: dx, y: -dy })
  })
  const release = (e) => {
    if (e.pointerId !== id) return
    id = null
    base.classList.remove('active')
    base.style.left = base.style.top = ''
    knob.style.transform = ''
    setTouch({ stick: false, x: 0, y: 0 })
  }
  zone.addEventListener('pointerup', release)
  zone.addEventListener('pointercancel', release)
}

function installSwipe(zone) {
  let id = null
  let x = 0
  let y = 0
  zone.addEventListener('pointerdown', (e) => {
    if (!isFinger(e)) return
    e.preventDefault()
    inputState.touch = true
    id = e.pointerId
    x = e.clientX
    y = e.clientY
    capture(zone, id)
  })
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return
    if (inputState.foot) {
      dragLook(e.clientX - x, e.clientY - y)
      x = e.clientX
      y = e.clientY
      return
    }
    const dx = e.clientX - x
    if (Math.abs(dx) < CONTROLS.swipe || Math.abs(dx) < Math.abs(e.clientY - y) * 1.3) return
    press.roll(dx > 0 ? 1 : -1)
    id = null // one roll per swipe
  })
  const end = (e) => e.pointerId === id && (id = null)
  zone.addEventListener('pointerup', end)
  zone.addEventListener('pointercancel', end)
}

export function installTouch(canvas) {
  const root = el('div', 'touch-root')
  const left = el('div', 'touch-zone left')
  const right = el('div', 'touch-zone right')
  installStick(left)
  installSwipe(right)
  const missile = button('missile', 'Missile', press.missile)
  const flare = button('flare', 'Flares', press.flare)
  const cluster = el('div', 'touch-cluster')
  cluster.append(
    button('fire', 'Fire', () => setTouch({ fire: true }), () => setTouch({ fire: false })),
    missile,
    flare,
    button('boost', 'Boost', () => setTouch({ boost: true }), () => setTouch({ boost: false })),
    button('brake', 'Brake', () => setTouch({ brake: true }), () => setTouch({ brake: false })),
  )
  root.append(left, right, cluster, button('jump', 'Jump', press.jump))
  document.body.append(root)

  const show = (on) => {
    document.body.classList.toggle('touch-ui', on)
    if (!on) setTouch({ stick: false, x: 0, y: 0, fire: false, boost: false, brake: false })
  }
  show(COARSE_POINTER)
  inputState.touch = COARSE_POINTER
  // Whatever was used last decides which controls are on screen.
  window.addEventListener('pointerdown', (e) => {
    if (isFinger(e)) show(true)
    else if (e.pointerType === 'mouse' && e.target === canvas) show(false)
  }, { capture: true })

  // Button states; only touches the page when something changed.
  const set = (node, name, on) => node.classList.contains(name) !== on && node.classList.toggle(name, on)
  const missileCount = missile.querySelector('i')
  const flareCount = flare.querySelector('i')
  return {
    update({ missiles, locked, flare: wait, incoming, parked, foot }) {
      set(document.body, 'parked', parked)
      set(document.body, 'foot', foot)
      const a = String(missiles)
      const b = wait > 0 ? String(Math.ceil(wait)) : ''
      if (missileCount.textContent !== a) missileCount.textContent = a
      if (flareCount.textContent !== b) flareCount.textContent = b
      set(missile, 'ready', locked)
      set(missile, 'off', missiles < 1)
      set(flare, 'off', wait > 0)
      set(flare, 'alarm', incoming && wait <= 0)
    },
  }
}
