// The Bloxity (Legion) SDK facade. Every SDK call goes through here. Nothing
// here may throw when the SDK is missing: a blocked sdk.bloxity.io leaves the
// game fully playable on the default avatar and keyboard controls.
// Docs: https://docs.bloxity.io/#html5
import { GAME_SLUG, GAME_TITLE, HOSTING_ID, SETTINGS, DEV_MODE, coerceSetting } from './config.js'
import { bloxityEnv } from './env.js'
import { ROUND } from './shared/tuning.js'

export function sdk() {
  if (DEV_MODE) return null
  return (typeof window !== 'undefined' && window.Legion && window.Legion.SDK) || null
}

// --- State --------------------------------------------------------------
export const settings = {}
for (const key of Object.keys(SETTINGS)) settings[key] = coerceSetting(key, SETTINGS[key].def)

// `user` is only written from onUserChanged (re-reading getUser()). `ready`
// flips once auth has settled so the signed-in avatar load isn't pre-empted.
export const authState = { ready: false, user: null, guest: null }

let latestEquipped = null
let latestProportions = null
const avatarListeners = new Set()
const proportionListeners = new Set()
const authListeners = new Set()
const settingListeners = new Set()
const respawnListeners = new Set()
const emoteListeners = new Set()
const unsubscribers = []

function emit(listeners, ...args) {
  for (const fn of listeners) {
    try {
      fn(...args)
    } catch (err) {
      console.warn('[bloxity] listener threw', err)
    }
  }
}

// Fires on any customizer change (may fire twice: optimistic, then confirmed;
// keep handlers idempotent). Each returns an unsubscribe.
export function onAvatarChanged(fn) {
  avatarListeners.add(fn)
  return () => avatarListeners.delete(fn)
}
export function onProportionsChanged(fn) {
  proportionListeners.add(fn)
  return () => proportionListeners.delete(fn)
}
export function subscribeAuth(fn) {
  authListeners.add(fn)
  fn(authState)
  return () => authListeners.delete(fn)
}
// fn(key, value) on every change of a SETTINGS key (already coerced).
export function onSetting(fn) {
  settingListeners.add(fn)
  return () => settingListeners.delete(fn)
}
// The portal's own pause-menu "Respawn" button.
export function onRespawnRequest(fn) {
  respawnListeners.add(fn)
  return () => respawnListeners.delete(fn)
}

// --- Auth ---------------------------------------------------------------
// The SDK fires onUserChanged immediately with a null user, then again once the
// portal handshake answers; a null user only settles auth after a grace period.
const GUEST_SETTLE_MS = 2500
let settleTimer = null

function settleAuth() {
  settleTimer = null
  if (authState.ready) return
  authState.ready = true
  emit(authListeners, authState)
}

function onUser() {
  const SDK = sdk()
  const user = SDK ? SDK.auth.getUser() : null
  latestEquipped = null // a different account's equip event must not linger
  latestProportions = null

  if (user || authState.ready) {
    if (settleTimer) clearTimeout(settleTimer)
    settleTimer = null
    authState.ready = true
  } else if (!settleTimer) {
    settleTimer = setTimeout(settleAuth, GUEST_SETTLE_MS)
  }
  authState.user = user
  try {
    authState.guest = user || typeof SDK.auth.getGuest !== 'function' ? null : SDK.auth.getGuest()
  } catch {
    authState.guest = null
  }
  emit(authListeners, authState)
}

// The raw Bloxity token for our server to check, null for nobody. Never decide anything from it here.
export async function getToken() {
  try {
    return (await sdk()?.auth.getToken?.()) || null
  } catch {
    return null
  }
}

// Name for the HUD badge.
export function displayName() {
  const u = authState.user
  if (u) return u.displayName || u.username || u.name || 'Player'
  const g = authState.guest
  if (g) return g.displayName || g.username || g.name || 'Guest'
  return sdk() ? 'Guest' : 'Offline'
}

// The player's Bloxity profile picture (user, else the guest's derived one) as an absolute
// http(s) URL, '' when there is none. Relative paths resolve against the CDN (staticUrl).
export function getPfp() {
  const raw = authState.user?.pfp || authState.guest?.pfp
  if (typeof raw !== 'string' || !raw) return ''
  try {
    const url = new URL(raw, bloxityEnv().staticUrl)
    return /^https?:$/.test(url.protocol) ? url.href : ''
  } catch {
    return ''
  }
}

// --- Init ---------------------------------------------------------------
let initialised = false

