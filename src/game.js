// One session: turns inputs into flight steps, server messages into jets, and both into a frame.
import { CanvasTexture, DynamicDrawUsage, InstancedMesh, Object3D, Sprite, SpriteMaterial, SRGBColorSpace, Vector3 } from 'three'
import { inputState, press, resetAim, stepInput, updateInput } from './input.js'
import { createFlightCamera } from './flightCamera.js'
import { Predictor } from './net/predict.js'
import { TickClock, Track } from './net/interp.js'
import { createBaseGuns } from './render/base.js'
import { createLife } from './render/life.js'
import { createDebris } from './render/debris.js'
import { createSmash } from './render/smash.js'
import { BREAKS } from './shared/breakables.js'
import { erupting } from './shared/targets.js'
import * as bloxity from './bloxity.js'
import { createBossView } from './render/boss.js'
import { bossPart } from './shared/boss.js'
import { lastZone, ZONE } from './shared/damage.js'
import { PAINT_CHIPS, prepare } from './render/wreck.js'
import { getMap, mapOfRound, ROTATION } from './shared/maps.js'
import { PAINTS } from './config.js'
import { nextGoal } from './goal.js'
import { JETS, levelOf } from './shared/jets.js'
import { LOOKS, lookOf } from './shared/looks.js'
import { createWalk } from './deck/walker.js'
import { JetView, missileGeometry, missileMaterial } from './render/jet.js'
import { play, updateAudio } from './audio/audio.js'
import { gunDirection, pickAssist } from './shared/combat.js'
import { baseDistance } from './shared/map.js'
import { isBoosting, seaUnder } from './shared/flight.js'
import { clamp, forward, lerp } from './shared/math.js'
import { AA, ARENA, ASSIST, BASE, BTN, GROUND, GUN, HEALTH, ROUND, STEP, WING } from './shared/tuning.js'

const FLAG = { ALIVE: 1, FIRING: 2, BOOSTING: 4, PROTECTED: 8, BRAKING: 16, GROUND: 32 } // server schema/SkyState.ts
const TIP = new Vector3()
const BUBBLE = { CanvasTexture, Sprite, SpriteMaterial, SRGBColorSpace }
const TRAIL_COLOR = [1, 1, 1]
const MAX_MISSILES = 32
const BIG = { arch: 'The arch is down!', lighthouse: 'Lighthouse down!', cargo: 'Freighter sunk!', carrier: 'Carrier sunk!', tower: 'Tower blown open!' }
const STREAK_NAMES = { 3: 'On fire!', 5: 'Unstoppable!', 8: 'Sky legend!', 12: 'GODLIKE!' }

