// The connection to the game server. Everything it hears is handed to `on`:
//   status(text)           '' = connected
//   patch(state)           20 times a second
//   me(m)                  this player's private numbers (SkyRoom.ts sendMe)
//   event(type, data)      spawn, hit, hurt, bonus, cash, down, flare, boom
import { Client } from '@colyseus/sdk'
import * as bloxity from '../bloxity.js'
import { bloxityEnv } from '../env.js'

const EVENTS = ['spawn', 'hit', 'hurt', 'bonus', 'cash', 'down', 'flare', 'boom', 'pop']
const GIVE_UP_MS = 60_000
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

export function createNet(on, joinOptions) {
  let room = null
  let closed = false

  async function endpoint() {
    const env = bloxityEnv()
    // `npm run dev`: the backend on this machine, no matchmaker.
    if (env.env === 'local') return { endpoint: env.playUrl.replace('localhost', location.hostname).replace(/^http/, 'ws'), relayRoomId: '' }
    if (!bloxity.canResolveServer()) throw new Error('no matchmaker: the Bloxity SDK did not load')
    return bloxity.resolveServerEndpoint()
  }

  async function connect() {
    const start = performance.now()
    on.status('Finding a sky…')
    for (let delay = 500; !closed; delay = Math.min(delay * 1.7, 5000)) {
      try {
        const e = await endpoint()
        if (e.cold) on.status('Waking up a server…')
        // Every endpoint is pinned to one server: a new Client each time.
        room = await new Client(e.endpoint).joinOrCreate('sky', joinOptions())
        listen(room, e.relayRoomId)
        return
      } catch (err) {
        console.warn('[net] could not join:', err?.message ?? err)
        if (performance.now() - start > GIVE_UP_MS) on.status('Can’t reach the game server. Still trying…')
        else if (delay > 1000) on.status('Still looking for a server…')
        await wait(delay)
      }
    }
  }

  function listen(r, relay) {
    simulateLag(r)
    r.onStateChange((state) => on.patch(state))
    r.onMessage('me', (m) => on.me(m))
    for (const type of EVENTS) r.onMessage(type, (data) => on.event(type, data))
    r.onDrop(() => on.status('Reconnecting…'))
    r.onReconnect(() => {
      simulateLag(r)
      on.status('')
    })
    r.onError((code, message) => console.warn('[net] room error', code, message))
    r.onLeave(() => {
      if (closed || room !== r) return
      room = null
      bloxity.updateRoom('')
      connect() // the seat is gone: find another
    })
    bloxity.updateRoom(relay ? `${relay}~${r.roomId}` : '')
    on.status('')
  }

  return {
    connect,
    get id() {
      return room?.sessionId ?? ''
    },
    get live() {
      return !!room?.connection?.isOpen
    },
    send(input) {
      if (room?.connection?.isOpen) room.send('input', input)
    },
    close() {
      closed = true
      room?.leave()
    },
  }
}

// Dev only: ?lag=100 adds 100 ms to every round trip (half each way), &jitter=20 up to 20 ms more.
// Messages keep their order, as on a real connection.
export const LAG = (() => {
  if (!import.meta.env.DEV) return { ms: 0, jitter: 0 }
  const q = new URLSearchParams(location.search)
  return { ms: Number(q.get('lag')) || 0, jitter: Number(q.get('jitter')) || 0 }
})()

function simulateLag(room) {
  const ws = room.connection?.transport?.ws
  if (!ws || ws.lagged || !(LAG.ms || LAG.jitter)) return
  ws.lagged = true
  const delayed = (fn) => {
    let last = 0
    const queue = [] // timers round to whole ms and may swap: always take the oldest message
    return (x) => {
      const now = performance.now()
      last = Math.max(last, now + LAG.ms / 2 + Math.random() * LAG.jitter)
      queue.push(x)
      setTimeout(() => fn(queue.shift()), last - now)
    }
  }
  const receive = ws.onmessage
  ws.onmessage = delayed((e) => receive.call(ws, e))
  const send = ws.send.bind(ws)
  const later = delayed((d) => ws.readyState === 1 && send(d))
  ws.send = (d) => later(d.slice()) // Colyseus reuses its send buffer
}
