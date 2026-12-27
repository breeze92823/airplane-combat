// Every client setting that is not a gameplay number (those are in shared/tuning.js).
import { LOOKS } from './shared/looks.js'

// --- Identity -------------------------------------------------------------
export const GAME_SLUG = 'airplane-combat' // the slug on bloxity.io: SDK init, token and reward checks
export const HOSTING_ID = 'airplane-combat' // the id on Bloxity hosting: matchmaker and room directory
export const GAME_TITLE = 'Jet Clash'

// Forces the Bloxity SDK and avatar CDN to be treated as unavailable (see .env.example).
export const DEV_MODE = import.meta.env?.VITE_DEV_MODE === 'true'

// --- Look --------------------------------------------------------------------
export const SKY = {
  zenith: '#1273ee',
  horizon: '#b5e8ff',
  sunColor: '#fff1d0',
  sunIntensity: 2.6,
  sunElevation: 48, // degrees above the horizon
  sunAzimuth: 35,
  hemiSky: '#dff1ff',
  hemiGround: '#9fb88f',
  hemiIntensity: 1.5,
  envIntensity: 0.4,
  exposure: 1.0,
}
// Tuned together for a 5 km arena: the far edge fades into the horizon, and a near plane of 1.5 m
// keeps the depth buffer fine enough for shorelines on the other side of the map.
export const FOG = { near: 900, far: 4600 }
export const VIEW = { near: 1.5, far: 9000 }
// The land (render/terrain.js). lod: m up to which the full and the half detail are drawn, times the
// preset's `land`.
export const TERRAIN = { texture: 384, lod: [420, 1250] }
export const SEA = { size: 8500, deep: '#0f86dc', shallow: '#4fe3e0', foam: '#ffffff' }

// The shadow map around the own jet (lighting.js): half its width, how far the light stands off, m.
export const SHADOW = { size: 1024, reach: 34, above: 160, below: 260, bias: -0.0006, normalBias: 0.05 }

// Jet colours, [main, accent]. The first five are also the colours of the home bases.
export const PAINTS = [
  ['#ff4f4f', '#ffffff'],
  ['#2f8bff', '#ffd23f'],
  ['#ffb720', '#3b3f55'],
  ['#35c46a', '#ffffff'],
  ['#a35bff', '#ffd23f'],
  // Then the ones from the hangar, in the order of shared/looks.js.
  ...LOOKS.filter((l) => l.kind === 'paint').map((l) => l.colors),
]
export const PAINT_IDS = LOOKS.filter((l) => l.kind === 'paint').map((l) => l.id)

// The chase camera (flightCamera.js).
export const CHASE = {
  fov: 66,
  boostFov: 15, // degrees wider at full boost
  minHorizontalFov: 48, // phones held upright see at least this much sideways
  distance: 25, // m behind the jet
  height: 6.5, // m above it
  aimBias: 0.6, // 0 = look along the nose, 1 = look along the aim
  lookEase: 9, // 1/s
  followEase: 16, // 1/s
  bank: 0.32, // share of the jet's bank the camera takes
  shakeDecay: 5, // 1/s
}

// Input (input.js, touch.js).
export const CONTROLS = {
  mouse: 0.0021, // rad of aim per pixel
  touchLook: 0.0062, // rad of view per pixel of finger drag, on foot
  mouseLead: 0.95, // rad the aim may run ahead of the nose
  stickLead: 0.58, // rad of aim offset at full stick
  stickCurve: 1.6, // > 1 = finer near the centre
  stickEase: 14, // 1/s
  keySteer: 0.75, // share of full stick held keys give
  doubleTap: 260, // ms between taps for a barrel roll
  deadZone: 0.08,
  swipe: 45, // px of sideways swipe for a barrel roll
}

// Default (fallback) character look, used only when player.glb cannot load.
export const CHARACTER_COLORS = { skin: '#f2c79a', suit: '#2f6fd0', hair: '#4a2f1c' }
export const PLAYER_DIMS = { radius: 0.75, height: 1.8 } // m
export const MATERIAL_PBR = { PLAYER: { roughness: 0.7, metalness: 0 } }

// --- Graphics presets, picked by the Bloxity graphics_quality setting ----------
// lod: m to the simplest jet model; the full one is drawn up to 0.4 of it. shadows: a real shadow map. land: how far terrain detail reaches. particles: share of the smoke and debris drawn.
export const GRAPHICS_PRESETS = {
  Low: { land: 0.55, antialias: false, dpr: 1, bloom: false, shadows: false, particles: 0.4, lod: 160 },
  Medium: { land: 0.75, antialias: false, dpr: 1.25, bloom: false, shadows: false, particles: 0.7, lod: 260 },
  High: { cloudSteps: 9, land: 1, antialias: true, dpr: 2, bloom: true, shadows: true, particles: 1, lod: 420 },
  Ultra: { cloudSteps: 15, land: 1.4, antialias: true, dpr: 2, bloom: true, shadows: true, particles: 1, lod: 700 },
}

