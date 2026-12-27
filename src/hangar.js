// The hangar: jets, upgrades, style, missions. It only asks; the server decides and answers with a new
// `profile`. Everything costs Cash.
import './hangar.css'
import { JETS, levelOf, MAX_LEVEL, UPGRADE_LEVELS, UPGRADES, upgradePrice, xpFor } from './shared/jets.js'
import { CRATE, LOOKS, lookOf } from './shared/looks.js'
import { DAILY_CASH } from './shared/goals.js'
import { LOG_STEP, LOG_TIERS, logGain, logTier, MASTERY_TIERS, masteryFor, masteryGain, masteryTier, onSale, PRESTIGE } from './shared/log.js'

const money = (n) => `$${n.toLocaleString('en')}`
const el = (tag, className, parent, text) => {
  const e = document.createElement(tag)
  if (className) e.className = className
  if (text !== undefined) e.textContent = text
  parent?.append(e)
  return e
}
const WHY = {
  cash: 'Not enough Cash yet', level: 'Your level is too low', owned: 'You already have this', offline: 'Could not reach your save. Try again in a moment',
  busy: 'One moment…', video: 'That video did not count. Try again later', max: 'Already at the top', used: 'One swap a day', none: 'No crates left',
}
const KINDS = { paint: 'Paint', trail: 'Contrail', boom: 'Explosion style', title: 'Title' }
const BOOMS = { 'b-confetti': '🎉', 'b-fireworks': '🎆', 'b-lightning': '⚡', 'b-bubbles': '🫧', 'b-shock': '💠', 'b-nova': '🌟' }