export function init() {
  if (initialised) return
  initialised = true

  const SDK = sdk()
  if (!SDK) {
    if (DEV_MODE) console.info('[bloxity] VITE_DEV_MODE=true: skipping SDK/CDN, running on the default avatar')
    else console.info('[bloxity] SDK not loaded: running offline on the default avatar')
    authState.ready = true
    emit(authListeners, authState)
    return
  }

  try {
    SDK.init({ gameSlug: GAME_SLUG })
    SDK.game.loadingStep(`Loading ${GAME_TITLE}`)
    listenForBreaks(SDK)
    declareFeatures(SDK)
    try {
      SDK.ads?.declareScreens?.({ lobby: {}, ...(ROUND.on ? { results: {} } : {}), panel: {}, gameplay: {} }) // no banners while flying
    } catch (err) {
      console.warn('[bloxity] declareScreens failed', err)
    }

    for (const key of Object.keys(SETTINGS)) {
      const off = SDK.settings.listen(key, (raw) => {
        const next = coerceSetting(key, raw)
        if (settings[key] === next) return
        settings[key] = next
        emit(settingListeners, key, next)
      })
      if (typeof off === 'function') unsubscribers.push(off)
    }
    unsubscribers.push(SDK.auth.onUserChanged(onUser))

    if (typeof SDK.avatar?.onAvatarChanged === 'function') {
      unsubscribers.push(
        SDK.avatar.onAvatarChanged((equipped) => {
          // The event payload wins over getEquipped(), which can lag the event.
          if (equipped && typeof equipped === 'object') latestEquipped = equipped
          emit(avatarListeners)
        }),
      )
    }
    if (typeof SDK.avatar?.onProportionsChanged === 'function') {
      unsubscribers.push(
        SDK.avatar.onProportionsChanged((proportions) => {
          if (proportions && typeof proportions === 'object') latestProportions = proportions
          emit(proportionListeners)
        }),
      )
    }

    unsubscribers.push(
      SDK.player.onEvent((event, data) => {
        if (event === 'respawn_request') emit(respawnListeners)
        else if (event === 'play_emote') findEmote(data).then((clip) => clip && emit(emoteListeners, clip))
        else if (event === 'stop_emote') emit(emoteListeners, null)
      }),
    )

    SDK.game.loadingStep('Building the islands')
  } catch (err) {
    console.warn('[bloxity] init failed; running without the SDK', err)
    authState.ready = true
    emit(authListeners, authState)
  }
}

// Re-sends every setting: call once audio and graphics exist.
export function triggerSettings() {
  try {
    sdk()?.settings.triggerAll?.()
  } catch {
    // Non-fatal.
  }
}

export function loadingStep(text) {
  try {
    sdk()?.game.loadingStep(text)
  } catch {
    // Non-fatal.
  }
}

let announcedFirstFrame = false

// Call once the scene has rendered: tells the portal loading is done.
export function notifyFirstFrame() {
  if (announcedFirstFrame) return
  announcedFirstFrame = true
  const SDK = sdk()
  if (!SDK) return
  try {
    SDK.game.loadingEnd()
    if (screen === 'gameplay') SDK.game.gameplayStart()
  } catch {
    // Non-fatal.
  }
}

export function teardown() {
  for (const off of unsubscribers.splice(0)) {
    try {
      off()
    } catch {
      // Tearing down anyway.
    }
  }
  try {
    sdk()?.game.gameplayEnd()
  } catch {
    // Non-fatal.
  }
}

// --- Ads, screens and the death screen ------------------------------------------
// Bloxity runs every ad. During a break the game is muted and its player takes their hands off.
const breakListeners = new Set()
export const adBreak = { on: false }
function listenForBreaks(SDK) {
  const set = (on) => {
    if (adBreak.on === on) return
    adBreak.on = on
    emit(breakListeners, on)
  }
  try {
    SDK.ads?.onBreakStart?.(() => set(true))
    SDK.ads?.onBreakEnd?.(() => set(false))
  } catch (err) {
    console.warn('[bloxity] ad breaks unavailable', err)
  }
}
export function onAdBreak(fn) {
  breakListeners.add(fn)
  return () => breakListeners.delete(fn)
}

// Which screen the player looks at: 'lobby' (at the base), 'gameplay' (flying) or 'results'.
let screen = ''
export function setScreen(next) {
  if (screen === next) return
  const was = screen
  screen = next
  const SDK = sdk()
  try {
    SDK?.ads?.screen?.(next)
  } catch {
    // Only banners.
  }
  if (!announcedFirstFrame) return
  try {
    if (next === 'gameplay') SDK?.game.gameplayStart()
    else if (was === 'gameplay') SDK?.game.gameplayEnd()
  } catch {
    // Non-fatal.
  }
}