// Sun shafts (postfx.js): quarter-size, only drawn while the sun is somewhere in front.
export const RAYS = { strength: 0.6, samples: 28 }

// The lens (postfx.js): sideways streaks of bright lights, reflections of the sun, dark corners.
export const LENS = { streak: 0.16, flare: 0.05, vignette: 0.42 }

// Bloom (postfx.js): only HDR-bright pixels glow (tracers, flames, explosions, lava).
export const BLOOM = { strength: 0.32, spread: 0.75, threshold: 1.6 }

// Phones and tablets default to a lighter preset when the portal sends no value, and every preset
// is capped there: bloom is a full-screen blur, and DPR 3 renders 9x the pixels.
export const COARSE_POINTER = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
export const DEFAULT_GRAPHICS = COARSE_POINTER ? 'Medium' : 'High'
export const MOBILE_GRAPHICS_CAP = { land: 0.75, dpr: 1.5, particles: 0.7, lod: 260 }

// The preset to render with on this device. name: a key of GRAPHICS_PRESETS.
export function graphicsPreset(name) {
  const p = GRAPHICS_PRESETS[name]
  if (!COARSE_POINTER) return p
  const cap = MOBILE_GRAPHICS_CAP
  return { ...p, dpr: Math.min(p.dpr, cap.dpr), bloom: false, shadows: false, particles: Math.min(p.particles, cap.particles), lod: Math.min(p.lod, cap.lod), land: Math.min(p.land, cap.land) }
}

// Automatic quality (quality.js): the chosen preset is the best it gives, this is how it backs off.
export const AUTO_QUALITY = {
  scales: [1, 0.85, 0.72, 0.6], // share of the preset's resolution, tried before any effect goes
  minDpr: 0.7, // never blurrier than this many pixels per CSS pixel
  window: 1, // s of frames judged together
  slowFps: 55, // below this for slowWindows windows in a row: one level down
  slowWindows: 2,
  fastFps: 58, // above this for upAfter s: one level up
  upAfter: 12,
  upAfterMax: 180, // each step up that had to be taken back doubles the wait, up to this
  helped: 0.92, // all levels together must cut the frame time to this share, or it was not the graphics
  rest: 120, // s to leave it alone then
  stall: 250, // ms: longer frames are not counted
}

// --- Bloxity (bloxity.js, avatar/) -------------------------------------------------
// SDK setting keys this game listens for; listening makes the control appear in the portal's menu.
// Values arrive as strings, volumes as '0'..'100'.
export const SETTINGS = {
  master_volume: { def: '80', type: 'number', min: 0, max: 100 },
  music_volume: { def: '60', type: 'number', min: 0, max: 100 },
  graphics_quality: { def: DEFAULT_GRAPHICS, type: 'enum', values: ['Low', 'Medium', 'High', 'Ultra'] },
  camera_sensitivity: { def: '1', type: 'number', min: 0.1, max: 5 },
  show_fps: { def: 'false', type: 'bool' },
}

// The base rig, measured from player.glb: origin at the feet, 6.4 units tall at bind pose.
export const RIG_HEIGHT = 6.4
// Bind-pose values of the rig nodes the SDK proportions drive.
export const RIG = { armOffsetX: 2, legOffsetX: 0.6, neckOffsetY: 0.6 }
// getProportions() ranges, straight from the SDK spec; clamped before they reach the scene graph.
export const PROPORTIONS = {
  height: { def: 1, min: 0.5, max: 1.6 },
  shoulderWidth: { def: 1, min: 0.5, max: 1.5 },
  armLength: { def: 1, min: 0.05, max: 3 },
  legOffsetX: { def: 1, min: -0.7, max: 5 },
  torsoScaleX: { def: 1, min: 0.3, max: 2 },
  neckHeight: { def: 1, min: 0.94, max: 1.2 },
  headScale: { def: 1, min: 0.3, max: 2.6 },
}

export const FONT_FAMILY = 'Fredoka'

export function clamp(n, min, max) {
  return n < min ? min : n > max ? max : n
}

// Coerce one raw SDK string against its SETTINGS entry.
export function coerceSetting(key, raw) {
  const spec = SETTINGS[key]
  if (!spec) return raw
  const value = raw === '' || raw == null ? spec.def : raw
  if (spec.type === 'bool') return value === 'true' || value === true
  if (spec.type === 'enum') return spec.values.includes(value) ? value : spec.def
  const n = Number(value)
  return clamp(Number.isFinite(n) ? n : Number(spec.def), spec.min, spec.max)
}
