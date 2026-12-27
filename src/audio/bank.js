// Every sound of the game: how it is made, and how it may be played.
//   make(rand, n)  one of `takes` variations
//   pri     who wins when all voices are busy: 5 alarms, 4 what you did, 3 your own jet, 2 blasts,
//           1 other jets, 0 the rest
//   cap     how many at once      gap  s before the same sound starts again (blasts merge instead)
//   vol     loudness              reach  m at which a sound in the world has half its strength
//   duck    how far everything unimportant steps back for it, and for how long (s)
import { Clip } from './clip.js'

const v = (rand, x, k = 0.12) => x * (1 + (rand() - 0.5) * 2 * k)

function blast(r, size) {
  const c = new Clip(1.1 + size * 1.1, r)
  c.tone({ f0: v(r, 120), f1: 27, amp: 1, time: 0.55 * size + 0.2, attack: 0.004 })
  c.noise({ type: 'low', f0: v(r, 3200), f1: 70, amp: 1.15, time: 0.8 * size + 0.2, attack: 0.003 })
  c.noise({ f0: v(r, 1500), f1: 300, amp: 0.5, time: 0.16, q: 0.7 })
  for (let i = 0; i < 7; i++) c.noise({ f0: 500 + r() * 2200, f1: 260, amp: 0.1 + r() * 0.16, time: 0.05 + r() * 0.1, at: 0.16 + r() * 0.75 * size, q: 1.6 })
  return c.drive(1.9).echo([0.09, 0.17, 0.29], 0.2).done()
}
const bell = (c, f, at, amp, time) => c.tone({ f0: f, amp, time, at }).tone({ f0: f * 2.01, amp: amp * 0.35, time: time * 0.6, at }).tone({ f0: f * 3.02, amp: amp * 0.14, time: time * 0.35, at })

