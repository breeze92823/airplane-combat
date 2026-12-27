// The HUD: DOM for the panels, one canvas for everything that follows the world (reticle, markers,
// lock, edge arrows). Nothing goes in the top-left corner: Bloxity's toolbar and chat live there.
import './hud.css'
import { Vector3 } from 'three'
import * as bloxity from './bloxity.js'
import { FONT_FAMILY, GAME_TITLE } from './config.js'

const el = (tag, className, parent, text = '') => {
  const e = document.createElement(tag)
  if (className) e.className = className
  if (text) e.textContent = text
  parent?.append(e)
  return e
}
const v = new Vector3()

export function createHud({ onScoreTap, onAction }) {
  const root = el('div', '', document.body)
  root.id = 'hud'
  const canvas = el('canvas', '', root)
  const g = canvas.getContext('2d')
  const cloud = el('div', 'hud-cloud', root)
  const hurt = el('div', 'hud-hurt', root)

  const right = el('div', 'hud-right', root)
  const score = el('button', 'hud-score', right)
  score.type = 'button'
  score.setAttribute('aria-label', 'Scoreboard')
  const timer = el('em', '', score)
  const scoreValue = el('b', '', score, '0')
  const rank = el('span', '', score)
  score.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    onScoreTap()
  })
  const purse = el('div', 'hud-purse', right)
  const money = el('div', 'hud-money', purse)
  money.hidden = true
  // The two duplicates: here, or how long until they are back.
  const wings = el('div', 'hud-wings', purse)
  wings.setAttribute('aria-label', 'Your duplicates')
  const wingChips = [el('span', '', wings), el('span', '', wings)]
  const goal = el('div', 'hud-save goal', right)
  goal.hidden = true
  // Only when Cash is not kept: nobody is signed in, or it cannot be saved right now.
  const saveNote = el('div', 'hud-save', right)
  saveNote.hidden = true
  const feed = el('div', 'hud-feed', right)
  const fps = el('div', 'hud-fps', right)
  fps.hidden = true

  const top = el('div', 'hud-top', root)
  const banner = el('div', 'hud-banner', top)
  const combo = el('div', 'hud-combo', top)
  let comboTimer = 0, comboCash = 0
  const pops = el('div', 'hud-pops', top)
  // The airship: all its health in one bar.
  const bossBar = el('div', 'hud-boss', root)
  bossBar.hidden = true
  const bossText = el('span', '', bossBar)
  const bossFill = el('i', '', el('div', '', bossBar))
  const warn = el('div', 'hud-warn', top)
  warn.hidden = true

  const vitals = el('div', 'hud-vitals', root)
  const row = el('div', 'hud-row', vitals)
  const missiles = el('div', 'chip', row)
  const flares = el('div', 'chip', row)
  const bar = (name, text) => {
    const b = el('div', `bar ${name}`, vitals)
    return { b, fill: el('i', '', b), text: text ? el('span', '', b) : null, last: -1 }
  }
  const health = bar('health', true)
  const boost = bar('boost')
  // Outside #hud: it has to lie above the touch zones.
  const actions = el('div', 'hud-actions', document.body)
  const bigButton = (kind, className, key) => {
    const b = el('button', className, actions)
    b.type = 'button'
    b.hidden = true
    const label = el('span', '', b)
    el('small', '', b, key)
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      onAction(kind, e)
    })
    return { b, label }
  }
  // LAND, GET OUT and GET IN share one button and one key.
  const action = bigButton('action', 'hud-launch second', 'G')
  const launch = bigButton('launch', 'hud-launch', 'Space')
  launch.label.textContent = 'LAUNCH'
  const shop = bigButton('hangar', 'hud-launch second hangar', 'H')
  shop.label.textContent = 'HANGAR'
  const again = bigButton('respawn', 'hud-launch respawn', 'Space')
  // A small film strip says: this plays a video.
  const video = bigButton('revive', 'hud-launch second video', '')
  video.label.textContent = '🎬 REVIVE'
  const twice = bigButton('double', 'hud-launch second video', '')
  twice.label.textContent = '🎬 DOUBLE CASH'
  const hint = el('div', 'hud-hint gone', root)
  const card = el('div', 'hud-card', root)
  card.hidden = true
  const cardTitle = el('h2', '', card)
  const cardText = el('p', '', card)
  const board = el('div', 'hud-board', root)
  board.hidden = true
  const results = el('div', 'hud-board hud-results', root)
  results.hidden = true
  const resultsTitle = el('h2', '', results)
  const resultsTable = el('table', '', results)
  const resultsPay = el('p', 'pay', results)
  const resultsNext = el('p', '', results)
  const status = el('div', 'hud-status', root)
  el('h1', '', status, GAME_TITLE)
  const statusText = el('p', '', status, 'Loading…')

  // --- Layout --------------------------------------------------------------------
  let w = 1
  let h = 1
  let areas = []
  function layout() {
    w = innerWidth
    h = innerHeight
    const dpr = Math.min(devicePixelRatio, 2)
    canvas.width = w * dpr
    canvas.height = h * dpr
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    // Each part of the HUD moves below the toolbar or chat only where they really reach it: the score
    // is narrow, the kill feed wider, and the messages in the middle may have to fit beside the chat.
    const below = (left) => areas.reduce((y, a) => (a.left + a.width > left ? Math.max(y, a.top + a.height) : y), 0)
    const reach = (list) => list.reduce((x, a) => Math.max(x, a.left + a.width), 0) + 8
    let side = reach(areas)
    let mid = 0
    if (w - side * 2 < 230) {
      // Phones held sideways: under the toolbar, a low strip, but still beside the chat.
      const strips = areas.filter((a) => a.top + a.height <= 70)
      side = reach(areas.filter((a) => !strips.includes(a)))
      mid = strips.reduce((y, a) => Math.max(y, a.top + a.height), 0)
    }
    const beside = w - side * 2 >= 230
    root.style.setProperty('--ui-top', `${below(w - 106)}px`)
    // No room beside the chat (phones held upright): below it, and below two lines of kill feed.
    root.classList.toggle('narrow', !beside)
    root.style.setProperty('--ui-mid', `${beside ? mid : below(w * 0.2) + 58}px`)
    root.style.setProperty('--mid-width', beside ? `${w - side * 2}px` : '92vw')
    feed.style.marginTop = '0'
    const clash = below(w - 230) - feed.getBoundingClientRect().top
    feed.style.marginTop = `${Math.max(0, clash)}px`
  }
  window.addEventListener('resize', layout)
  bloxity.onReservedAreas((next) => {
    areas = next
    layout()
  })
  layout()
  const reserved = (x, y) => areas.some((a) => x > a.left - 14 && x < a.left + a.width + 14 && y > a.top - 14 && y < a.top + a.height + 14)

  let lastScore = 0
  let wasOver = false
  let lastHp = 0
  // Restarts the short animation of an element (class `bump`).
  const bump = (node) => {
    node.classList.remove('bump')
    void node.offsetWidth
    node.classList.add('bump')
  }
  const setBar = (b, k) => {
    if (Math.abs(k - b.last) < 0.004) return
    b.last = k
    b.fill.style.transform = `scaleX(${Math.max(0, Math.min(1, k))})`
  }
  const setText = (node, text) => node.textContent !== text && (node.textContent = text)

  // --- World markers ------------------------------------------------------------------
  // Screen place of a world point; `behind` when it is not in front of the camera.
  const at = { x: 0, y: 0, behind: false }
  function project(camera, x, y, z) {
    v.set(x, y, z).applyMatrix4(camera.matrixWorldInverse)
    at.behind = v.z > -1
    v.applyMatrix4(camera.projectionMatrix)
    at.x = (v.x * 0.5 + 0.5) * w
    at.y = (-v.y * 0.5 + 0.5) * h
    return at
  }
  function text(s, x, y, size, color, align = 'center') {
    g.font = `600 ${size}px ${FONT_FAMILY}, system-ui, sans-serif`
    g.textAlign = align
    g.lineWidth = 3
    g.strokeStyle = 'rgba(12,38,84,0.75)'
    g.strokeText(s, x, y)
    g.fillStyle = color
    g.fillText(s, x, y)
  }
  // An arrow at the screen edge pointing to something out of view.
  function edgeArrow(camera, t, color, size, label) {
    v.set(t.x, t.y, t.z).applyMatrix4(camera.matrixWorldInverse)
    const a = Math.atan2(-v.y, v.x)
    // An ellipse well inside the screen, clear of the panels and buttons.
    const x = w / 2 + Math.cos(a) * Math.min(w * 0.4, h * 0.62)
    const y = h * 0.47 + Math.sin(a) * h * 0.29
    if (reserved(x, y)) return
    g.save()
    g.translate(x, y)
    g.rotate(a)
    g.beginPath()
    g.moveTo(size, 0)
    g.lineTo(-size * 0.7, size * 0.8)
    g.lineTo(-size * 0.25, 0)
    g.lineTo(-size * 0.7, -size * 0.8)
    g.closePath()
    g.fillStyle = color
    g.strokeStyle = 'rgba(12,38,84,0.8)'
    g.lineWidth = 2.5
    g.stroke()
    g.fill()
    g.restore()
    if (label) text(label, x - Math.cos(a) * (size + 14), y - Math.sin(a) * (size + 14) + 5, 13, color)
  }
  // A base: whose it is and how far. Your own also shows as an arrow when it is out of view.
  function baseMarker(camera, b, small) {
    const p = project(camera, b.x, b.y, b.z)
    if (p.behind || p.x < 0 || p.x > w || p.y < 0 || p.y > h) {
      if (b.mine) edgeArrow(camera, b, '#7dffa0', 11, 'Base')
      return
    }
    if (reserved(p.x, p.y)) return
    const { x, y } = p
    const color = b.mine ? '#7dffa0' : '#fff'
    g.beginPath()
    g.moveTo(x, y - 6)
    g.lineTo(x + 8, y + 1)
    g.lineTo(x + 8, y + 8)
    g.lineTo(x - 8, y + 8)
    g.lineTo(x - 8, y + 1)
    g.closePath()
    g.lineWidth = 2.5
    g.strokeStyle = 'rgba(12,38,84,0.75)'
    g.stroke()
    g.fillStyle = color
    g.fill()
    text(b.label, x, y - 13, small ? 12 : 14, color)
    text(`${(b.dist / 1000).toFixed(1)} km`, x, y + 23, 12, 'rgba(255,255,255,0.9)')
  }
  let hitFlash = 0
  let killFlash = 0

  let hintTimer = 0
  let bannerTimer = 0

  return {
    // f: everything one frame needs (built in game.js).
    draw(camera, f, dt) {
      g.clearRect(0, 0, w, h)
      hitFlash = Math.max(0, hitFlash - dt)
      killFlash = Math.max(0, killFlash - dt)
      const small = w < 700 || h < 500
      const arrows = []
      for (const b of f.bases) baseMarker(camera, b, small)
      for (const t of f.targets) {
        const p = project(camera, t.x, t.y, t.z)
        const { x, y, behind } = p
        const color = t.nemesis ? '#ff9d2e' : '#ff5a50'
        if (behind || x < 0 || x > w || y < 0 || y > h) {
          if (t.dist < 1500) arrows.push(t)
          continue
        }
        if (reserved(x, y) || !t.seen) continue
        const size = Math.max(9, Math.min(60, (17 / t.dist) * h * 0.8))
        const near = t.dist < 900
        g.lineWidth = 2.5
        g.strokeStyle = color
        if (near) {
          // Corner brackets.
          const c = size * 0.4
          g.beginPath()
          for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            g.moveTo(x + sx * size, y + sy * (size - c))
            g.lineTo(x + sx * size, y + sy * size)
            g.lineTo(x + sx * (size - c), y + sy * size)
          }
          g.stroke()
        }
        // Enemies: a triangle pointing down at them, smaller for a duplicate; the one who got you last: a diamond.
        const ty = y - size - 7
        g.beginPath()
        if (t.nemesis) {
          g.moveTo(x, ty + 3)
          g.lineTo(x - 7, ty - 5)
          g.lineTo(x, ty - 13)
          g.lineTo(x + 7, ty - 5)
        } else {
          g.moveTo(x, ty)
          const k = t.wing ? 4 : 6
          g.lineTo(x - k, ty - k * 1.5)
          g.lineTo(x + k, ty - k * 1.5)
        }
        g.closePath()
        g.fillStyle = color
        g.fill()
        const label = `${t.streak >= 5 ? '★ ' : ''}${t.name}` // only the name: bots and duplicates are not marked
        if (near || t.nemesis) text(label, x, ty - 17, small ? 12 : 14, t.streak >= 5 ? '#ffe14d' : '#fff')
        if (t.nemesis) text('PAYBACK', x, ty - (small ? 31 : 34), small ? 11 : 12, '#ffb04d')
        if (near) {
          text(`${Math.round(t.dist)} m`, x, y + size + 16, 12, 'rgba(255,255,255,0.9)')
          if (t.hp < t.maxHp) {
            g.fillStyle = 'rgba(12,38,84,0.7)'
            g.fillRect(x - 21, y + size + 20, 42, 6)
            g.fillStyle = '#48dd6b'
            g.fillRect(x - 20, y + size + 21, (40 * t.hp) / t.maxHp, 4)
          }
        }
        if (t.lock > 0) {
          // The lock closes in on the target, then holds.
          const done = t.lock >= 1
          const r = size + 8 + (1 - t.lock) * 46
          g.save()
          g.translate(x, y)
          g.rotate((1 - t.lock) * 1.6 + Math.PI / 4)
          g.strokeStyle = done ? '#ff2e2e' : '#ffe14d'
          g.lineWidth = done ? 4 : 2.5
          g.strokeRect(-r * 0.75, -r * 0.75, r * 1.5, r * 1.5)
          g.restore()
          if (done) text('LOCKED', x, y + size + 40, small ? 13 : 15, '#ff6257')
        }
      }
      // Our own duplicates: a small green mark, with their health once they are hit.
      for (const t of f.friends) {
        const { x, y, behind } = project(camera, t.x, t.y, t.z)
        if (behind || x < 0 || x > w || y < 0 || y > h || reserved(x, y)) continue
        const ty = y - Math.max(9, Math.min(60, (17 / t.dist) * h * 0.8)) - 6
        g.beginPath()
        g.moveTo(x, ty)
        g.lineTo(x - 5, ty - 7)
        g.lineTo(x + 5, ty - 7)
        g.closePath()
        g.lineWidth = 2.5
        g.strokeStyle = 'rgba(12,38,84,0.75)'
        g.stroke()
        g.fillStyle = '#7dffa0'
        g.fill()
        if (t.hp >= t.maxHp) continue
        g.fillStyle = 'rgba(12,38,84,0.7)'
        g.fillRect(x - 16, ty - 15, 32, 5)
        g.fillStyle = '#48dd6b'
        g.fillRect(x - 15, ty - 14, (30 * t.hp) / t.maxHp, 3)
      }
      arrows.sort((a, b) => Number(b.nemesis) - Number(a.nemesis) || Number(a.wing) - Number(b.wing) || a.dist - b.dist)
      for (const t of arrows.slice(0, 5)) edgeArrow(camera, t, t.nemesis ? '#ff9d2e' : 'rgba(255,90,80,0.85)', t.nemesis ? 15 : 11)
      for (const m of f.incoming) {
        const p = project(camera, m.x, m.y, m.z)
        if (p.behind || p.x < 0 || p.x > w || p.y < 0 || p.y > h) edgeArrow(camera, m, Math.sin(f.time * 26) > 0 ? '#fff' : '#ff2525', 24, `${Math.round(m.dist)} m`)
        else {
          g.beginPath()
          g.arc(p.x, p.y, 17, 0, 7)
          g.lineWidth = 4
          g.strokeStyle = Math.sin(f.time * 26) > 0 ? '#fff' : '#ff2525'
          g.stroke()
        }
      }

      if (f.jetMark) {
        // On foot: the way back to the jet.
        const p = project(camera, f.jetMark.x, f.jetMark.y, f.jetMark.z)
        if (p.behind || p.x < 0 || p.x > w || p.y < 0 || p.y > h) edgeArrow(camera, f.jetMark, '#7dffa0', 11, 'Your jet')
        else text(`Your jet  ${Math.round(f.jetMark.dist)} m`, p.x, p.y, small ? 12 : 14, '#7dffa0')
      }

      if (f.alive && !f.ground) {
        // Nose marker, then the reticle where the guns point.
        const n = project(camera, f.nose.x, f.nose.y, f.nose.z)
        if (!n.behind) {
          g.beginPath()
          g.arc(n.x, n.y, 4, 0, 7)
          g.lineWidth = 2
          g.strokeStyle = 'rgba(255,255,255,0.65)'
          g.stroke()
        }
        const r = project(camera, f.aim.x, f.aim.y, f.aim.z)
        if (!r.behind) {
          const { x, y } = r
          const R = small ? 17 : 21
          g.lineWidth = 3
          g.strokeStyle = f.onTarget ? '#ff4a3d' : '#ffffff'
          g.beginPath()
          for (let i = 0; i < 4; i++) {
            const a = (i * Math.PI) / 2 + (f.onTarget ? Math.PI / 4 : 0)
            g.moveTo(x + Math.cos(a - 0.5) * R, y + Math.sin(a - 0.5) * R)
            g.arc(x, y, R, a - 0.5, a + 0.5)
          }
          g.stroke()
          g.fillStyle = g.strokeStyle
          g.fillRect(x - 1.5, y - 1.5, 3, 3)
          if (f.heat > 0.02) {
            g.beginPath()
            g.arc(x, y, R + 7, Math.PI * 0.75, Math.PI * (0.75 + f.heat * 1.5))
            g.lineWidth = 4
            g.strokeStyle = f.hot ? '#ff2525' : f.heat > 0.7 ? '#ff9d2e' : 'rgba(255,255,255,0.75)'
            g.stroke()
            if (f.hot) text('OVERHEAT', x, y + R + 24, 13, '#ff8a7d')
          }
          if (hitFlash > 0 || killFlash > 0) {
            const k = killFlash > 0 ? 1.6 : 1
            g.beginPath()
            for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
              g.moveTo(x + sx * 7 * k, y + sy * 7 * k)
              g.lineTo(x + sx * 15 * k, y + sy * 15 * k)
            }
            g.lineWidth = 4
            g.strokeStyle = killFlash > 0 ? '#ff3b30' : '#fff'
            g.stroke()
          }
        }
      }

      // Panels: the page is only touched when a value changes.
      if (f.score > lastScore) bump(scoreValue)
      lastScore = f.score
      setText(scoreValue, f.score.toLocaleString('en'))
      // Endless play: how long until the airship comes, or how long it stays.
      setText(timer, f.left < 0 ? '' : `${f.endless ? (f.boss >= 0 ? 'Boss ' : 'Boss in ') : ''}${Math.floor(f.left / 60)}:${String(f.left % 60).padStart(2, '0')}`)
      timer.classList.toggle('rush', !!f.rush || (f.endless && f.boss >= 0))
      // Only when it ends: the table may arrive a moment before the state says the round is over.
      if (wasOver && !f.over) results.hidden = true
      wasOver = f.over
      if (f.over) setText(resultsNext, `Next round in ${f.left}`)
      bossBar.hidden = !(f.boss >= 0) || f.over
      if (f.boss >= 0) {
        setText(bossText, f.boss === 0 ? 'Airship down!' : f.bossLeft ? `Airship: ${f.bossLeft} parts guard the core` : 'Airship: shoot the core!')
        bossFill.style.transform = `scaleX(${f.boss.toFixed(3)})`
      }
      again.b.hidden = !(f.wait >= 0) || f.reviving
      video.b.hidden = !f.canRevive
      twice.b.hidden = !f.canDouble
      actions.classList.toggle('over', !!f.over)
      if (f.wait >= 0) setText(again.label, f.wait > 0 ? `RESPAWN ${Math.ceil(f.wait)}` : 'RESPAWN')
      again.b.classList.toggle('waiting', f.wait > 0)
      actions.classList.toggle('dead', f.wait >= 0)
      setText(rank, f.rank ? `${f.rank} of ${f.pilots}` : '')
      money.hidden = f.cash === null
      if (f.cash !== null) setText(money, `${f.level ? `Lv ${f.level}  ` : ''}$${f.cash.toLocaleString('en')}`)
      // The invitation waits on the ground, the warning is always there.
      const note = f.save === 'off' ? 'Cash is not saving yet' : f.save === 'guest' && f.ground ? 'Sign in to keep your Cash' : ''
      if (saveNote.hidden !== !note) {
        saveNote.hidden = !note
        layout() // the kill feed moves
      }
      if (note) setText(saveNote, note)
      if (goal.hidden !== !f.goal) {
        goal.hidden = !f.goal
        layout()
      }
      if (f.goal) setText(goal, f.goal)
      shop.b.hidden = !f.hangar
      shop.b.classList.toggle('dot', !!f.news)
      saveNote.classList.toggle('off', f.save === 'off')
      wings.hidden = !f.wings?.length
      f.wings?.forEach((wait, i) => {
        if (!wingChips[i]) return
        setText(wingChips[i], wait > 0 ? `${Math.ceil(wait)} s` : '✈')
        wingChips[i].classList.toggle('off', wait > 0)
      })
      vitals.hidden = !f.alive || f.ground
      launch.b.hidden = !f.parked || f.over
      action.b.hidden = !f.action || f.over
      hint.hidden = f.over || f.wait >= 0
      if (f.action) setText(action.label, f.action)
      actions.classList.toggle('low', f.parked)
      document.body.classList.toggle('acting', !!f.action && !f.parked)
      if (f.hp < lastHp - 1) bump(health.b)
      lastHp = f.hp
      setBar(health, f.hp / f.maxHp)
      setText(health.text, f.safe ? 'Home: safe, guns off' : f.protect > 0 ? `Shield ${Math.ceil(f.protect)}` : String(Math.ceil(f.hp)))
      health.b.classList.toggle('low', f.hp < f.maxHp * 0.35)
      setBar(boost, f.boost)
      boost.b.classList.toggle('locked', f.boostLock)
      const full = f.lock >= 1
      setText(missiles, `${'▲'.repeat(f.missiles)}${'△'.repeat(Math.max(0, f.carried - f.missiles))} Missile  E`)
      missiles.classList.toggle('ready', full)
      missiles.classList.toggle('off', f.missiles < 1)
      setText(flares, f.flare > 0 ? `Flares ${Math.ceil(f.flare)}` : 'Flares  F')
      flares.classList.toggle('off', f.flare > 0)
      flares.classList.toggle('ready', f.incoming.length > 0 && f.flare <= 0)
      warn.hidden = !f.warning
      if (f.warning) setText(warn, f.warning)
      hurt.style.opacity = f.hurt.toFixed(2)
      cloud.style.opacity = f.cloud.toFixed(2)

      if (hintTimer > 0 && (hintTimer -= dt) <= 0) hint.classList.add('gone')
      if (comboTimer > 0 && (comboTimer -= dt) <= 0) combo.textContent = ''
      if (bannerTimer > 0 && (bannerTimer -= dt) <= 0) {
        banner.classList.remove('pop')
        banner.textContent = ''
      }
    },
    // Things destroyed in a row.
    combo(n, points, cash) {
      comboCash = n > 1 ? comboCash + cash : cash
      combo.replaceChildren()
      el('b', '', combo, n > 1 ? `x${n}` : '')
      el('span', '', combo, `+${points}  +$${comboCash}`)
      combo.classList.remove('pop')
      void combo.offsetWidth // restart the animation
      combo.classList.add('pop')
      combo.classList.toggle('hot', n >= 5)
      comboTimer = 2.6
    },
    hitMark: () => (hitFlash = 0.12),
    killMark: () => (killFlash = 0.45),
    banner(title, sub = '') {
      banner.textContent = title
      if (sub) el('small', '', banner, sub)
      banner.classList.remove('pop')
      void banner.offsetWidth // restart the animation
      banner.classList.add('pop')
      bannerTimer = 1.9
    },
    // Money earned. note: why it is less, or what for.
    // A new life: the picture opens up from white.
    wipe() {
      const d = el('div', 'hud-wipe', root)
      setTimeout(() => d.remove(), 700)
    },
    cash(amount, note = '') {
      const d = el('div', amount ? '' : 'none', null, amount ? `+$${amount}` : 'No pay')
      if (note) el('small', '', d, note)
      pops.append(d)
      while (pops.children.length > 3) pops.firstChild.remove()
      setTimeout(() => d.remove(), 2200)
      if (!amount) return
      money.classList.remove('bump')
      void money.offsetWidth // restart the animation
      money.classList.add('bump')
    },
    feed(line, mine) {
      const d = el('div', mine ? 'mine' : '', null, line)
      feed.prepend(d)
      while (feed.children.length > 5) feed.lastChild.remove()
      setTimeout(() => d.remove(), 5000)
    },
    hint(line, seconds = 9) {
      hint.textContent = line
      hint.classList.remove('gone')
      hintTimer = seconds
    },
    showDown(title, line) {
      cardTitle.textContent = title
      cardText.textContent = line
      card.hidden = false
    },
    hideDown: () => (card.hidden = true),
    // The round is over. rows as for board(), null to close.
    results(rows, boss = '') {
      results.hidden = !rows
      if (!rows) return
      const won = rows[0]?.me && rows[0].score > 0
      resultsTitle.textContent = boss === 'down' ? 'Airship destroyed!' : boss === 'away' ? 'The airship got away' : won ? 'You won the round!' : rows[0]?.score > 0 ? `${rows[0].name} wins the round` : 'Round over'
      resultsPay.textContent = ''
      resultsTable.replaceChildren(...rows.map((r, i) => {
        const tr = el('tr', r.me ? 'me' : '')
        el('td', '', tr, i ? String(i + 1) : '♛')
        const name = el('td', '', tr, r.name)
        if (r.bot) el('span', 'tag', name, 'BOT')
        el('td', '', tr, r.score.toLocaleString('en'))
        return tr
      }))
    },
    earned(cash, idle) {
      resultsPay.textContent = idle && !cash ? 'Fly for a minute to get paid' : `You earned $${cash.toLocaleString('en')}`
    },
    // rows: sorted [{ name, bot, me, score, kills, deaths }], or null to close.
    board(rows) {
      board.hidden = !rows
      if (!rows) return
      const table = el('table')
      const head = el('tr', '', table)
      for (const t of ['#', 'Pilot', 'Score', 'Downs', 'Lost']) el('th', '', head, t)
      rows.forEach((r, i) => {
        const tr = el('tr', r.me ? 'me' : '', table)
        el('td', '', tr, String(i + 1))
        const name = el('td', '', tr, r.name)
        if (r.bot) el('span', 'tag', name, 'BOT')
        if (r.prestige) el('span', 'tag title', name, `✦${r.prestige}`)
        if (r.level) el('span', 'tag', name, `Lv ${r.level}`)
        if (r.title) el('span', 'tag title', name, r.title)
        for (const n of [r.score, r.kills, r.deaths]) el('td', '', tr, String(n))
      })
      board.replaceChildren(table)
    },
    status(line) {
      status.hidden = !line
      if (line) setText(statusText, line)
    },
    fps(line) {
      fps.hidden = !line
      if (line) setText(fps, line)
    },
  }
}
