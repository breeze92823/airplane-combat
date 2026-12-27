// Which token reaches the server, and when.
import test from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'

// net.js with a stand-in for the Colyseus client.
const hook = `export async function resolve(s, c, n) {
  if (s === '@colyseus/sdk') return { url: 'data:text/javascript,' + encodeURIComponent('export class Client { joinOrCreate() { return globalThis.join() } }'), shortCircuit: true }
  return n(s, c)
}
export async function load(u, c, n) {
  const r = await n(u, c)
  return u.endsWith('/net/net.js') ? { ...r, source: r.source.toString().replaceAll('import.meta.env.DEV', 'false') } : r
}`
register('data:text/javascript,' + encodeURIComponent(hook))
globalThis.window = { BLOXITY_ENV: { env: 'local', apiUrl: 'http://x', playUrl: 'http://localhost:1' } }
globalThis.location = { hostname: 'localhost', search: '' }

test('the token goes to every room, late and changed ones too', async () => {
  const { createNet } = await import('../src/net/net.js')
  const rooms = []
  globalThis.join = async () => {
    const r = { sent: [], on: {}, connection: { isOpen: true }, roomId: 'r', send: (t, d) => r.sent.push([t, d.token]), onStateChange() {}, onMessage() {}, onError() {}, leave() {} }
    for (const k of ['onDrop', 'onReconnect', 'onLeave']) r[k] = (f) => (r.on[k] = f)
    rooms.push(r)
    return r
  }
  const net = createNet({ status() {}, patch() {}, me() {}, event() {} }, () => ({}))
  await net.connect()
  assert.deepEqual(rooms[0].sent, [], 'nothing before we know')
  net.signIn(null)
  net.signIn('t1')
  assert.deepEqual(rooms[0].sent, [['auth', null], ['auth', 't1']])
  rooms[0].connection.isOpen = false
  net.signIn('t2')
  rooms[0].connection.isOpen = true
  rooms[0].on.onReconnect()
  assert.deepEqual(rooms[0].sent.at(-1), ['auth', 't2'])
  rooms[0].on.onLeave()
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(rooms[1].sent, [['auth', 't2']])
})