export const SOUNDS = {
  // --- Alarms
  warnMissile: { pri: 5, cap: 1, vol: 0.34, duck: [0.55, 0.3], make: (r) => new Clip(0.22, r).tone({ type: 'square', f0: 1080, amp: 0.6, time: 0.09 }).tone({ type: 'square', f0: 760, amp: 0.6, time: 0.09, at: 0.09 }).done() },
  warnLock: { pri: 5, cap: 1, vol: 0.2, make: (r) => new Clip(0.16, r).tone({ type: 'tri', f0: 560, amp: 1, time: 0.12 }).done() },
  lock: { pri: 4.6, cap: 1, vol: 0.13, make: (r) => new Clip(0.09, r).tone({ type: 'square', f0: 820, amp: 0.7, time: 0.06 }).done() },
  // --- What you did
  hit: { pri: 4.4, cap: 3, vol: 0.3, make: (r) => new Clip(0.14, r).tone({ type: 'tri', f0: 720, amp: 1, time: 0.08 }).tone({ f0: 1440, amp: 0.3, time: 0.04 }).noise({ type: 'high', f0: 5000, amp: 0.2, time: 0.02 }).done() },
  takedown: {
    pri: 4.9, cap: 1, vol: 0.55, duck: [0.35, 0.7],
    make: (r) => { const c = new Clip(1.5, r); c.tone({ f0: 170, f1: 40, amp: 0.9, time: 0.22 }).noise({ f0: 2400, f1: 700, amp: 0.4, time: 0.08 }); [880, 1108.7, 1318.5, 1760].forEach((f, i) => bell(c, f, 0.03 + i * 0.055, 0.5, 0.7)); return c.echo([0.13, 0.26], 0.18).done() },
  },
  streak: { pri: 4.7, cap: 1, vol: 0.4, takes: 2, make: (r, n) => { const c = new Clip(1.3, r); [523.3, 659.3, 784, 1046.5, 1318.5].slice(0, n ? 5 : 4).forEach((f, i) => bell(c, f, 0.1 + i * 0.075, 0.55, 0.4)); return c.echo([0.15], 0.2).done() } },
  bonus: { pri: 4.2, cap: 1, gap: 0.08, vol: 0.3, make: (r) => { const c = new Clip(0.7, r); bell(c, 990, 0, 0.7, 0.25); bell(c, 1485, 0.07, 0.6, 0.35); return c.done() } },
  cash: { pri: 4.1, cap: 2, gap: 0.06, vol: 0.28, takes: 3, make: (r) => { const c = new Clip(0.6, r); bell(c, v(r, 1568, 0.02), 0, 0.6, 0.12); bell(c, v(r, 2093, 0.02), 0.07, 0.7, 0.34); return c.noise({ type: 'high', f0: 7000, amp: 0.1, time: 0.06 }).done() } },
  // --- Your own jet
  hurt: { pri: 4.3, cap: 2, gap: 0.05, vol: 0.5, takes: 3, duck: [0.8, 0.12], make: (r) => new Clip(0.4, r).noise({ type: 'low', f0: v(r, 1500), f1: 180, amp: 1, time: 0.16 }).tone({ f0: v(r, 150), f1: 48, amp: 0.8, time: 0.14 }).noise({ f0: v(r, 2600), amp: 0.35, time: 0.05, q: 5 }).drive(2).tone({ f0: v(r, 640), amp: 0.35, time: 0.14 }).tone({ f0: v(r, 1730), amp: 0.2, time: 0.09 }).done() },
  // A missile: a heavy bang, then the ears ring while the rest stays far away.
  hurtBig: { pri: 4.8, cap: 1, gap: 0.1, vol: 0.8, takes: 2, duck: [0.18, 0.75], make: (r) => new Clip(1.6, r).tone({ f0: v(r, 120), f1: 28, amp: 1, time: 0.5 }).noise({ type: 'low', f0: 2600, f1: 110, amp: 1.1, time: 0.4 }).noise({ f0: 1700, f1: 500, amp: 0.6, time: 0.3, q: 3, grain: 0.5, at: 0.04 }).drive(2.2).tone({ f0: 2900, amp: 0.13, time: 1.3, attack: 0.1, at: 0.08 }).done() },
  // Hull nearly gone: two falling notes.
  critical: { pri: 4.7, cap: 1, vol: 0.2, make: (r) => new Clip(0.4, r).tone({ type: 'square', f0: 620, f1: 560, amp: 0.7, time: 0.13 }).tone({ type: 'square', f0: 440, f1: 400, amp: 0.7, time: 0.15, at: 0.15 }).done() },
  // A part snaps back into place.
  mend: { pri: 3.7, cap: 2, gap: 0.09, vol: 0.36, takes: 2, make: (r) => { const c = new Clip(0.6, r).noise({ f0: 2300, f1: 900, amp: 1, time: 0.03 }).tone({ f0: v(r, 330), f1: 220, amp: 0.8, time: 0.09 }).tone({ f0: 1480, amp: 0.3, time: 0.12, at: 0.01 }); bell(c, 1175, 0.1, 0.4, 0.3); return c.done() } },
  // Bullets on somebody's metal.
  clank: { pri: 1.8, cap: 3, gap: 0.04, vol: 0.5, reach: 170, takes: 4, make: (r) => { const f = v(r, 760, 0.25); return new Clip(0.32, r).noise({ f0: 3200, f1: 900, amp: 0.9, time: 0.03 }).tone({ f0: f, f1: f * 0.94, amp: 0.7, time: 0.12 }).tone({ f0: f * 2.7, amp: 0.4, time: 0.08 }).tone({ f0: 170, f1: 70, amp: 0.6, time: 0.06 }).done() } },
  gun: { pri: 3.4, cap: 3, vol: 0.34, takes: 5, make: (r) => new Clip(0.2, r).noise({ f0: v(r, 1900), f1: 420, amp: 1, time: 0.075, q: 0.7 }).tone({ type: 'square', f0: v(r, 215), f1: 62, amp: 0.45, time: 0.065 }).noise({ type: 'high', f0: 4500, amp: 0.3, time: 0.014 }).drive(1.7).done() },
  missile: { pri: 3.9, cap: 1, vol: 0.5, duck: [0.75, 0.25], make: (r) => new Clip(1.2, r).noise({ f0: 420, f1: 2700, amp: 1, time: 0.75, attack: 0.03, grain: 0.2 }).tone({ type: 'saw', f0: 80, f1: 240, amp: 0.2, time: 0.4 }).noise({ type: 'low', f0: 500, f1: 90, amp: 0.8, time: 0.3 }).drive(1.5).done() },
  flare: { pri: 3.6, cap: 1, vol: 0.36, make: (r) => { const c = new Clip(0.9, r); for (let i = 0; i < 5; i++) c.noise({ type: 'high', f0: v(r, 2600), f1: 900, amp: 0.8, time: 0.17, at: i * 0.075 }).tone({ f0: 300, f1: 120, amp: 0.3, time: 0.05, at: i * 0.075 }); return c.done() } },
  boost: { pri: 3.5, cap: 1, vol: 0.45, duck: [0.8, 0.2], make: (r) => new Clip(1.3, r).tone({ f0: 95, f1: 34, amp: 0.9, time: 0.35 }).noise({ f0: 240, f1: 1700, amp: 0.9, time: 0.6, attack: 0.05, grain: 0.12 }).noise({ type: 'low', f0: 900, f1: 140, amp: 0.8, time: 0.5 }).drive(1.6).done() },
  sonic: { pri: 3.8, cap: 1, gap: 1, vol: 0.55, duck: [0.6, 0.35], make: (r) => new Clip(1.6, r).tone({ f0: 74, f1: 24, amp: 1, time: 0.5 }).noise({ type: 'low', f0: 1400, f1: 60, amp: 0.8, time: 0.55 }).noise({ type: 'low', f0: 900, f1: 60, amp: 0.6, time: 0.4, at: 0.11 }).drive(1.8).echo([0.21, 0.4], 0.22).done() },
  roll: { pri: 3.2, cap: 1, vol: 0.32, takes: 2, make: (r) => new Clip(0.75, r).noise({ f0: 380, f1: v(r, 1500), amp: 1, time: 0.42, attack: 0.12, q: 1.6 }).done() },
  whoosh: { pri: 3.3, cap: 1, gap: 0.3, vol: 0.55, takes: 3, make: (r) => new Clip(0.8, r).noise({ f0: v(r, 2100), f1: 240, amp: 1, time: 0.5, attack: 0.09, q: 1.3 }).noise({ type: 'low', f0: 260, f1: 90, amp: 0.7, time: 0.4, attack: 0.08 }).done() },
  overheat: { pri: 3.3, cap: 1, vol: 0.24, make: (r) => new Clip(1.1, r).noise({ type: 'high', f0: 3600, f1: 1200, amp: 1, time: 0.8 }).tone({ type: 'square', f0: 300, f1: 180, amp: 0.15, time: 0.15 }).done() },
  denied: { pri: 3.1, cap: 1, gap: 0.1, vol: 0.14, make: (r) => new Clip(0.18, r).tone({ type: 'square', f0: 170, f1: 128, amp: 0.8, time: 0.11 }).done() },
  spawn: { pri: 3.6, cap: 1, vol: 0.38, make: (r) => { const c = new Clip(1.6, r); c.noise({ f0: 190, f1: 1900, amp: 0.7, time: 0.9, attack: 0.2 }); bell(c, 392, 0.1, 0.35, 0.4); bell(c, 784, 0.25, 0.35, 0.6); return c.done() } },
  step: { pri: 2.5, cap: 2, vol: 0.13, takes: 4, make: (r) => new Clip(0.12, r).noise({ type: 'low', f0: v(r, 800), f1: 180, amp: 1, time: 0.06 }).done() },
  // --- Blasts
  explosion: { pri: 2.4, cap: 4, gap: 0.07, merge: true, vol: 0.95, reach: 330, late: true, takes: 4, make: (r) => blast(r, 1) },
  boom: { pri: 2, cap: 3, gap: 0.07, merge: true, vol: 0.7, reach: 260, late: true, takes: 3, make: (r) => blast(r, 0.35) },
  // --- Jets coming down
  // Metal torn apart: a crack, then a groan that shakes.
  tear: { pri: 2.7, cap: 2, gap: 0.05, vol: 0.75, reach: 240, late: true, takes: 3, make: (r) => {
    const c = new Clip(1.3, r).noise({ f0: 2600, f1: 700, amp: 1, time: 0.09, q: 0.7 }).noise({ f0: v(r, 1500), f1: 420, amp: 0.9, time: 0.65, q: 3.5, grain: 0.55, at: 0.03 })
    c.tone({ type: 'saw', f0: v(r, 320), f1: 95, amp: 0.4, time: 0.6, wobble: 0.16, at: 0.04 })
    for (let i = 0; i < 6; i++) c.tone({ f0: 700 + r() * 1900, amp: 0.2, time: 0.1 + r() * 0.12, at: 0.1 + r() * 0.6 })
    return c.drive(1.6).done()
  } },
  // An engine that chokes, bangs and winds down.
  sputter: { pri: 2.7, cap: 2, gap: 0.05, vol: 0.85, reach: 250, late: true, takes: 2, make: (r) => {
    const c = new Clip(2.1, r).tone({ type: 'saw', f0: 620, f1: 60, amp: 0.35, time: 1.7, wobble: 0.05 }).noise({ type: 'low', f0: 2600, f1: 90, amp: 1, time: 0.4 }).tone({ f0: 105, f1: 34, amp: 0.9, time: 0.35 })
    for (let i = 0, t = 0.28; i < 6; i++, t += 0.12 + r() * 0.16) c.noise({ type: 'low', f0: v(r, 1700), f1: 160, amp: 0.8 - i * 0.1, time: 0.09, at: t }).tone({ f0: v(r, 130), f1: 50, amp: 0.5 - i * 0.06, time: 0.08, at: t })
    return c.drive(1.5).done()
  } },
  // Air howling past something that no longer flies.
  falling: { pri: 2.2, cap: 2, gap: 0.2, vol: 0.4, reach: 230, takes: 2, make: (r) => new Clip(2.8, r).tone({ type: 'tri', f0: v(r, 760), f1: 210, amp: 0.5, time: 2.3, attack: 0.35, wobble: 0.03 }).noise({ f0: 1200, f1: 350, amp: 0.8, time: 2.3, attack: 0.3, q: 2.2, grain: 0.3 }).done() },
  crunch: { pri: 2.8, cap: 2, gap: 0.06, vol: 0.9, reach: 280, late: true, takes: 3, make: (r) => {
    const c = new Clip(1.6, r).tone({ f0: 95, f1: 30, amp: 1, time: 0.4 }).noise({ type: 'low', f0: 1900, f1: 130, amp: 1, time: 0.35 })
    for (let i = 0; i < 12; i++) c.noise({ f0: 500 + r() * 2300, f1: 300, amp: 0.65 - i * 0.04, time: 0.05 + r() * 0.08, q: 2.4, at: 0.05 + i * 0.07 + r() * 0.04 })
    for (let i = 0; i < 5; i++) c.tone({ f0: 380 + r() * 1300, amp: 0.2, time: 0.16 + r() * 0.2, at: 0.15 + r() * 0.8 })
    return c.drive(1.6).done()
  } },
  clang: { pri: 2.1, cap: 3, gap: 0.05, vol: 0.42, reach: 150, late: true, takes: 4, make: (r) => { const f = v(r, 520, 0.3); return new Clip(0.55, r).noise({ f0: 2400, f1: 700, amp: 0.7, time: 0.04 }).tone({ f0: f, amp: 0.7, time: 0.3 }).tone({ f0: f * 2.76, amp: 0.45, time: 0.2 }).tone({ f0: f * 5.4, amp: 0.25, time: 0.1 }).done() } },
  // --- Things that break
  shatter: { pri: 2.5, cap: 3, gap: 0.06, vol: 0.6, reach: 230, late: true, takes: 3, make: (r) => {
    const c = new Clip(1.3, r).noise({ type: 'high', f0: 4200, amp: 1, time: 0.07 }).noise({ f0: 2500, f1: 1200, amp: 0.5, time: 0.12 })
    for (let i = 0; i < 26; i++) c.tone({ f0: 2100 + r() * 4200, amp: 0.1 + r() * 0.22, time: 0.05 + r() * 0.13, at: 0.03 + r() * r() * 0.95 })
    return c.done()
  } },
  crumble: { pri: 2.5, cap: 3, gap: 0.08, vol: 0.85, reach: 280, late: true, takes: 3, make: (r) => {
    const c = new Clip(2.3, r).noise({ type: 'low', f0: 900, f1: 90, amp: 0.8, time: 1.3, attack: 0.02, grain: 0.4 }).tone({ f0: 80, f1: 32, amp: 0.6, time: 0.4 })
    for (let i = 0; i < 18; i++) c.noise({ type: 'low', f0: 500 + r() * 1300, f1: 200, amp: 0.75 - i * 0.032, time: 0.04 + r() * 0.08, at: 0.02 + r() * 1.5 })
    return c.drive(1.4).done()
  } },
  // Steel or rock giving way before it falls.
  groan: { pri: 2.7, cap: 2, gap: 0.3, vol: 0.75, reach: 380, late: true, takes: 2, make: (r) => new Clip(2.4, r).tone({ type: 'saw', f0: v(r, 88), f1: 52, amp: 0.7, time: 1.9, attack: 0.25, wobble: 0.09 }).tone({ type: 'saw', f0: v(r, 214), f1: 118, amp: 0.35, time: 1.6, attack: 0.3, wobble: 0.13 }).noise({ f0: 700, f1: 260, amp: 0.55, time: 1.8, attack: 0.2, q: 5, grain: 0.6 }).drive(1.3).done() },
  clatter: { pri: 1.5, cap: 3, gap: 0.05, vol: 0.4, reach: 150, late: true, takes: 4, make: (r) => { const c = new Clip(0.7, r); for (let i = 0; i < 5; i++) c.noise({ type: 'low', f0: 900 + r() * 1500, f1: 250, amp: 0.9 - i * 0.15, time: 0.05, at: i * 0.09 + r() * 0.05 }).tone({ f0: 180 + r() * 260, amp: 0.3, time: 0.06, at: i * 0.09 }); return c.done() } },
  // Bullets on wood, stone and glass; metal has clank.
  tick: { pri: 1.1, cap: 3, gap: 0.05, vol: 0.32, reach: 130, takes: 4, make: (r) => new Clip(0.2, r).noise({ f0: v(r, 1300, 0.3), f1: 420, amp: 1, time: 0.05, q: 1.4 }).tone({ f0: v(r, 240), f1: 110, amp: 0.5, time: 0.04 }).done() },
  // One more in a row; the pitch climbs with it.
  combo: { pri: 4.3, cap: 2, vol: 0.3, make: (r) => { const c = new Clip(0.6, r); c.noise({ f0: 1800, f1: 600, amp: 0.5, time: 0.04 }); bell(c, 587, 0, 0.8, 0.22); bell(c, 880, 0.05, 0.6, 0.3); return c.done() } },
  splash: { pri: 2.3, cap: 3, gap: 0.06, vol: 0.8, reach: 240, late: true, takes: 3, make: (r) => new Clip(1.7, r).tone({ f0: 110, f1: 38, amp: 0.7, time: 0.22 }).noise({ type: 'low', f0: 1500, f1: 260, amp: 1, time: 0.4 }).noise({ f0: v(r, 2600), f1: 900, amp: 0.55, time: 1.1, attack: 0.09, at: 0.06, grain: 0.35 }).done() },
  rumble: { pri: 1.6, cap: 2, gap: 0.4, vol: 0.9, reach: 700, takes: 2, make: (r) => new Clip(2.4, r).noise({ type: 'low', f0: v(r, 140), f1: 46, amp: 1, time: 1.7, attack: 0.3, grain: 0.3 }).tone({ f0: 44, f1: 30, amp: 0.4, time: 1.4, attack: 0.2, wobble: 0.1 }).done() },
  pop: { pri: 2.6, cap: 2, vol: 0.7, reach: 300, takes: 2, make: (r) => new Clip(0.5, r).noise({ f0: v(r, 2800), f1: 500, amp: 1, time: 0.09 }).tone({ f0: 540, f1: 130, amp: 0.6, time: 0.14 }).noise({ f0: 900, f1: 1800, amp: 0.25, time: 0.3, at: 0.05, grain: 0.3 }).done() },
  crack: { pri: 2.4, cap: 2, vol: 0.7, reach: 260, takes: 2, make: (r) => { const c = new Clip(0.7, r); for (let i = 0; i < 6; i++) c.noise({ f0: 400 + r() * 1300, f1: 260, amp: 1 - i * 0.12, time: 0.05 + r() * 0.06, at: i * 0.045 * (0.6 + r()), q: 2.4 }); return c.done() } },
  // --- Other jets
  gunAt: { pri: 1.2, cap: 4, gap: 0.03, vol: 0.34, reach: 130, takes: 4, make: (r) => new Clip(0.2, r).noise({ f0: v(r, 1300), f1: 340, amp: 1, time: 0.085 }).tone({ type: 'square', f0: v(r, 160), f1: 60, amp: 0.3, time: 0.06 }).drive(1.4).done() },
  flak: { pri: 1.7, cap: 3, gap: 0.05, vol: 0.55, reach: 260, takes: 3, make: (r) => new Clip(0.45, r).noise({ type: 'low', f0: v(r, 1500), f1: 150, amp: 1, time: 0.15 }).tone({ f0: v(r, 135), f1: 42, amp: 0.7, time: 0.13 }).drive(1.7).echo([0.12], 0.18).done() },
  missileAt: { pri: 1.9, cap: 2, vol: 0.5, reach: 200, takes: 2, make: (r) => new Clip(1, r).noise({ f0: v(r, 480), f1: 2200, amp: 1, time: 0.65, attack: 0.03, grain: 0.2 }).done() },
  birds: { pri: 0.8, cap: 2, vol: 0.35, reach: 140, takes: 3, make: (r) => { const c = new Clip(1.1, r); for (let i = 0; i < 9; i++) c.tone({ f0: 2300 + r() * 1100, f1: 1500 + r() * 700, amp: 0.4 + r() * 0.4, time: 0.09, at: r() * 0.85 }); for (let i = 0; i < 8; i++) c.noise({ f0: 900, amp: 0.3, time: 0.04, at: i * 0.1 }); return c.done() } },
}

