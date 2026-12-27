// Big tumbling chunks of what was destroyed: they fly, bounce, splash and lie about for a while.
// A fixed pool in one draw call, moved here because they have to land on the ground.
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from 'three'
import { mulberry32 } from '../shared/math.js'

// A box with its corners knocked about, flat shaded.
function shard() {
  const r = mulberry32(5), c = []
  for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) c.push([x, y, z].map((v) => v * (0.65 + r() * 0.6)))
  const pos = [], nor = [], a = new Vector3(), b = new Vector3(), d = new Vector3()
  for (const [i, j, k, l] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) for (const t of [[i, j, k], [i, k, l]]) {
    a.fromArray(c[t[0]])
    b.fromArray(c[t[1]])
    d.fromArray(c[t[2]])
    const n = b.clone().sub(a).cross(d.clone().sub(a)).normalize()
    if (n.dot(a) < 0) n.negate()
    for (const v of t) {
      pos.push(...c[v])
      nor.push(...n.toArray())
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  return g
}

// The height things come to lie on: the land, or the deck of a quay. Below 0: the sea.
export function floorAt(map, x, z) {
  for (const p of map.places) {
    if (p.kind !== 'harbour' || Math.abs(p.x - x) > 70 || Math.abs(p.z - z) > 70) continue
    const b = p.parts[0], c = Math.cos(p.yaw), s = Math.sin(p.yaw), dx = x - p.x, dz = z - p.z
    if (Math.abs(dx * c - dz * s - b.x) < b.w / 2 && Math.abs(dx * s + dz * c - b.z) < b.d / 2) return Math.max(p.y0 + b.y + b.h / 2, map.heightAt(x, z))
  }
  return map.heightAt(x, z)
}

const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), axis = new Vector3(), c = new Color()
export function createDebris(scene, map, fx, play, most) {
  const mesh = new InstancedMesh(shard(), new MeshLambertMaterial({ side: 2 }), most)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.setColorAt(0, c.set('#fff'))
  mesh.instanceColor.setUsage(DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.count = 0
  mesh.visible = false
  scene.add(mesh)
  const list = Array.from({ length: most }, () => ({ left: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 1, az: 0, turn: 0, spin: 0, sx: 1, sy: 1, sz: 1, color: 0xffffff, down: false, hits: 0 }))
  let next = 0
  return {
    mesh,
    get count() { return list.filter((o) => o.left > 0).length },
    // One chunk. size: m; color: '#...' or a number.
    add(x, y, z, vx, vy, vz, size, color, life = 5) {
      const o = list[next]
      next = (next + 1) % most
      const k = () => size * (0.55 + Math.random() * 0.9)
      axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize()
      Object.assign(o, { left: life * (0.7 + Math.random() * 0.6), x, y, z, vx, vy, vz, ax: axis.x, ay: axis.y, az: axis.z, turn: Math.random() * 6, spin: 2 + Math.random() * 8, sx: k(), sy: k() * 0.6, sz: k(), color: c.set(color).multiplyScalar(0.75 + Math.random() * 0.4).getHex(), down: false, hits: 0 })
    },
    // One nobody sees, so its shader is compiled while loading.
    warm() {
      mesh.setMatrixAt(0, m.makeScale(0, 0, 0))
      mesh.count = 1
      mesh.visible = true
    },
    clear() {
      for (const o of list) o.left = 0
    },
    update(dt) {
      let n = 0
      for (const o of list) {
        if (o.left <= 0) continue
        o.left -= dt
        if (!o.down) {
          o.vy -= 32 * dt
          o.x += o.vx * dt
          o.y += o.vy * dt
          o.z += o.vz * dt
          o.turn += o.spin * dt
          const land = floorAt(map, o.x, o.z), wet = land < 0
          if (o.y < (wet ? 0.3 : land + o.sy * 0.35)) {
            const hard = -o.vy
            if (wet) {
              if (hard > 14) fx.splash(o.x, o.z, Math.min(0.45, o.sx * 0.12), o.vx, o.vz)
              o.left = Math.min(o.left, 1.6) // bobs, then sinks
              o.vx *= 0.2
              o.vz *= 0.2
              o.vy = 0
              o.y = 0.3
              o.down = true
              o.wet = true
            } else {
              o.y = land + o.sy * 0.35
              if (hard > 20 && o.sx > 1.2 && o.hits === 0) {
                fx.dirt(o.x, land, o.z, o.vx * 0.2, o.vz * 0.2, 0.18)
                play.clatter(o.x, o.y, o.z)
              }
              o.vy = hard * 0.3
              o.vx *= 0.55
              o.vz *= 0.55
              o.spin *= 0.5
              o.wet = false
              if (++o.hits > 3 || hard < 4) o.down = true
            }
          }
        } else if (o.wet) o.y -= dt * 0.7
        const k = Math.min(1, o.left * 2.5)
        q.setFromAxisAngle(axis.set(o.ax, o.ay, o.az), o.turn)
        mesh.setMatrixAt(n, m.compose(p.set(o.x, o.y, o.z), q, s.set(o.sx * k, o.sy * k, o.sz * k)))
        mesh.setColorAt(n++, c.setHex(o.color))
      }
      mesh.count = n
      mesh.visible = n > 0
      if (!n) return
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor.needsUpdate = true
    },
  }
}
