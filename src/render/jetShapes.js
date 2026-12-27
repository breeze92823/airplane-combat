// The eight silhouettes. Each is the one jet of jetModel.js with its curves changed, so every panel,
// flap and wheel stays where it belongs. Units: m; the nose points to -Z.
//   span: half the wing's width; sweep: m the tips move back; chord: times the depth of the wing
//   fin: times the height of the fins; lean: m the fin tips stand further apart; fins: false = none
//   body: times the width; tail: times the tailplanes; nose: m longer; canard, pods, spikes, dish: extra parts
const BASE = { span: 8.2, sweep: 0, chord: 1, fin: 1, lean: 0, body: 1, tail: 1, nose: 0 }
export const SHAPES = {
  sparrow: {},
  wasp: { span: 6.6, sweep: -1.1, chord: 0.86, fin: 0.9, lean: 0.5, body: 0.94, tail: 0.85, canard: true },
  bolt: { span: 5.9, sweep: 2.1, chord: 1.12, fin: 0.85, body: 0.88, tail: 0.8, nose: 2.2 },
  rhino: { span: 9, sweep: -1.6, chord: 1.2, fin: 1.1, body: 1.22, tail: 1.15, pods: true },
  hydra: { span: 8.8, sweep: 0.4, chord: 1.08, fin: 1, body: 1.05, racks: true },
  ghost: { span: 9.2, sweep: 1.7, chord: 1.3, fin: 0.42, lean: 1.9, body: 1.12, tail: 0.6, nose: 0.4 },
  guardian: { span: 9.4, sweep: -0.8, chord: 0.95, fin: 1.15, body: 1.08, dish: true },
  nova: { span: 7.4, sweep: -3.6, chord: 1.05, fin: 1.05, lean: 0.9, body: 0.96, nose: 1.2, canard: true, spikes: true },
}
export const shapeOf = (id) => ({ ...BASE, ...SHAPES[id] })