// ask(message); picture(jetId) -> canvas; onClose()
export function createHangar({ ask, picture, onClose, watch, canWatch }) {
  const root = el('div', '', document.body)
  root.id = 'hangar'
  root.hidden = true
  const panel = el('div', 'hangar-panel', root)
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-label', 'Hangar')
  const head = el('header', '', panel)
  const level = el('div', 'hangar-level', head)
  const purse = el('b', 'hangar-cash', head)
  const close = el('button', 'hangar-close', head, '✕')
  close.type = 'button'
  close.setAttribute('aria-label', 'Close')
  const tabs = el('nav', '', panel)
  const body = el('div', 'hangar-body', panel)
  const note = el('p', 'hangar-note', panel)
  note.setAttribute('role', 'status')
  const NAMES = ['Jets', 'Upgrades', 'Style', 'Missions', 'Progress']
  let tab = 'Jets'
  let s = null
  let cash = 0
  let xp = 0
  let waiting = false
  let noteTimer = 0
  const pictures = new Map()
  const tabButtons = NAMES.map((name) => {
    const b = el('button', '', tabs, name)
    b.type = 'button'
    b.addEventListener('click', () => {
      tab = name
      sure = false
      body.scrollTop = 0
      draw()
    })
    return b
  })
  const shut = () => {
    if (root.hidden) return
    root.hidden = true
    onClose()
  }
  close.addEventListener('click', shut)
  root.addEventListener('pointerdown', (e) => e.target === root && shut())

  function say(text, good) {
    note.textContent = text
    note.classList.toggle('good', !!good)
    clearTimeout(noteTimer)
    noteTimer = setTimeout(() => (note.textContent = ''), 5000)
  }
  function send(message) {
    if (waiting) return
    waiting = true
    setTimeout(() => (waiting = false), 6000) // the answer got lost
    ask(message)
  }
  const button = (parent, text, className, message) => {
    const b = el('button', `hangar-buy ${className}`, parent, text)
    b.type = 'button'
    if (message) b.addEventListener('click', () => send(message))
    else b.disabled = true
    return b
  }
  // The one button of a jet or a cosmetic.
  function deal(parent, item, owned, on, kind) {
    const what = kind === 'jet' ? 'jet' : 'look'
    if (on) return kind === 'jet' ? button(parent, 'Flying', 'on') : button(parent, 'Take off', 'on', { do: 'wear', kind, id: '' })
    if (owned) return button(parent, kind === 'jet' ? 'Fly' : 'Wear', 'have', { do: 'wear', kind, id: item.id })
    if (levelOf(xp) < item.level) return button(parent, `Level ${item.level} · ${money(item.price)}`, 'locked')
    return button(parent, money(item.price), cash < item.price ? 'short' : '', { do: 'buy', kind: what, id: item.id })
  }

  function drawJets() {
    const grid = el('div', 'hangar-grid', body)
    const top = { hp: 125, speed: 1.16, turn: 1.14, gun: 1 }
    for (const j of JETS) {
      const on = s.jet === j.id
      const card = el('article', on ? 'on' : '', grid)
      const frame = el('div', 'hangar-picture', card)
      const pic = pictures.get(j.id)
      if (pic) frame.append(pic)
      const h = el('h3', '', card, j.name)
      el('small', '', h, j.role)
      el('p', '', card, j.about)
      const stats = el('dl', '', card)
      for (const [name, v] of [['Health', j.hp / top.hp], ['Speed', j.speed / top.speed], ['Turning', j.turn / top.turn], ['Guns', j.gun / top.gun]]) {
        el('dt', '', stats, name)
        const bar = el('dd', '', stats)
        el('i', '', bar).style.width = `${Math.round(Math.max(0.12, (v - 0.6) / 0.4) * 100)}%`
      }
      deal(card, j, s.jets.includes(j.id), on, 'jet')
    }
    // One picture per frame, so opening the hangar does not stutter.
    const missing = JETS.find((j) => !pictures.has(j.id))
    if (missing) requestAnimationFrame(() => {
      if (root.hidden || pictures.has(missing.id)) return
      pictures.set(missing.id, picture(missing.id))
      if (tab === 'Jets') draw()
    })
  }
  function drawUpgrades() {
    el('p', 'hangar-lead', body, 'Upgrades work on every jet you fly. All ten steps make a part 15% better.')
    for (const u of UPGRADES) {
      const n = s.up[u.id]
      const row = el('div', 'hangar-row', body)
      const text = el('div', '', row)
      el('h3', '', text, u.name)
      el('p', '', text, u.about)
      const pips = el('div', 'hangar-pips', row)
      pips.setAttribute('aria-label', `${n} of ${UPGRADE_LEVELS}`)
      for (let i = 0; i < UPGRADE_LEVELS; i++) el('i', i < n ? 'on' : '', pips)
      const price = upgradePrice(n)
      if (n >= UPGRADE_LEVELS) button(row, 'Max', 'on')
      else button(row, money(price), cash < price ? 'short' : '', { do: 'buy', kind: 'upgrade', id: u.id })
    }
  }
  function drawStyle() {
    for (const kind in KINDS) {
      el('h2', '', body, KINDS[kind])
      const grid = el('div', 'hangar-grid small', body)
      for (const l of LOOKS.filter((x) => x.kind === kind && (onSale(x, s.month) || s.looks.includes(x.id)))) {
        const on = s.look[kind] === l.id
        const card = el('article', on ? 'on' : '', grid)
        const swatch = el('div', 'hangar-swatch', card, kind === 'boom' ? BOOMS[l.id] : kind === 'title' ? '★' : '')
        if (l.colors) swatch.style.background = `linear-gradient(120deg, ${l.colors[0]} 62%, ${l.colors[1]} 62%)`
        if (l.color) swatch.style.background = `linear-gradient(90deg, transparent, rgb(${l.color.map((c) => c * 255)}))`
        el('h3', '', card, l.name)
        deal(card, l, s.looks.includes(l.id), on, kind)
      }
    }
  }
  function drawMissions() {
    const { daily, missions } = s
    el('h2', '', body, 'Daily reward')
    const days = el('div', 'hangar-days', body)
    DAILY_CASH.forEach((n, i) => {
      const got = daily.claimed.includes(i)
      const open = i < daily.unlocked && !got
      const d = el('button', got ? 'got' : open ? 'open' : '', days)
      d.type = 'button'
      d.disabled = !open
      el('small', '', d, `Day ${i + 1}`)
      el('b', '', d, got ? '✓' : money(n))
      if (open) d.addEventListener('click', () => send({ do: 'daily', id: i }))
    })
    el('p', 'hangar-lead', body, 'Missing a day costs you nothing: the next one waits.')
    const list = (title, rows, swap) => {
      el('h2', '', body, title)
      rows.forEach((m, i) => {
        const row = el('div', `hangar-row mission${m.done ? ' done' : ''}`, body)
        const text = el('div', '', row)
        el('h3', '', text, m.text)
        const bar = el('div', 'hangar-bar', text)
        el('i', '', bar).style.width = `${(m.have / m.n) * 100}%`
        el('span', '', bar, m.done ? 'Done' : `${m.have} / ${m.n}`)
        el('b', '', row, `+${money(m.cash)}`)
        if (swap && !m.done) button(row, 'Swap', 'have', { do: 'swap', id: i })
      })
    }
    if (canWatch() && s.items?.length) {
      el('h2', '', body, 'Free with videos')
      for (const v of s.items) {
        const look = { 'comet-trail': 't-comet', 'aurora-paint': 'p-aurora' }[v.id]
        const row = el('div', 'hangar-row', body)
        const text = el('div', '', row)
        const h = el('h3', '', text, v.name)
        if (v.best) el('small', 'hangar-best', h, 'BEST')
        el('p', '', text, v.id === 'cash-boost' && s.boost > 0 ? `Running: ${Math.ceil(s.boost / 60000)} min left` : v.description)
        if (look && s.looks.includes(look)) button(row, 'Yours', 'on')
        else {
          const b = button(row, `🎬 ${s.videos[v.id] ?? 0}/${v.videos}`, 'have')
          b.disabled = false
          b.addEventListener('click', () => watch(v.id))
        }
      }
    }
    list('Today: all three earn a crate', missions.daily, missions.canRoll)
    list('This week', missions.weekly, false)
    el('h2', '', body, 'Crates')
    const row = el('div', 'hangar-row', body)
    const text = el('div', '', row)
    el('h3', '', text, s.crates === 1 ? '1 crate' : `${s.crates} crates`)
    el('p', '', text, `Chances: ${CRATE.map((c) => `${Math.round(c.chance * 100)}% ${c.look ? `a style item (${money(c.twice)} if you have it)` : money(c.cash)}`).join(', ')}`)
    if (s.crates) button(row, 'Open', '', { do: 'crate' })
    else button(row, 'Open', 'locked')
  }

  const prize = (g) => (g.look ? lookOf(g.look).name : g.crates ? 'Crate' : money(g.cash))
  let sure = false // prestige was pressed once
  function drawProgress() {
    el('h2', '', body, 'Flight Log: free for everybody, new each month')
    const n = logTier(s.log)
    const log = el('div', 'hangar-row', body)
    const lt = el('div', '', log)
    el('h3', '', lt, n >= LOG_TIERS ? 'All 40 steps done!' : `Step ${n} of ${LOG_TIERS}`)
    const bar = el('div', 'hangar-bar', lt)
    el('i', '', bar).style.width = `${n >= LOG_TIERS ? 100 : ((s.log % LOG_STEP) / LOG_STEP) * 100}%`
    el('span', '', bar, n >= LOG_TIERS ? 'Done' : `${money(s.log % LOG_STEP)} / ${money(LOG_STEP)} earned`)
    const strip = el('div', 'hangar-strip', body)
    for (let i = 1; i <= LOG_TIERS; i++) {
      const g = logGain(s.month, i)
      const d = el('div', `${i <= n ? 'got' : i === n + 1 ? 'next' : ''}${g.look ? ' big' : ''}`, strip)
      el('small', '', d, String(i))
      el('b', '', d, i <= n ? '✓' : prize(g))
    }
    strip.scrollLeft = Math.max(0, n - 1) * 74
    el('p', 'hangar-lead', body, 'Missed an item? It comes to the Style shop in the other months.')

    el('h2', '', body, 'Jet mastery: score points with a jet')
    for (const j of JETS.filter((x) => s.jets.includes(x.id))) {
      const have = Math.floor(s.mastery[j.id] ?? 0), t = masteryTier(have)
      const row = el('div', 'hangar-row', body)
      const text = el('div', '', row)
      el('h3', '', text, `${j.name}  ${t}/${MASTERY_TIERS}`)
      const m = el('div', 'hangar-bar', text)
      const from = masteryFor(t), to = masteryFor(Math.min(MASTERY_TIERS, t + 1))
      el('i', '', m).style.width = `${t >= MASTERY_TIERS ? 100 : ((have - from) / (to - from)) * 100}%`
      el('span', '', m, t >= MASTERY_TIERS ? 'Mastered' : `${have.toLocaleString('en')} / ${to.toLocaleString('en')}`)
      if (t < MASTERY_TIERS) el('b', '', row, prize(masteryGain(j.id, t + 1)))
    }

    el('h2', '', body, `Prestige ${s.prestige} of ${PRESTIGE.most}`)
    const row = el('div', 'hangar-row', body)
    const text = el('div', '', row)
    el('h3', '', text, `+${Math.round(PRESTIGE.cash * 100)}% Cash for good, and a ✦ beside your name`)
    el('p', '', text, 'You start again at level 1, and all five upgrades go back to 0. You keep your Cash, jets, styles, mastery and Flight Log.')
    if (s.prestige >= PRESTIGE.most) button(row, 'Max', 'on')
    else if (levelOf(xp) < MAX_LEVEL) button(row, `Level ${MAX_LEVEL}`, 'locked')
    else {
      const b = button(row, sure ? 'Yes, reset my level' : 'Prestige', sure ? 'short' : '')
      b.disabled = false
      b.addEventListener('click', () => {
        if (sure) send({ do: 'prestige' })
        sure = !sure
        draw()
      })
    }
  }

  function draw() {
    if (root.hidden) return
    const n = levelOf(xp)
    level.textContent = ''
    el('b', '', level, `Level ${n}`)
    const bar = el('span', 'hangar-bar', level)
    const from = xpFor(n)
    el('i', '', bar).style.width = `${Math.min(100, ((xp - from) / Math.max(1, xpFor(n + 1) - from)) * 100)}%`
    purse.textContent = money(cash)
    tabButtons.forEach((b, i) => {
      b.classList.toggle('on', NAMES[i] === tab)
      b.classList.toggle('dot', NAMES[i] === 'Missions' && news())
    })
    const at = body.scrollTop
    body.replaceChildren()
    if (!s) el('p', 'hangar-lead', body, 'Loading your hangar…')
    else ({ Jets: drawJets, Upgrades: drawUpgrades, Style: drawStyle, Missions: drawMissions, Progress: drawProgress })[tab]()
    body.scrollTop = at
  }
  const news = () => !!s && (s.crates > 0 || s.daily.claimed.length < s.daily.unlocked)

  return {
    get isOpen() { return !root.hidden },
    get profile() { return s },
    get news() { return news() },
    open() {
      root.hidden = false
      draw()
      close.focus({ preventScroll: true })
    },
    close: shut,
    say,
    setProfile(next) {
      s = next
      draw()
    },
    setMoney(c, x) {
      if (c === cash && x === xp) return
      cash = c
      xp = x
      draw()
    },
    answer(m) {
      waiting = false
      if (!m.ok) return say(WHY[m.why] ?? 'That did not work')
      const name = JETS.find((j) => j.id === m.id)?.name ?? lookOf(m.id)?.name
      if (m.do === 'video') say(m.result.given ? 'You got it!' : `${m.result.have} watched`, true)
      else if (m.do === 'crate') {
        const look = lookOf(m.result.look)
        say(look && !m.result.twice ? `You found: ${look.name} (${KINDS[look.kind].toLowerCase()})!` : `The crate had ${money(m.result.cash)}!`, true)
      } else if (m.do === 'daily') say(`+${money(m.result.cash)}`, true)
      else if (m.do === 'buy') say(m.kind === 'upgrade' ? 'Upgraded!' : `${name} is yours!`, true)
      else if (m.do === 'prestige') say('Prestige! Your level starts again', true)
      else if (m.kind === 'jet') say(`You fly the ${name} now`, true)
    },
  }
}
