// How each map looks: sky, light, sea, ground, plants, weather. Everything that draws reads SKY and SEA
// of config.js while it is built, so useMood() has to run before a map view is made.
import { Color } from 'three'
import { FOG, SEA, SKY } from './config.js'

const DAY = { ...SKY }
const WATER = { ...SEA }
const HAZE = { ...FOG }
export const GROUND = {
  // hold: how much steeper than usual snow or grass still holds on a slope.
  grass: ['#7ed957', '#4fb544', '#c3d65c', '#3b8f4a'], stone: ['#e5a576', '#c98058', '#f0cda2', '#b9a394'],
  beach: ['#ffe3a6', '#e9bd78'], arch: ['#ff7f7a', '#ff9d5c'], stack: '#e8a070', stackTop: '#7bd455',
}
const MOODS = {
  'coral-isles': { ground: GROUND, plants: ['palm', 'pine', 'broad', 'bush'], blades: true },
  'canyon-run': {
    sky: { zenith: '#2a86d8', horizon: '#ffe0b8', sunColor: '#ffe3b0', sunIntensity: 2.8, hemiSky: '#ffeed8', hemiGround: '#c98f63', hemiIntensity: 1.35 },
    sea: { deep: '#1a7fa8', shallow: '#6fe0cf' },
    ground: { grass: ['#e0a35c', '#cf8646', '#e8c27a', '#b5653a'], stone: ['#e07a48', '#b4482e', '#f5b27a', '#a8604a'], beach: ['#ffd79a', '#e0a262'], arch: ['#e8643c', '#d9552f'], stack: '#d9603a', stackTop: '#e8a050' },
    plants: ['bush'], blades: false,
  },
  'frost-peaks': {
    sky: { zenith: '#4a90d9', horizon: '#e3f2ff', sunColor: '#fff6ea', sunIntensity: 2.2, hemiSky: '#eef7ff', hemiGround: '#a8c0d8', hemiIntensity: 1.7 },
    sea: { deep: '#1d5f94', shallow: '#8fe0ee' },
    ground: { grass: ['#f7fbff', '#dcebf8', '#eaf4ff', '#ffffff'], hold: 0.2, stone: ['#8b9fb5', '#7a8fa8', '#b9cbdb', '#9fb0c2'], beach: ['#e8eef2', '#b9c8d2'], arch: ['#a9dcf5', '#8fcdf0'], stack: '#c4ecff', stackTop: '#ffffff' },
    plants: ['pine'], blades: false, weather: 'snow',
  },
  'neon-city': {
    sky: { zenith: '#0b1038', horizon: '#5a3f8f', sunColor: '#b9c8ff', sunIntensity: 1.25, hemiSky: '#8f9cff', hemiGround: '#5a3f7a', hemiIntensity: 1.35 },
    sea: { deep: '#101c52', shallow: '#3f6fd0', foam: '#cfd8ff' },
    ground: { grass: ['#5a6a8c', '#465576', '#66789a', '#3c4a68'], stone: ['#6f6a90', '#54507a', '#8a84b0', '#605c80'], beach: ['#8f8ab0', '#6a668c'], arch: ['#ff3fb4', '#3fd8ff'], stack: '#7a5cff', stackTop: '#ff3fb4' },
    plants: ['palm', 'bush'], blades: false,
  },
}
const TIMES = {
  sunset: { zenith: '#4a4fa8', horizon: '#ffb27a', sunColor: '#ffb070', sunIntensity: 2.2, hemiSky: '#ffd0b0', hemiGround: '#8f6a8a', hemiIntensity: 1.2 },
  night: { zenith: '#0a1236', horizon: '#33457f', sunColor: '#b9c8ff', sunIntensity: 1.15, hemiSky: '#8fa4e8', hemiGround: '#3f4a78', hemiIntensity: 1.3 },
}
export const WEATHERS = ['none', 'snow', 'rain', 'leaves', 'confetti', 'petals', 'embers']

// Sets SKY, SEA and FOG for a map (id), changed by an event (knobs, may be empty). Returns the mood.
export function useMood(id, knobs = {}) {
  const mood = MOODS[id] ?? MOODS['coral-isles']
  Object.assign(SKY, DAY, mood.sky)
  Object.assign(SEA, WATER, mood.sea)
  Object.assign(FOG, HAZE)
  if (TIMES[knobs.timeOfDay]) {
    Object.assign(SKY, TIMES[knobs.timeOfDay])
    if (knobs.timeOfDay === 'night') Object.assign(SEA, { deep: '#101c52', shallow: '#3f6fd0' })
  }
  if (knobs.skyColor) SKY.zenith = knobs.skyColor
  if (knobs.fogColor) SKY.horizon = knobs.fogColor
  if (knobs.lightTint) SKY.sunColor = `#${new Color(SKY.sunColor).lerp(new Color(knobs.lightTint), 0.65).getHexString()}`
  SKY.sunIntensity *= knobs.lightIntensity ?? 1
  SKY.hemiIntensity *= 0.5 + 0.5 * (knobs.lightIntensity ?? 1)
  const thick = knobs.fogDensity ?? 0
  FOG.near = HAZE.near * (1 - thick * 0.75)
  FOG.far = HAZE.far * (1 - thick * 0.5)
  return { ground: GROUND, ...mood, weather: knobs.weather && knobs.weather !== 'none' ? knobs.weather : mood.weather ?? 'none' }
}