// Loops that never stop; only their loudness and pitch change.
export const LOOPS = {
  burner: (r) => new Clip(3.25, r).noise({ type: 'low', f0: 900, amp: 1, time: 1e5, attack: 0.001, grain: 0.35 }).noise({ f0: 220, amp: 0.8, time: 1e5, attack: 0.001, grain: 0.2 }).loop(),
  wind: (r) => new Clip(4.25, r).noise({ f0: 1100, amp: 1, time: 1e5, attack: 0.001, q: 0.6 }).noise({ type: 'high', f0: 3500, amp: 0.25, time: 1e5, attack: 0.001 }).loop(),
  sea: (r) => {
    const c = new Clip(8.25, r).noise({ type: 'low', f0: 420, amp: 0.5, time: 1e5, attack: 0.001 })
    for (const at of [0.4, 3.0, 5.4]) c.noise({ f0: v(r, 900), f1: 420, amp: 0.8, time: 2.3, attack: 0.9, at, q: 0.6 })
    return c.loop()
  },
  jungle: (r) => {
    const c = new Clip(9.25, r).noise({ f0: 4300, amp: 0.1, time: 1e5, attack: 0.001, q: 7, grain: 0.4 })
    for (let i = 0; i < 26; i++) {
      const f = 1700 + r() * 2300, at = r() * 8.6
      for (let k = 0; k < 1 + r() * 4; k++) c.tone({ f0: f, f1: f * (0.75 + r() * 0.6), amp: 0.12 + r() * 0.3, time: 0.07 + r() * 0.05, at: at + k * 0.12 })
    }
    return c.loop()
  },
  // Loose plates shaking in the wind.
  rattle: (r) => { const c = new Clip(2.25, r).noise({ f0: 1500, amp: 0.25, time: 1e5, attack: 0.001, q: 2.5, grain: 0.6 }); for (let t = 0; t < 2.1; t += 0.035 + r() * 0.05) c.noise({ f0: 900 + r() * 1500, amp: 0.3 + r() * 0.5, time: 0.018, q: 3, at: t }); return c.loop() },
  jet: (r) => new Clip(2.25, r).noise({ f0: 620, amp: 1, time: 1e5, attack: 0.001, q: 0.8 }).noise({ type: 'low', f0: 260, amp: 1, time: 1e5, attack: 0.001 }).loop(),
}
// The drums of the music.
export const DRUMS = {
  kick: (r) => new Clip(0.35, r).tone({ f0: 150, f1: 44, amp: 1, time: 0.18 }).noise({ type: 'low', f0: 1500, amp: 0.2, time: 0.01 }).done(),
  snare: (r) => new Clip(0.3, r).noise({ f0: 1900, f1: 1200, amp: 1, time: 0.14 }).tone({ f0: 210, f1: 150, amp: 0.4, time: 0.08 }).done(),
  hat: (r) => new Clip(0.08, r).noise({ type: 'high', f0: 7500, amp: 1, time: 0.035 }).done(),
}