// The player died. { left, respawn(), hide() }: left = s the Respawn button has to wait, respawn() is
// true when the player may come back. Without Bloxity there is no wait.
export function openDeathScreen() {
  const mine = { left: 0, respawn: () => true, hide() {} }
  try {
    const api = sdk()?.deathScreen
    const death = api?.show?.()
    if (!death) return mine
    death.onCountdown?.((n) => (mine.left = n))
    mine.respawn = () => {
      try {
        return death.respawn() !== false
      } catch {
        return true
      }
    }
    mine.show = true
    mine.hide = () => {
      try {
        api.hide()
      } catch {
        // Ignore.
      }
    }
  } catch (err) {
    console.warn('[bloxity] death screen failed', err)
  }
  return mine
}

// Other people in the room, for the portal's "your friend is here" messages. Never bots.
export function reportPlayer(name, wasHere) {
  try {
    const game = sdk()?.game
    if (wasHere) game?.playerInRoom?.(name)
    else game?.playerJoined?.(name)
  } catch {
    // Ignore.
  }
}

// --- Leaderboards, emotes, walks, chat ------------------------------------------------
// The same boards as the server's platform.ts, which sends the scores. This shows the trophy button.
const BOARDS = [
  { id: 'best-flight', label: 'Best Flight', order: 'desc', mode: 'best', format: 'number', reset: 'weekly' },
  { id: 'takedowns', label: 'Takedowns', order: 'desc', mode: 'sum', format: 'number', reset: 'weekly' },
  { id: 'streak', label: 'Best Streak', order: 'desc', mode: 'best', format: 'number', reset: 'none' },
  { id: 'boss-damage', label: 'Boss Damage', order: 'desc', mode: 'sum', format: 'number', reset: 'weekly' },
]
function declareFeatures(SDK) {
  for (const job of [
    () => SDK.leaderboard?.define?.(BOARDS),
    () => SDK.game.registerFeature?.('emotes'),
    () => SDK.game.registerFeature?.('walks'),
  ]) {
    try {
      job()
    } catch (err) {
      console.warn('[bloxity] a feature is unavailable', err)
    }
  }
}
// The emote list, loaded when the first one is played.
let emotes = null
async function findEmote(id) {
  try {
    emotes ||= fetch(`${bloxityEnv().apiUrl}/v1/avatar/emotes`).then((r) => (r.ok ? r.json() : null))
    const all = await emotes
    const list = Array.isArray(all) ? all : all?.emotes
    if (!list) emotes = null // try again next time
    return list?.find((e) => e.id === id)?.clip ?? null
  } catch {
    emotes = null
    return null
  }
}
// fn(clip), or fn(null) to stop.
export function onEmote(fn) {
  emoteListeners.add(fn)
  return () => emoteListeners.delete(fn)
}
// The walk the player wears, null = the game's own.
export async function getWalk() {
  try {
    return (await sdk()?.avatar?.getWalk?.())?.clip ?? null
  } catch {
    return null
  }
}
// fn({ userId, ... }) for each chat message in the room.
export function onChat(fn) {
  try {
    sdk()?.chat?.onMessage?.((m) => {
      try {
        fn(m)
      } catch (err) {
        console.warn('[bloxity] chat listener threw', err)
      }
    })
  } catch {
    // No chat.
  }
}
// THREE: the few classes the SDK builds it from. size: m; height: m above root.
export function attachBubble(THREE, root, message, size, height) {
  try {
    const { chat } = sdk()
    chat.attachBubble(THREE, root, chat.bubbleText(message), { scale: size, height })
  } catch {
    // No bubble.
  }
}

// --- Videos ------------------------------------------------------------------------------
export function canWatch() {
  try {
    return !!sdk()?.ads?.isAvailable?.()
  } catch {
    return false
  }
}
// kind: 'revive', 'item' or 'cash'. { token } when it was watched to the end, else { wait: s } or {}.
export async function watchVideo(kind, id) {
  try {
    const SDK = sdk()
    const r = kind === 'revive' ? await SDK.videoRewards.watchRevive() : kind === 'item' ? await SDK.videoRewards.watchItem(id) : await SDK.ads.showRewarded('double-round-cash')
    if (r?.status === 'completed' && r.rewardToken) return { token: r.rewardToken }
    return { wait: r?.reason === 'cooldown' ? Math.ceil((r.retryAfterMs || 0) / 1000) : 0 }
  } catch {
    return {}
  }
}

// --- Avatar accessors (null when the SDK is unavailable or the call throws) ---
export function getEquippedAvatar() {
  if (latestEquipped) return latestEquipped
  try {
    return sdk()?.avatar.getEquipped() ?? null
  } catch {
    return null
  }
}

// { height, shoulderWidth, armLength, legOffsetX, torsoScaleX, neckHeight,
// headScale }, normalised around 1.0; loader.js applyProportions() consumes it.
export function getProportions() {
  try {
    const current = sdk()?.avatar.getProportions()
    return latestProportions ? { ...current, ...latestProportions } : current ?? null
  } catch {
    return latestProportions
  }
}