// drive: optional, fn(flight state, input) -> input, flies the own jet instead of the player.
export function createGame({ hangar, scene, camera, map, mapView, onMap, fx, shadows, sun, rich, hud, touchUi, net, preset, loadPilot, drive, wrecks }) {
  const predictor = new Predictor()
  const clock = new TickClock()
  const cam = createFlightCamera(camera, map)
  const pilots = new Map() // id -> what we know and draw of one pilot
  const missiles = new Map()
  const missileMesh = new InstancedMesh(missileGeometry, missileMaterial, MAX_MISSILES)
  missileMesh.instanceMatrix.setUsage(DynamicDrawUsage)
  missileMesh.frustumCulled = false
  missileMesh.count = 0
  scene.add(missileMesh)
  const walk = createWalk(scene) // the player on foot
  const baseGuns = createBaseGuns(scene, map, fx, play)
  const baseTargets = map.bases.map(() => [])
  let world = createLife(scene, map, fx, play)
  // Scenery that breaks.
  const debris = createDebris(scene, map, fx, play, rich ? 260 : 90)
  const heavy = (x, y, z, k) => {
    const far = Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z)
    if (far < 700) cam.shake(k * (1 - far / 700))
  }
  let smash = createSmash(map, mapView, fx, play, debris, rich, heavy)
  wrecks.onLand((x, z, r) => smash.scorch(x, z, r))
  const boss = createBossView(scene, fx, play)
  const clearView = (a, b) => map.clear(a, b)
  const jets = [] // places of the jets close enough to startle birds
  const busy = map.bases.map(() => 0) // what the crew of each base has to do
  let quake = 0
  // For the sound: what is below, and how the own jet flies.
  const heard = { height: 0, land: false }
  const ownSound = { speed: 0, boosting: false, pull: 0, vx: 0, vy: 0, vz: 0 }
  let boomed = false
  const dummy = new Object3D()
  dummy.rotation.order = 'YXZ'

  const pose = { x: 0, y: 400, z: 1500, yaw: 0, pitch: 0, roll: 0, bank: 0, speed: 120 } // own jet, as drawn
  const still = { get x() { return pose.x }, get y() { return pose.y }, get z() { return pose.z }, vx: 0, vy: 0, vz: 0 }
  const gun = { x: 0, y: 0, z: 0 }
  const nose = { x: 0, y: 0, z: 0 }
  let me = null // the last `me` message
  let life = -1
  let alive = false
  let wreck = null // what is left of the own jet, while it is watched
  let dying = 0 // s until the death screen: the own jet is still falling
  let fell = 0 // s since it was hit
  let landed = false // and the fall is over
  let card = null // what the death screen will say
  let death = null // Bloxity's death screen while we are down
  let met = false // everybody who was here before us has been reported
  const round = { over: false, left: 0, no: 0, rush: false, leader: '' }
  let mapIs = 0 // the map that is drawn: the server may be ahead for a moment
  let owed = 0 // s of flight still to simulate
  let time = 0
  let onTarget = null
  let hurtGlow = 0
  let cloudGlow = 0
  let slow = 0 // s of slow motion left (effects only)
  let fight = 0 // s the combat music still plays
  let lockBeep = 0
  let warnBeep = 0
  let whooshWait = 0
  let hullBeep = 0
  let smashCash = 0 // of the thing just destroyed
  let smokeWait = 0
  let volcanoWait = 0
  let wasBoosting = false
  let wasGround = GROUND.AIR
  let leftHome = false // LAND is offered from the first time we leave the base
  let action = '' // what the G key would do now
  let safe = false // inside the own base: out of reach, guns off
  let danger = 0 // 1 = close to another base's guns, 2 = under their fire
  let wasHot = 0
  let boardOpen = false
  let boardShown = false
  let boardWait = 0
  let hinted = false
  let walked = false
  let ownAvatar = null
  let ownPilot = null
  bloxity.onEmote((clip) => {
    if (clip) ownPilot?.emote.play(clip)
    else ownPilot?.emote.stop()
  })
  bloxity.onChat((m) => {
    const from = String(m.userId ?? '').replace(/^legion_/, '')
    for (const p of pilots.values()) if (from && p.user === from && !p.leader && p.shown) {
      const foot = own(p.id) && walk.on
      bloxity.attachBubble(BUBBLE, foot ? walk.body : p.view.root, m, foot ? 1 : 4.5, foot ? 3.4 : 10)
    }
  })
  loadPilot((pilot) => {
    ownPilot = pilot
    ownAvatar = pilot.group
    walk.setPilot(pilot)
    pilots.get(net.id)?.view.setAvatar(pilot.group)
  })

  const own = (id) => id === net.id
  const home = () => map.bases[pilots.get(net.id)?.base ?? 0]
  // A duplicate has its owner's name in the state.
  const nameOf = (id) => {
    const p = pilots.get(id)
    return !p ? 'someone' : p.leader ? `${p.name}'s duplicate` : p.name
  }
  // On our side: ourselves and our duplicates.
  const friendly = (p) => boss.here || own(p.id) || p.leader === net.id

  // Jet and cosmetics come as places in the lists of jets.js and looks.js.
  const jetId = (s) => JETS[s.jet]?.id ?? 'sparrow'
  const bases5 = PAINTS.length - LOOKS.filter((l) => l.kind === 'paint').length
  const paintOf = (s) => (s.paint ? bases5 + s.paint - 1 : s.base)
  function dress(p, s) {
    p.level = s.level
    p.prestige = s.prestige
    p.user = s.user
    p.maxHp = s.maxHp || p.maxHp
    p.boom = LOOKS[s.boom - 1]?.id ?? ''
    p.title = LOOKS[s.title - 1]?.name ?? ''
    const trail = LOOKS[s.trail - 1]?.color ?? TRAIL_COLOR
    for (const t of p.trails) if (t) t.color = trail
    const paint = paintOf(s), jet = jetId(s)
    prepare(paint, jet)
    if (p.view.look === `${jet}/${paint}`) return
    const was = p.view
    p.dressed = false
    if (own(p.id)) was.setAvatar(null)
    scene.remove(was.root)
    was.dispose()
    p.view = new JetView(paint, own(p.id), jet)
    p.view.root.visible = false
    scene.add(p.view.root)
    if (own(p.id) && !walk.on) p.view.setAvatar(ownAvatar)
    p.span = p.view.span
  }

  // Where a point on the jet of p is moving, m/s, into nose.
  function drift(p) {
    const o = own(p.id) ? pose : p.pose
    forward(o.yaw, o.pitch, nose)
    nose.x *= o.speed
    nose.y *= o.speed
    nose.z *= o.speed
  }
  // Somebody lost health: seen on the jet itself, by everybody.
  function struck(p, share, zone) {
    if (!p.shown || document.hidden || p.dist > 900) return
    const big = share > 0.25
    p.view.struck(zone, share)
    if (own(p.id)) cam.jolt(zone === ZONE.LEFT ? -1 : zone === ZONE.RIGHT ? 1 : Math.random() < 0.5 ? -0.5 : 0.5, big ? 1 : 0.3)
    drift(p)
    p.view.spot(zone, TIP, 1)
    fx.struck(TIP.x, TIP.y, TIP.z, nose.x, nose.y, nose.z, PAINT_CHIPS(paintIndex(p)).color, big)
    if (!own(p.id)) play.clank(TIP.x, TIP.y, TIP.z)
  }
  const paintIndex = (p) => Number(p.view.look.split('/')[1])
  // Parts that came off or are back, smoke and fire of a hurt jet.
  function wear(p, o) {
    const d = p.view.damage
    if (d.off.length || d.on.length) {
      drift(p)
      if (p.dist < 700 && !document.hidden) {
        for (const kind of d.off) wrecks.loose(kind, o, paintIndex(p), p.view.id)
        if (d.off.length) play.tear(o.x, o.y, o.z)
        if (d.on.length) {
          for (const kind of d.on) {
            p.view.spot(kind.startsWith('t') || kind.startsWith('a') || kind.startsWith('fl') ? (kind.endsWith('R') ? ZONE.RIGHT : ZONE.LEFT) : ZONE.TAIL, TIP)
            fx.glint(TIP.x, TIP.y, TIP.z, nose.x, nose.y, nose.z)
          }
          if (own(p.id)) play.mend(0, 0, 0, 1)
        }
      }
      d.off.length = d.on.length = 0
    }
    const health = p.hp / p.maxHp, burning = health < 0.2 && !!p.dressed
    if (p.burning && !burning) {
      drift(p)
      p.view.spot(d.worst, TIP)
      fx.douse(TIP.x, TIP.y, TIP.z, nose.x, nose.y, nose.z)
    }
    p.burning = burning
    if (health >= 0.45 || smokeWait > 0) return
    p.view.spot(d.worst, TIP)
    if (!burning) return fx.smoke(TIP.x, TIP.y + 0.3, TIP.z, true)
    drift(p)
    fx.burn(TIP.x, TIP.y, TIP.z, nose.x, nose.y, nose.z, 0.5)
  }

  function dropPilot(id, p) {
    scene.remove(p.view.root)
    p.view.dispose()
    if (own(id)) p.view.setAvatar(null)
    for (const t of p.trails) fx.trails.give(t)
    pilots.delete(id)
  }

  // --- From the server -------------------------------------------------------------------
  function onPatch(state) {
    const now = performance.now()
    clock.onPatch(state.tick, now)
    round.over = !!state.over
    round.left = state.left ?? 0
    round.no = state.round ?? 1
    onMap?.(state.map ?? 0)
    const rush = ROUND.on && !round.over && round.left > 0 && round.left <= ROUND.rush
    if (rush && !round.rush && round.no) {
      hud.banner('Final Rush!', 'Double score')
      play.streak(5)
    }
    round.rush = rush
    for (const [id, s] of state.pilots) {
      let p = pilots.get(id)
      if (!p) {
        p = {
          id, name: s.name, bot: s.bot, leader: s.leader, maxHp: s.maxHp || (s.leader ? WING.health : HEALTH.max), base: s.base, track: new Track(), view: new JetView(paintOf(s), own(id), jetId(s)), pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0 },
          life: -1, flags: 0, hp: 0, score: 0, kills: 0, deaths: 0, streak: 0, gone: false, shown: false, dist: 0, shotWait: 0,
          trails: [fx.trails.take(TRAIL_COLOR, 0.55), fx.trails.take(TRAIL_COLOR, 0.55)], seen: false, seenWait: Math.random() * 0.3,
        }
        if (own(id)) p.view.setAvatar(ownAvatar)
        p.view.root.visible = false
        scene.add(p.view.root)
        pilots.set(id, p)
        if (!s.bot && !s.leader && !own(id)) bloxity.reportPlayer(s.name, !met)
      }
      dress(p, s)
      if (p.name !== s.name) {
        p.name = s.name // the account's name, once it is known
        p.baseLabel = ''
      }
      if (p.life !== s.life) {
        p.life = s.life
        p.gone = p.dressed = p.burning = false
        p.track.clear()
        for (const t of p.trails) if (t) t.count = 0
      }
      const lost = p.dressed && s.flags & FLAG.ALIVE ? p.hp - s.hp : 0
      p.flags = s.flags
      p.hp = s.hp
      if (s.flags & FLAG.ALIVE) {
        p.view.damage.set(s.hp / p.maxHp, s.wounds ?? 0, !p.dressed)
        p.dressed = true
        if (lost > 0.5) struck(p, lost / p.maxHp, lastZone(s.wounds ?? 0))
      }
      p.score = s.score
      p.kills = s.kills
      p.deaths = s.deaths
      p.streak = s.streak
      if (s.flags & FLAG.ALIVE) p.track.push(state.tick, s)
    }
    if (pilots.has(net.id)) met = true
    let top = 0
    round.leader = ''
    for (const [id, p] of pilots) {
      if (!state.pilots.has(id)) dropPilot(id, p)
      else if (!p.leader && p.score > top) {
        top = p.score
        round.leader = id
      }
    }
    world.targets.setMask(state.targets ?? -1)
    if ((state.map ?? 0) === mapIs) smash.set(state.broken)
    boss.set(state.boss ?? '')

    for (const [id, s] of state.missiles) {
      let o = missiles.get(id)
      if (!o) {
        o = { track: new Track(), pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0 }, owner: s.owner, target: '', shown: false, smoke: 0, dist: 0 }
        missiles.set(id, o)
      }
      o.target = s.target
      o.track.push(state.tick, { x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: s.pitch, speed: 290 })
    }
    for (const id of missiles.keys()) if (!state.missiles.has(id)) missiles.delete(id)
  }

  function onMe(m) {
    const fresh = m.life !== life
    me = m
    if (fresh || m.alive) predictor.reconcile(m.s, m.ack, fresh)
    if (fresh) {
      life = m.life
      walk.leave()
      wasGround = m.s[18] // parked, or in the air after a revive
      owed = 0
      resetAim(predictor.state.yaw)
      cam.snap()
      hud.hideDown()
      closeDeath()
      wreck = card = null
      dying = 0
      if (!reviving) revived = 0
      reviving = false
      hud.wipe()
      play.spawn()
      if (!hinted && m.s[18]) hud.hint('Welcome to your base! Launch when you are ready', 8)
    }
    alive = m.alive
  }

  // In the cockpit only the arms and the head move; the seat takes over again when it ends.
  let waving = false
  function wave(dt) {
    if (walk.on || !ownPilot) return (waving = false)
    const on = ownPilot.emote.update(dt, { seated: true })
    if (waving && !on) ownPilot.sit()
    waving = on
  }

  // Videos: the token goes to the server, which decides.
  let watching = false
  async function watch(kind, id) {
    if (watching) return
    watching = true
    const r = await bloxity.watchVideo(kind, id)
    watching = false
    if (r.token) net.ask({ revive: 'revive', item: 'video', cash: 'double' }[kind], { id, token: r.token })
    else {
      const text = r.wait ? `Next video in ${r.wait} s` : 'No video right now, try again later'
      if (hangar.isOpen) hangar.say(text)
      else hud.feed(text, true)
    }
    return !!r.token
  }

  function closeDeath() {
    death?.hide()
    death = null
  }
  function showCard() {
    if (card) hud.showDown(...card)
    card = null
  }
  // The own jet falls for about two seconds before anything covers it.
  function watchFall(dt) {
    if (dying <= 0) return
    fell += dt
    dying -= dt
    if (!landed && wreck?.done) {
      landed = true
      dying = Math.max(0.9, 2.2 - fell) // the last blast is seen, too
    } else if (!landed && dying <= 0 && fell < 4.6) dying = 0.01 // not in the middle of the fall
  }
  // Down: the player says when to go on, as soon as Bloxity's countdown and the server allow it.
  function waitForRespawn() {
    const down = !!me && !alive && !round.over
    inputState.falling = down && dying > 0 && fell > 0.7 // not the click that was meant for the guns
    if (down && dying > 0) {
      if (inputState.skip) dying = 0
      inputState.skip = inputState.respawn = inputState.revive = false
      frame.wait = -1
      frame.canRevive = false
      if (dying > 0) return
    }
    if (down) showCard()
    inputState.dead = down
    if (down && !death) {
      death = bloxity.openDeathScreen()
      if (document.pointerLockElement) document.exitPointerLock() // the button needs the cursor
    } else if (!down && death) closeDeath()
    frame.wait = down ? Math.max(death.left, me.respawn, 0) : -1
    if (inputState.respawn && down && frame.wait <= 0 && !asking && death.respawn()) {
      asking = true
      death = { left: 0, respawn: () => false, hide() {} } // Bloxity has closed it
      net.ask('respawn')
    }
    if (!down) asking = false
    frame.canRevive = down && !asking && !watching && !reviving && bloxity.canWatch() && (hangar.profile?.revives ?? 1) > revived
    if (inputState.revive && frame.canRevive) watch('revive').then((ok) => (reviving = !!ok))
    inputState.revive = false
    if (reviving) hud.hideDown()
    frame.reviving = reviving
    inputState.respawn = false
  }
  let asking = false
  let reviving = false // the server is checking the video
  let revived = 0 // since the last ordinary respawn

  // In a hidden tab time stands still for the effects: they would all go off together on return.
  function boom(x, y, z, size) {
    if (document.hidden) return
    const land = map.heightAt(x, z)
    fx.explosion(x, y, z, size, Math.max(0, land), land < 0)
  }

  function onEvent(type, d) {
    if (type === 'hit') {
      hits++
      hud.hitMark()
      play.hit()
      fight = 5
      const part = bossPart(d.id)
      if (part >= 0) {
        boss.hit(part)
        const m = boss.where(part)
        if (m) fx.spark(m.x, m.y, m.z)
        return
      }
      if (d.target >= 0) { // a jet shows it itself: struck()
        const t = world.targets.where(d.target)
        world.targets.hit(d.target)
        fx.spark(t.x, t.y, t.z)
      } // scenery shows its bullets itself: smash.shoot
    } else if (type === 'hurt') {
      if (d.weapon === 'water') cam.shake(0.8)
      if (d.weapon === 'missile') play.hurtBig()
      else play.hurt()
      fight = 6
      if (d.weapon === 'boss') boss.shootAt(pose.x, pose.y, pose.z)
      hurtGlow = Math.min(1, hurtGlow + (d.weapon === 'missile' ? 0.9 : 0.35))
      cam.shake(d.weapon === 'missile' ? 1.2 : 0.4)
    } else if (type === 'boom') {
      boom(d.x, d.y, d.z, 0.55)
      smash.scorch(d.x, d.z, map.heightAt(d.x, d.z) > d.y - 12 ? 9 : 0)
      play.explosion(d.x, d.y, d.z, 0.7)
    } else if (type === 'flare') {
      const p = pilots.get(d.id)
      if (!p || document.hidden) return
      const at = own(d.id) ? pose : p.pose
      forward(at.yaw, at.pitch, nose)
      fx.flares(at, nose.x, nose.y, nose.z)
      if (own(d.id)) play.flare()
    } else if (type === 'bonus') {
      play.bonus()
      if (d.kind === 'close') {
        play.whoosh()
        hud.banner('Close call!', `+${d.points} points`)
      } else hud.banner(d.name, `Stunt route  +${d.points} points`)
    } else if (type === 'boss') {
      if (d.state === 'come') {
        hud.banner('Boss airship!', 'Everybody against it. Shoot its turrets and engines')
        play.streak(5)
      } else hud.banner(d.state === 'down' ? 'The sky is yours again' : 'The airship got away', 'Everybody for themselves')
    } else if (type === 'part') {
      boss.pop(d.i)
      const name = boss.where(d.i)?.name
      if (name === 'Core') {
        hud.banner('Airship destroyed!', `Last hit: ${nameOf(d.by)}`)
        play.streak(8)
      } else {
        play.takedown()
        hud.banner(`${name} destroyed!`, boss.left > 1 ? `${boss.left - 1} to go, then the core` : 'The core is open!')
      }
    } else if (type === 'results') {
      hud.hideDown()
      hud.results(d.rows.map((r) => ({ ...r, me: own(r.id) })), d.boss)
      if (own(d.rows[0]?.id) && d.rows[0].score > 0) play.streak(8)
      else play.bonus()
    } else if (type === 'revive') {
      if (d.ok) revived++
      else {
        reviving = false
        hud.feed('That video did not count', true)
      }
    } else if (type === 'profile') hangar.setProfile(d)
    else if (type === 'shop') {
      hangar.answer(d)
      if (d.ok) play.bonus()
      else play.denied()
    } else if (type === 'mission') {
      hud.banner(/mastery|Flight Log/.test(d.text) ? 'Next step!' : 'Mission done!', d.crates ? `${d.text}: a crate` : d.look ? `${d.text}: ${lookOf(d.look).name}` : `${d.text}  +$${d.cash}`)
      play.streak(3)
    } else if (type === 'earned') hud.earned(d.cash, d.idle)
    else if (type === 'round') {
      hud.results(null)
      if (d.boss) {
        hud.banner('Boss airship!', 'Everybody against it. Shoot its turrets and engines')
        play.streak(5)
      } else hud.banner(`Round ${d.no}`, ROTATION.length > 1 ? `${getMap(mapOfRound(d.no)).name}: highest score wins` : 'Highest score wins')
    } else if (type === 'cash') {
      if (d.kind === 'smash') return void (smashCash = d.amount) // shown with the combo
      if (d.amount) play.cash()
      hud.cash(d.amount, d.repeat ? 'same player again' : { assist: 'assist', balloon: 'balloon', tank: 'fuel tank', cargo: 'cargo', smash: 'demolition', demolisher: 'most destruction', round: 'for taking part', win: 'you won!', part: 'airship part', boss: 'airship down', final: 'last hit', flight: 'time in the air', double: 'round doubled' }[d.kind] ?? '')
    } else if (type === 'break') {
      smash.smash(d, pilots.get(d.by)?.boom)
    } else if (type === 'smash') {
      play.combo(d.n)
      hud.combo(d.n, d.points, smashCash)
      if (d.big) hud.banner(BIG[map.breakables[d.i]?.kind] ?? 'Demolition!', `+${d.points} points`)
      else if (d.n === 5 || (d.n >= 10 && d.n % 10 === 0)) {
        hud.banner('Demolition!', `${d.n} in a row`)
        play.streak(d.n >= 10 ? 8 : 5)
      }
    } else if (type === 'demolisher') {
      const mine = own(d.id)
      hud.feed(`★ Most destruction: ${nameOf(d.id)}`, mine)
      if (mine) hud.banner('Master of disaster!', 'Most destruction of all')
    } else if (type === 'pop') {
      if (!document.hidden) world.targets.pop(d.i)
    } else if (type === 'down') onDown(d)
  }

  function onDown(d) {
    const victim = pilots.get(d.id)
    const at = own(d.id) ? pose : (victim?.shown && victim.pose) || d
    if (victim && !document.hidden) {
      const [jet, paint] = victim.view.look.split('/')
      const w = wrecks.start(d, at, Number(paint), jet, Math.hypot(at.x - camera.position.x, at.y - camera.position.y, at.z - camera.position.z), victim.view.damage.missing)
      if (own(d.id)) wreck = w
    } else if (!victim) {
      boom(at.x, at.y, at.z, 1.25)
      play.explosion(at.x, at.y, at.z, 1.3)
    }
    if (victim) victim.gone = true
    const party = !document.hidden && pilots.get(d.by)?.boom
    if (party) fx.celebrate(party, at.x, at.y, at.z)
    const mine = own(d.by) || own(d.id) || victim?.leader === net.id
    const by = d.byWing ? `${nameOf(d.by)}'s duplicate` : nameOf(d.by)
    if (d.weapon === 'debris') hud.feed(d.by ? `${by} ▼ ${nameOf(d.id)}` : `${nameOf(d.id)} was crushed`, mine)
    else if (d.weapon === 'boss') hud.feed(`Airship ▸ ${nameOf(d.id)}`, mine)
    else if (!d.by && d.weapon === 'aa') hud.feed(`${nameOf(d.baseOf)}'s base ▸ ${nameOf(d.id)}`, mine || own(d.baseOf))
    else if (d.by) hud.feed(`${by} ${d.weapon === 'missile' ? '▲' : d.weapon === 'crash' ? '↯' : '▸'} ${nameOf(d.id)}`, mine)
    else hud.feed(`${nameOf(d.id)} crashed`, mine)
    if (d.streak >= 5 && !own(d.by)) hud.feed(`★ Bounty on ${nameOf(d.by)}: ${d.streak} in a row`, false)
    if (own(d.by) && (d.byWing || victim?.leader)) {
      // Smaller news: a duplicate did it, or a duplicate is what went down.
      play.bonus()
      if (!d.byWing) hud.killMark()
      hud.banner(d.byWing ? 'Your duplicate got one!' : 'Duplicate down!', nameOf(d.id))
    } else if (own(d.by)) {
      play.takedown()
      hud.killMark()
      slow = 0.08
      const extra = [d.payback && 'Payback', d.bounty && 'Bounty collected', STREAK_NAMES[d.streak]].filter(Boolean)
      hud.banner(extra.length ? extra.join('  ·  ') : 'Takedown!', nameOf(d.id))
      if (d.streak) play.streak(d.streak)
    } else if (d.assists.includes(net.id)) {
      play.bonus()
      hud.banner('Assist', nameOf(d.id))
    }
    if (victim?.leader === net.id) hud.feed(`Your duplicate is back in ${WING.respawn} s`, true)
    if (own(d.id) && !round.over) {
      alive = false
      cam.shake(1.6)
      slow = 0.1
      fell = 0
      landed = false
      dying = wreck ? 2.2 : 0
      inputState.skip = false
      if (wreck) hud.hint(inputState.touch ? 'Tap to skip' : 'Space or click to skip', 2.4)
      const say = (...text) => (card = text)
      if (d.weapon === 'boss') return say('The airship got you', 'Keep moving, and come at it from where its turrets are gone')
      if (d.weapon === 'debris') return say('Crushed!', d.by ? `${by} dropped it on you` : 'Keep away from things that are falling')
      const how = { guns: 'with guns', missile: 'with a missile', crash: 'You hit the scenery', aa: 'with help from base guns' }[d.weapon]
      const bot = pilots.get(d.by)?.bot ? ' (bot)' : ''
      if (!d.by && d.weapon === 'aa') say('Base guns got you', 'Stay outside the red ring around other bases')
      else if (!d.by && map.heightAt(d.x, d.z) < 0 && d.y < 14) say('You hit the water', 'At this speed the sea is as hard as the ground')
      else if (!d.by) say('You crashed', 'Pull up a little earlier next time')
      else say(`${by}${bot} got you`, d.weapon === 'crash' ? `${how} while under fire` : how)
    }
  }

  // On the runway and during the automatic take-off.
  function taxi(input, s) {
    if (walk.on) input.buttons = 0
    if (s.ground === GROUND.PARKED && input.buttons & BTN.LAUNCH) {
      play.boost()
      cam.shake(0.8)
    }
    if (s.ground === GROUND.ROLLING) {
      forward(s.yaw, 0, nose)
      fx.steam(s.x - nose.x * 7, BASE.deck + 0.6, s.z - nose.z * 7, nose.x * s.speed, nose.z * s.speed)
    }
    predictor.step(input)
    net.send(input)
    wasBoosting = s.ground === GROUND.ROLLING
  }
  // The stick is ours. Seen per frame, not per step: the server's answer can be what ends the take-off.
  function airborne(s) {
    leftHome = false
    resetAim(s.yaw, s.pitch)
    if (hinted) return
    hinted = true
    if (me.xp === 0) return (lesson = 0) // taught one thing at a time
    hud.hint(inputState.touch ? 'Left thumb steers. Point at a jet and the guns fire by themselves' : 'Mouse steers, left button fires, right button launches a missile. Click to lock the mouse', 12)
  }

  // The first flight: each line stays until it has been done, or for a while.
  const LESSONS = [
    { text: () => (inputState.touch ? 'Left thumb steers your jet' : 'Move the mouse to steer. Click to lock it'), done: () => turned > 1.2 },
    { text: () => (inputState.touch ? 'Point at a jet: the guns fire by themselves' : 'Hold the left button to shoot'), done: () => hits > 0 },
    { text: () => (inputState.touch ? 'Keep a jet in the circle until it locks, then tap the missile' : 'Keep a jet in the circle until it locks, then right click'), done: () => fired > 0 },
    { text: () => (inputState.touch ? 'A missile is after you? Tap the flares' : 'A missile is after you? Press F for flares'), done: () => flared > 0 },
    { text: () => 'Fly home and press LAND to repair and visit the hangar', done: () => false },
  ]
  let lesson = -1
  let doubled = false // this round's Cash
  let lessonTime = 0
  let turned = 0, hits = 0, fired = 0, flared = 0
  function teach(dt) {
    if (lesson < 0 || !alive || predictor.state.ground) return
    turned += (Math.abs(predictor.state.yawRate) + Math.abs(predictor.state.pitchRate)) * dt
    const now = LESSONS[lesson]
    if (lessonTime === 0) hud.hint(now.text(), 30)
    lessonTime += dt
    if (lessonTime < 2.5 || !(now.done() || lessonTime > 28)) return
    lessonTime = 0
    if (++lesson >= LESSONS.length) {
      lesson = -1
      hud.hint('', 0.01)
    } else play.bonus()
  }

  // --- Simulation steps ----------------------------------------------------------------------
  function fly(view) {
    let input = stepInput(inputState.touch && !!onTarget, view)
    if (drive) input = drive(predictor.state, input) // the benchmark flies
    const s = predictor.state
    if (s.ground) return taxi(input, s)
    if (baseDistance(home(), s) < AA.range) input.buttons &= ~BTN.FIRE // the server does the same
    if (input.buttons & 2 && !(me.lockT >= 0.999 && me.missiles > 0)) play.denied()
    else if (input.buttons & 2) {
      play.missile()
      fired++
    }
    if (input.buttons & BTN.FLARE) flared++
    const wasRolling = s.rollT > 0
    const shot = predictor.step(input)
    net.send(input)
    if (shot) {
      fight = Math.max(fight, 3)
      play.gun()
      // Tracers leave at once; whether they hit is the server's answer.
      gunDirection(s, input.aimYaw, input.aimPitch, gun)
      const t = onTarget
      if (t) {
        const len = Math.hypot(t.x - s.x, t.y - s.y, t.z - s.z)
        gun.x = (t.x - s.x) / len
        gun.y = (t.y - s.y) / len
        gun.z = (t.z - s.z) / len
      }
      const spread = () => (Math.random() - 0.5) * 0.034
      const x = gun.x + spread(), y = gun.y + spread(), z = gun.z + spread()
      const len = Math.hypot(x, y, z)
      const from = [pose.x + gun.x * 12, pose.y + gun.y * 12 - 1.6, pose.z + gun.z * 12, x / len, y / len, z / len]
      fx.shoot(...from, smash.shoot(...from))
    }
    if (!wasRolling && s.rollT > 0) play.roll()
    const boosting = isBoosting(s, input)
    if (boosting && !wasBoosting) play.boost()
    wasBoosting = boosting
    if (s.hot && !wasHot) play.overheat()
    wasHot = s.hot
  }

  // --- One frame -----------------------------------------------------------------------------------
  const targets = [] // enemies in sight, reused every frame
  const incoming = []
  // Markers over the home bases; the names follow whoever owns them now.
  const bases = map.bases.map((b) => ({ index: b.index, x: b.x, y: BASE.deck + 48, z: b.z, dist: 0, mine: false, label: '' }))
  const shownBases = []
  function markBases() {
    shownBases.length = 0
    for (const p of pilots.values()) {
      const b = bases[p.base]
      if (!b || p.leader) continue
      b.mine = own(p.id)
      b.dist = Math.hypot(b.x - camera.position.x, b.z - camera.position.z)
      if (b.dist < (b.mine ? 250 : 0) || (!b.mine && b.dist > 1600)) continue
      b.label = b.mine ? 'Your base' : (p.baseLabel ||= `${p.name}'s base`)
      shownBases.push(b)
    }
  }
  const padsTaken = [false, false]
  const nobody = []
  const jetMark = { x: 0, y: 0, z: 0, dist: 0 }
  const friends = [] // our duplicates in the air
  const frame = { targets, friends, incoming, bases: shownBases, nose: { x: 0, y: 0, z: 0 }, aim: { x: 0, y: 0, z: 0 } }

  function drawPilot(p, dt, fxDt, renderTick) {
    const mine = own(p.id)
    const flying = mine ? alive : !!(p.flags & FLAG.ALIVE) && !p.gone && p.track.sample(renderTick, p.pose)
    p.shown = !!flying
    p.view.root.visible = p.shown
    if (!flying) {
      for (const t of p.trails) if (t) t.alpha = Math.max(0, t.alpha - fxDt * 2)
      return
    }
    const o = mine ? pose : p.pose
    p.dist = Math.hypot(o.x - camera.position.x, o.y - camera.position.y, o.z - camera.position.z)
    const ground = mine ? predictor.state.ground > 0 : !!(p.flags & FLAG.GROUND)
    const parked = ground && o.speed < 1
    const boosting = mine ? wasBoosting : !!(p.flags & FLAG.BOOSTING) || (ground && !parked)
    p.view.update(o, dt, time, {
      boosting,
      ground,
      braking: parked || (mine ? inputState.throttle < 0 : !!(p.flags & FLAG.BRAKING)),
      protect: !ground && (mine ? me.protect > 0 || safe : !!(p.flags & FLAG.PROTECTED)),
      distance: p.dist,
      lod: mine ? 1e9 : preset().lod,
    })
    p.view.root.updateMatrixWorld()
    jets.push(o)
    if (!p.leader && ground) busy[p.base] = parked ? 1 : 2
    shadows.add(o, p.dist, mine && preset().shadows)
    const steam = p.dist < 500 && !ground ? p.view.steam(o, dt, time, camera, sun, rich && preset().bloom, p.dist, boosting) : 0
    if (ground || p.dist >= 500) p.view.dry()
    if (steam > 0.05 && smokeWait <= 0) {
      forward(o.yaw, o.pitch, nose)
      for (const side of [-4.5, 4.5]) {
        TIP.set(side, 0.4, 3).applyMatrix4(p.view.root.matrixWorld)
        fx.wisp(TIP.x, TIP.y, TIP.z, nose.x * o.speed * 0.8, nose.y * o.speed * 0.8, nose.z * o.speed * 0.8, steam)
      }
    }
    if (p.dist < 500) mapView.gust(o.x, o.y, o.z, o.speed)
    const load = clamp(Math.abs(mine ? o.bank : o.roll) * 0.6, 0, 0.5)
    p.trails.forEach((t, i) => {
      if (!t) return
      TIP.set(i ? p.view.tip(1) : -p.view.tip(-1), 0, 5 + p.view.sweep).applyMatrix4(p.view.root.matrixWorld)
      fx.trails.feed(t, TIP.x, TIP.y, TIP.z, ground ? 0 : boosting ? 0.85 : 0.22 + load, fxDt)
    })
    if (p.dist > 1600 || ground) return
    const overWater = o.y < 26 && map.heightAt(o.x, o.z) < 0
    if (overWater) mapView.wake(p.id, o.x, o.z, o.yaw, clamp((26 - o.y) / 14, 0, 1), fxDt)
    // Belly or wingtip in the water.
    p.wetWait = (p.wetWait ?? 0) - fxDt
    if (overWater && p.wetWait <= 0 && o.y < seaUnder(o) + 0.5) {
      p.wetWait = 0.16
      const lean = Math.sin(o.roll)
      TIP.set(Math.abs(lean) > 0.3 ? -Math.sign(lean) * p.view.span * 0.9 : 0, 0, 3).applyMatrix4(p.view.root.matrixWorld)
      forward(o.yaw, 0, nose)
      fx.splash(TIP.x, TIP.z, 0.45, nose.x * o.speed, nose.z * o.speed)
      play.splash(TIP.x, 0, TIP.z, 0.5)
    }
    if (overWater && o.y < 20 && smokeWait <= 0) {
      forward(o.yaw, 0, nose)
      fx.spray(o.x - nose.x * 6, o.z - nose.z * 6, nose.x * o.speed, nose.z * o.speed)
    }
    if (!overWater && o.y < 420 && smokeWait <= 0) {
      const land = map.heightAt(o.x, o.z)
      if (land > 0 && o.y - land < 22) {
        forward(o.yaw, 0, nose)
        fx.dust(o.x - nose.x * 8, land, o.z - nose.z * 8, nose.x * o.speed, nose.z * o.speed, land > 9 && land < 180)
      }
    }
    wear(p, o)
    if (!mine && p.flags & FLAG.FIRING) {
      p.shotWait -= dt
      if (p.shotWait <= 0) {
        p.shotWait = 0.1
        forward(o.yaw + (Math.random() - 0.5) * 0.04, o.pitch + (Math.random() - 0.5) * 0.04, nose)
        const from = [o.x + nose.x * 11, o.y + nose.y * 11 - 1.4, o.z + nose.z * 11, nose.x, nose.y, nose.z]
        fx.shoot(...from, p.dist < 900 ? smash.shoot(...from) : 700)
        play.gunAt(o.x, o.y, o.z)
      }
    }
  }

  function drawMissiles(fxDt, renderTick) {
    let n = 0
    incoming.length = 0
    for (const o of missiles.values()) {
      if (!o.track.sample(renderTick, o.pose)) continue
      const p = o.pose
      if (!o.shown) {
        o.shown = true
        if (!own(o.owner)) play.missileAt(p.x, p.y, p.z)
      }
      o.smoke -= fxDt
      if (o.smoke <= 0) {
        o.smoke = 0.028
        fx.smoke(p.x, p.y, p.z, false)
      }
      o.dist = Math.hypot(p.x - pose.x, p.y - pose.y, p.z - pose.z)
      if (alive && own(o.target)) incoming.push(Object.assign(o.mark ||= {}, { x: p.x, y: p.y, z: p.z, dist: o.dist }))
      if (n >= MAX_MISSILES) continue
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(p.pitch, p.yaw, 0)
      dummy.updateMatrix()
      missileMesh.setMatrixAt(n++, dummy.matrix)
    }
    missileMesh.count = n
    missileMesh.visible = n > 0
    missileMesh.instanceMatrix.needsUpdate = true
  }

  // Points the base guns at whoever they are shooting at, and tells how close we are to them.
  function watchBases(dt) {
    let nearest = null
    let dist = 1e9
    safe = alive && baseDistance(home(), pose) < AA.range
    for (const list of baseTargets) list.length = 0
    for (const owner of pilots.values()) {
      if (owner.leader) continue
      const base = map.bases[owner.base]
      for (const p of pilots.values()) {
        if (p.base === owner.base || !p.shown || (own(p.id) ? me.protect > 0 : p.flags & FLAG.PROTECTED)) continue
        const at = own(p.id) ? pose : p.pose
        if (baseDistance(base, at) < AA.range) baseTargets[owner.base].push(at)
      }
      if (own(owner.id) || !me) continue
      const d = baseDistance(base, pose)
      if (d < dist) {
        dist = d
        nearest = base
      }
    }
    danger = !alive || predictor.state.ground ? 0 : dist < AA.range ? 2 : dist < AA.warn ? 1 : 0
    baseGuns.update(dt, time, baseTargets)
    baseGuns.danger(nearest, dist)
  }

  // The one button that lands, gets out and gets in.
  function act(live, ground) {
    if (walk.on && ground !== GROUND.PARKED) walk.leave()
    if (!safe) leftHome = true
    if (!live) action = ''
    else if (walk.on) action = walk.near ? 'GET IN' : ''
    else if (ground === GROUND.PARKED) action = 'GET OUT'
    else action = ground === GROUND.AIR && safe && leftHome ? 'LAND' : ''
    const canShop = live && ground === GROUND.PARKED && !round.over
    if (hangar.isOpen && (inputState.hangar || !canShop)) hangar.close()
    else if (inputState.hangar && canShop) {
      hangar.open()
      if (document.pointerLockElement) document.exitPointerLock()
    }
    inputState.hangar = false
    inputState.menu = hangar.isOpen
    frame.hangar = canShop && !hangar.isOpen
    frame.news = hangar.news
    if (inputState.action) {
      if (action === 'LAND') press.land()
      else if (action === 'GET OUT') {
        walk.enter(home())
        hud.hint(inputState.touch ? 'Left thumb walks, push it all the way to run. Drag to look around' : 'WASD walks, Shift runs, Space jumps. The mouse looks around', walked ? 0.01 : 9)
        walked = true
      } else if (action === 'GET IN') {
        walk.leave()
        hud.hint('', 0.01)
        cam.snap()
      }
    }
    inputState.action = false
    inputState.foot = walk.on
    if (!walk.on) inputState.look.x = inputState.look.y = 0
  }

  function update(dt) {
    time += dt
    const now = performance.now()
    const renderTick = clock.renderTick(now)
    const live = alive && me && net.live

    inputState.parked = !!live && !walk.on && !hangar.isOpen && predictor.state.ground === GROUND.PARKED
    updateInput(dt, predictor.state)
    watchFall(dt)
    waitForRespawn()
    teach(dt)
    wave(dt)
    frame.canDouble = round.over && !doubled && !watching && bloxity.canWatch()
    if (inputState.double && frame.canDouble) watch('cash').then((ok) => (doubled = !!ok))
    inputState.double = false
    if (!round.over) doubled = false
    if (live && !bloxity.adBreak.on) {
      owed = Math.min(owed + dt, STEP * 8) // a long stall is dropped: the server flew meanwhile
      while (owed >= STEP) {
        owed -= STEP
        fly(renderTick)
      }
    }
    const ground = predictor.state.ground
    if (alive && ground !== wasGround) {
      if (ground === GROUND.AIR) airborne(predictor.state)
      else if (ground === GROUND.LANDING) hud.hint('Landing by itself', 5)
      else if (ground === GROUND.PARKED && wasGround === GROUND.LANDING) {
        play.bonus()
        hud.hint('Repaired and rearmed', 5)
      }
      wasGround = ground
    }
    act(live, ground)
    if (alive) predictor.draw(owed / STEP, dt, pose)

    slow = Math.max(0, slow - dt)
    const fxDt = slow > 0 ? dt * 0.2 : dt
    smokeWait = smokeWait <= 0 ? 0.045 : smokeWait - fxDt
    volcanoWait -= fxDt
    if (mapView.vent && volcanoWait <= 0) {
      volcanoWait = 0.3
      fx.volcano(mapView.vent)
    }
    jets.length = 0
    busy.fill(0)
    shadows.begin()
    for (const p of pilots.values()) drawPilot(p, dt, fxDt, renderTick)
    shadows.end()
    drawMissiles(fxDt, renderTick)
    watchBases(fxDt)

    // Who can be shot, and who the assist would pick: the same rule as the server's.
    const s = predictor.state
    targets.length = friends.length = 0
    boss.update(dt, time, renderTick * STEP, camera.position, clearView)
    for (const m of boss.marks) {
      m.lock = me?.lock === m.id ? Math.max(0.02, me.lockT) : 0
      m.dist = Math.hypot(m.x - pose.x, m.y - pose.y, m.z - pose.z)
      targets.push(m)
    }
    whooshWait -= dt
    let closest = 1e9
    for (const p of pilots.values()) {
      if (own(p.id) || !p.shown || p.flags & FLAG.GROUND) continue
      const t = (p.mark ||= { p })
      t.x = p.pose.x
      t.y = p.pose.y
      t.z = p.pose.z
      t.dist = Math.hypot(t.x - pose.x, t.y - pose.y, t.z - pose.z)
      t.name = round.rush && p.id === round.leader ? `♛ ${p.name}` : p.name
      t.bot = p.bot
      t.hp = p.hp
      t.maxHp = p.maxHp
      t.wing = !!p.leader
      t.streak = p.streak
      t.nemesis = me?.nemesis === p.id
      t.lock = me?.lock === p.id ? Math.max(0.02, me.lockT) : 0
      if (friendly(p)) {
        friends.push(t)
        continue
      }
      p.seenWait -= dt
      if (p.seenWait <= 0) {
        // Behind a mountain: no marker. Checked a few times a second.
        p.seenWait = 0.25
        p.seen = t.dist < 2600 && map.clear(camera.position, t)
      }
      t.seen = p.seen
      t.safe = !!(p.flags & FLAG.PROTECTED)
      closest = Math.min(closest, t.dist)
      if (alive && t.dist < 55 && whooshWait <= 0 && Math.cos(p.pose.yaw - pose.yaw) < 0.6) {
        whooshWait = 1.2
        play.whoosh()
        cam.shake(0.5)
      }
      targets.push(t)
    }
    onTarget = null
    if (alive) {
      if (s.ground) resetAim(s.yaw, s.pitch) // the camera waits straight behind the jet
      gunDirection(s, inputState.aimYaw, inputState.aimPitch, gun)
      const cone = inputState.touch ? ASSIST.touch : ASSIST.desktop
      // Jets first, then balloons and the like: the server's rule.
      const t = pickAssist(pose, gun, targets, cone, GUN.range * 0.96) ?? pickAssist(pose, gun, world.targets.alive, cone, GUN.range * 0.96)
      if (t && t.seen && !t.safe && !safe && !s.ground) onTarget = t
      forward(pose.yaw, pose.pitch, nose)
      for (const k of ['x', 'y', 'z']) {
        frame.nose[k] = pose[k] + nose[k] * 500
        frame.aim[k] = pose[k] + gun[k] * 500
      }
      if (walk.on) {
        for (const p of pilots.values()) if (p.leader === net.id) padsTaken[Number(p.id.at(-1))] = p.shown && !!(p.flags & FLAG.GROUND) && p.pose.speed < 1
        walk.update(dt, camera, padsTaken)
      } else cam.update(dt, pose, inputState)
    } else if (me) {
      // Watch the wreck go down.
      cam.wreck(dt, wreck?.at ?? still)
    } else {
      // Still connecting: circle the island.
      camera.position.set(Math.cos(time * 0.04) * 1500, 420, Math.sin(time * 0.04) * 1500)
      camera.lookAt(0, 180, 0)
      camera.updateMatrixWorld()
    }
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert()

    sounds(dt)
    fight = Math.max(0, fight - dt)
    const below = map.heightAt(camera.position.x, camera.position.z)
    heard.height = camera.position.y - Math.max(0, below)
    heard.land = below > 0
    const health = alive && me ? me.hp / (pilots.get(net.id)?.maxHp ?? HEALTH.max) : 1
    const rough = clamp((0.5 - health) / 0.4, 0, 1)
    cam.rattle(s.ground ? 0 : clamp((0.3 - health) / 0.25, 0, 1))
    let flight = null
    if (alive && !walk.on) {
      flight = ownSound
      forward(pose.yaw, pose.pitch, nose)
      flight.speed = s.speed
      flight.boosting = wasBoosting
      flight.vx = nose.x * s.speed
      flight.vy = nose.y * s.speed
      flight.vz = nose.z * s.speed
      const view = pilots.get(net.id)?.view
      flight.pull = view?.pull ?? 0
      flight.rough = s.ground ? 0 : rough
      if (view?.cone > 1 && !boomed) play.sonic()
      boomed = view?.cone > 0
    }
    updateAudio(camera, flight, fight > 0 || (me?.warn && alive) ? 1 : closest < 500 && alive ? 0.45 : 0, heard, jets, pose)
    wrecks.update(fxDt, renderTick * STEP)
    smash.update(fxDt, renderTick * STEP, camera)
    debris.update(fxDt)
    fx.update(fxDt, camera)
    if (alive) mapView.clouds.pierce(pose, dt)
    const serverTime = renderTick * STEP
    world.update(fxDt, time, serverTime, camera, jets, busy)
    const fury = mapView.vent ? erupting(serverTime) : 0
    quake -= dt
    if (fury > 0 && quake <= 0) {
      quake = 0.22
      const v = mapView.vent
      fx.erupt(v, 0.5 + fury * 0.5)
      play.rumble(v.x, v.y, v.z)
      const far = Math.hypot(pose.x - v.x, pose.y - v.y, pose.z - v.z)
      if (alive && far < 1100) cam.shake(0.22 * fury * (1 - far / 1100))
    }
    mapView.update(time, camera, preset().land, serverTime)

    hurtGlow = Math.max(0, hurtGlow - dt * 1.8)
    cloudGlow = lerp(cloudGlow, map.inCloud(camera.position) ? (mapView.clouds.volumetric ? 0.15 : 0.55) : 0, 1 - Math.exp(-6 * dt))
    drawHud(dt)
  }

  // Less than 1.3 s to the water?
  function sinking(s) {
    if (s.ground || map.heightAt(s.x, s.z) >= 0) return false
    const room = s.y - seaUnder(s)
    return room < 4 || room < -Math.sin(s.pitch) * s.speed * 1.3
  }
  function sounds(dt) {
    if (!alive || !me) return
    lockBeep -= dt
    if (me.lock && lockBeep <= 0) {
      lockBeep = me.lockT >= 1 ? 0.13 : lerp(0.36, 0.12, me.lockT)
      play.lock(me.lockT)
    }
    hullBeep -= dt
    if (hullBeep <= 0 && !predictor.state.ground && me.hp < (pilots.get(net.id)?.maxHp ?? HEALTH.max) * 0.2) {
      hullBeep = 0.85
      play.critical()
    }
    warnBeep -= dt
    const wet = sinking(predictor.state)
    const urgent = me.warn === 2 || danger === 2 || wet
    if ((me.warn || danger || wet) && warnBeep <= 0) {
      warnBeep = urgent ? 0.24 : 0.6
      play.warning(urgent)
    }
  }

  function drawHud(dt) {
    const s = predictor.state
    const mine = pilots.get(net.id)
    let rank = 0
    if (mine) {
      rank = 1
      for (const p of pilots.values()) if (!p.leader && p.score > mine.score) rank++
    }
    const range = Math.hypot(pose.x, pose.z)
    frame.time = time
    frame.left = me ? round.left : -1
    frame.endless = !ROUND.on
    frame.over = round.over
    frame.boss = boss.here ? boss.health : -1
    frame.bossLeft = boss.left
    frame.rush = round.rush
    if (me) bloxity.setScreen(hangar.isOpen ? 'panel' : round.over ? 'results' : alive && s.ground ? 'lobby' : 'gameplay')
    frame.alive = alive && !!me
    frame.ground = frame.alive && s.ground > 0
    frame.parked = frame.alive && net.live && s.ground === GROUND.PARKED && !walk.on
    frame.action = frame.alive ? action : ''
    // On foot the fight is far away: no markers but the way back.
    frame.targets = walk.on ? nobody : targets
    frame.friends = walk.on ? nobody : friends
    frame.jetMark = walk.on && !walk.near ? Object.assign(jetMark, { x: pose.x, y: pose.y + 7, z: pose.z, dist: Math.hypot(pose.x - camera.position.x, pose.z - camera.position.z) }) : null
    markBases()
    frame.onTarget = !!onTarget
    frame.heat = s.heat
    frame.hot = !!s.hot
    frame.boost = s.boost
    frame.boostLock = !!s.boostLock
    frame.score = mine?.score ?? 0
    frame.rank = rank
    let players = 0
    for (const p of pilots.values()) if (!p.leader) players++
    frame.pilots = players
    frame.wings = me?.wings ?? null
    frame.cash = me?.cash ?? null
    frame.save = me?.save ?? ''
    if (me && hangar.isOpen) hangar.setMoney(me.cash, me.xp)
    if (me && me.xp !== frame.xp) {
      const n = levelOf(me.xp)
      if (frame.level && n > frame.level && me.save !== '' && frame.save === frame.wasSave) {
        // After whatever earned it has been read.
        setTimeout(() => {
          hud.banner(`Level ${n}!`, 'New things in the hangar')
          play.streak(5)
        }, 2200)
      }
      frame.xp = me.xp
      frame.level = n
    }
    frame.wasSave = frame.save
    frame.goal = me && (frame.ground || round.over) ? nextGoal(hangar.profile, me.cash, me.xp) : ''
    frame.maxHp = mine?.maxHp ?? HEALTH.max
    frame.carried = JETS.find((j) => j.id === hangar.profile?.jet)?.missiles ?? 2
    frame.hp = me?.hp ?? 0
    frame.protect = me?.protect ?? 0
    frame.safe = safe
    frame.missiles = me?.missiles ?? 0
    frame.lock = me?.lock ? me.lockT : 0
    frame.flare = me?.flare ?? 0
    frame.respawn = me?.respawn ?? 0
    frame.hurt = hurtGlow
    frame.cloud = cloudGlow
    frame.warning = !frame.alive ? '' : sinking(s) ? 'Water! Pull up' : danger === 2 ? 'Base guns! Get out' : incoming.length ? (me.flare > 0 ? 'Missile! Turn hard' : 'Missile! Drop flares') : s.auto ? 'Autopilot: turning back' : danger ? 'Enemy base ahead! Turn away' : range > ARENA.warn ? 'Leaving the arena' : me.warn === 1 ? 'Someone is locking on' : ''
    hud.draw(camera, frame, dt)
    touchUi.update({ missiles: frame.missiles, locked: frame.lock >= 0.999 && frame.missiles > 0, flare: frame.flare, incoming: incoming.length > 0, parked: frame.ground && !walk.on, foot: walk.on })

    // The scoreboard refreshes a few times a second while it is open.
    const want = boardOpen || inputState.scoreboard
    boardWait -= dt
    if (want && (!boardShown || boardWait <= 0)) {
      boardWait = 0.4
      hud.board([...pilots.values()].filter((p) => !p.leader).sort((a, b) => b.score - a.score || a.deaths - b.deaths).map((p) => ({ name: p.name, title: p.title, prestige: p.prestige, level: p.bot ? 0 : p.level, bot: p.bot, me: own(p.id), score: p.score, kills: p.kills, deaths: p.deaths })))
    } else if (!want && boardShown) hud.board(null)
    boardShown = want
  }

  return {
    update,
    warm: () => debris.warm(),
    // The map has other contents now; bases and their guns stay.
    useMap(view, index) {
      mapView = view
      wrecks.clear()
      debris.clear()
      smash = createSmash(map, mapView, fx, play, debris, rich, heavy)
      mapIs = index
      world.dispose()
      world = createLife(scene, map, fx, play)
    },
    on: { patch: onPatch, me: onMe, event: onEvent },
    toggleBoard: () => (boardOpen = !boardOpen),
    watch,
    get ownPaint() { return Number(pilots.get(net.id)?.view.look.split('/')[1] ?? 0) },
    focus: pose, // where the own jet is drawn
    get heat() { return alive && me ? (wasBoosting ? 1 : 0.45) : 0 },
    get playing() {
      return !!me
    },
    // Read by the dev console and the browser checks.
    debug: { wrecks, debris, get smash() { return smash }, BREAKS, get dying() { return dying }, event: onEvent, walk, predictor, pilots, missiles, pose, press, get me() { return me }, get onTarget() { return onTarget } },
  }
}
