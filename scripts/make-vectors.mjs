// Rewrites test/flight-vectors.json from the current flight code. Only for a deliberate change to
// how jets fly; then `npm run sync`.
import { writeFileSync } from 'node:fs'
import { createFlight, packFlight, stepFlight } from '../src/shared/flight.js'
import { CORAL_ISLES } from '../src/shared/map.js'

const idle = { aimYaw: 0, aimPitch: 0, throttle: 0, roll: 0, buttons: 0 }
// Each case: a start, then [steps, input] runs.
const CASES = {
  'level cruise': { start: [0, 300, 1000, 0, 0], runs: [[60, {}]] },
  'hard left turn then settle': { start: [0, 300, 1000, 0, 0], runs: [[45, { aimYaw: 2.4 }], [45, { aimYaw: 0.5 }]] },
  'turn across the +-pi seam': { start: [500, 300, 0, 3, 0], runs: [[60, { aimYaw: -3 }]] },
  'climb, dive and skim the sea': { start: [0, 90, 1500, 0, 0], runs: [[30, { aimPitch: 1.2 }], [150, { aimPitch: -1.3 }]] },
  'boost dry, keep holding, let go, boost again': { start: [0, 300, 1500, 0, 0], runs: [[150, { throttle: 1 }], [60, { throttle: 0 }], [30, { throttle: 1 }]] },
  'brake turn': { start: [0, 300, 0, 1, 0], runs: [[75, { throttle: -1, aimYaw: -1 }]] },
  'barrel rolls both ways': { start: [0, 300, 0, 0, 0], runs: [[1, { roll: 1 }], [70, {}], [1, { roll: -1 }], [40, {}]] },
  'guns overheat and recover': { start: [0, 300, 0, 0, 0], runs: [[120, { buttons: 1 }], [80, {}], [10, { buttons: 1 }]] },
  'autopilot turns back at the edge': { start: [2650, 300, 0, -1.57, 0], runs: [[240, { aimYaw: -1.57, throttle: 1, buttons: 1 }]] },
  'waits on the runway, then takes off': { start: [0, 16.9, 1500, 0, 0, 1], runs: [[30, { aimYaw: 1, throttle: 1, buttons: 7 }], [1, { buttons: 8 }], [90, { aimPitch: 0.3 }]] },
  'lands at base 2': { start: [-1700, 180, 1000, 2, 0, 0, 2], runs: [[1, { buttons: 16 }], [200, { aimYaw: 1 }], [400, {}]] },
  'ceiling': { start: [0, 960, 0, 0, 1], runs: [[90, { aimPitch: 1.3 }]] },
}
const flight = Object.entries(CASES).map(([name, { start, runs }]) => {
  const s = createFlight(...start)
  let shots = 0
  for (const [n, input] of runs) for (let i = 0; i < n; i++) if (stepFlight(s, { ...idle, ...input })) shots++
  return { name, start, runs, shots, end: packFlight(s) }
})
const heights = []
for (let i = 0; i < 60; i++) {
  const x = Math.round(Math.cos(i * 2.4) * i * 30)
  const z = Math.round(Math.sin(i * 2.4) * i * 30)
  heights.push([x, z, CORAL_ISLES.heightAt(x, z)])
}
writeFileSync(new URL('../test/flight-vectors.json', import.meta.url), JSON.stringify({ idle, flight, heights }, null, 1) + '\n')
console.log(flight.length, 'flight cases,', heights.length, 'heights')