// Skin texture URL with the worn face, shirt and pants already drawn on.
export function getSkinTextureUrl() {
  try {
    const url = sdk()?.avatar?.getSkinTextureUrl?.()
    return typeof url === 'string' && url ? url : null
  } catch {
    return null
  }
}

// --- Game server ------------------------------------------------------
// Bloxity hosting has no fixed socket URL: the matchmaker picks a pod with room (or wakes one) and
// the SDK returns its endpoint (the dev channel reaches the dev backend, prod the prod one). Each
// endpoint is pinned to one pod, so net.js builds a new Client per resolve.
export function canResolveServer() {
  try {
    return typeof sdk()?.net?.resolveEndpoint === 'function'
  } catch {
    return false
  }
}
// { endpoint, relayRoomId }: relayRoomId is the matchmaker relay pinning the pod (the endpoint is
// {playUrl}/v1/ws/<relayRoomId>). Rejects (net.js retries with backoff) when the matchmaker can't answer.
export async function resolveServerEndpoint() {
  const { endpoint, roomId, cold } = await sdk().net.resolveEndpoint(HOSTING_ID)
  return { endpoint, relayRoomId: roomId, cold: !!cold }
}

// The ?roomId= the page was opened with: the game page's Open Rooms Join button (a bare Colyseus
// room id) or a friend invite (what updateRoom() reported: "<relayRoomId>~<colyseusRoomId>").
export function launchRoomId() {
  try {
    return new URLSearchParams(location.search).get('roomId') || ''
  } catch {
    return ''
  }
}

// Where a launch room lives: { endpoint, roomId, relayRoomId }, or null when it is gone, full or
// can't be found. A bare id needs the matchmaker's cross-pod directory (a plain joinById through
// any relay would usually land on another pod); a relay~room id is joined through its relay.
export async function locateRoom(id) {
  if (!id) return null
  const base = bloxityEnv().playUrl.replace(/\/$/, '')
  const [relay, roomId] = id.includes('~') ? id.split('~', 2) : ['', id]
  if (relay) return { endpoint: `${base.replace(/^http/i, 'ws')}/v1/ws/${encodeURIComponent(relay)}`, roomId, relayRoomId: relay }
  const res = await fetch(`${base}/v1/dir/${encodeURIComponent(HOSTING_ID)}/list`)
  const rooms = res.ok ? (await res.json())?.rooms ?? [] : []
  const r = rooms.find((r) => r.colyseusRoomId === roomId && !r.locked && r.players < r.maxPlayers)
  return r ? { endpoint: r.joinUrl, roomId: r.colyseusRoomId, relayRoomId: r.relayRoomId } : null
}

// Reports the room this player is in ('' = not in a joinable room), so the portal's friend invites
// land in it.
export function updateRoom(roomId) {
  try {
    sdk()?.game?.updateRoom?.(roomId)
  } catch {
    // Ignore.
  }
}

// --- Portal -----------------------------------------------------------
export function showMenu() {
  try {
    sdk()?.portal.showMenu(true)
  } catch {
    // Ignore.
  }
}

// Where Boxity draws its own controls over the game: the toolbar in the top-left corner and
// the chat feed under it, as [{ id, left, top, width, height }] in CSS px. fn runs now and on
// every change (resize, toolbar change). Without the SDK (dev mode, blocked CDN) it gets the
// default footprint the SDK itself assumes until the portal reports, so the HUD is laid out
// the same everywhere. Returns an unsubscribe.
export function onReservedAreas(fn) {
  try {
    const off = sdk()?.ui?.onReservedAreasChange?.((areas) => fn(Array.isArray(areas) ? areas : []))
    if (typeof off === 'function') return off
  } catch {
    // Fall back to the estimate below.
  }
  const update = () => fn(estimatedReservedAreas(window.innerWidth, window.innerHeight))
  window.addEventListener('resize', update)
  update()
  return () => window.removeEventListener('resize', update)
}

// The SDK's estimate (legion-sdk ui.estimatedAreas): an 8 px margin round one row of buttons,
// the whole width on narrow phones, and the chat feed under it.
function estimatedReservedAreas(w, h) {
  const compact = w < 640 || h <= 500
  const toolbarHeight = 16 + (w < 640 ? 32 : w < 768 ? 40 : 44)
  const chatWidth = compact ? Math.min(w * 0.7, 260) : Math.min(w * 0.8, 360)
  return [
    { id: 'toolbar', left: 0, top: 0, width: Math.min(w, w < 480 ? w : 330), height: toolbarHeight },
    { id: 'chat', left: 0, top: toolbarHeight, width: Math.round(chatWidth + 8), height: compact ? 140 : 180 },
  ]
}
