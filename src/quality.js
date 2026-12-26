// Automatic quality. The portal's graphics_quality setting is the ceiling; when frames come too
// slowly the resolution drops first, then the effects, and both come back when there is room.
import { AUTO_QUALITY as Q, GRAPHICS_PRESETS, graphicsPreset } from './config.js'

const NAMES = Object.keys(GRAPHICS_PRESETS) // lightest first

// Every step from a preset down, best first: { dpr: pixels per CSS pixel, preset }. Steps that would
// change nothing on this screen or device are left out.
export function qualityLevels(name, screenDpr) {
  let preset = graphicsPreset(name)
  const best = Math.min(screenDpr, preset.dpr)
  const levels = []
  for (const scale of Q.scales) {
    const dpr = Math.min(best, Math.max(Q.minDpr, best * scale))
    if (!levels.length || dpr < levels[levels.length - 1].dpr * 0.95) levels.push({ dpr, preset })
  }
  const { dpr } = levels[levels.length - 1]
  for (let i = NAMES.indexOf(name) - 1; i >= 0; i--) {
    const next = graphicsPreset(NAMES[i])
    if (next.bloom === preset.bloom && next.shadows === preset.shadows && next.particles === preset.particles && next.lod === preset.lod) continue
    preset = next
    levels.push({ dpr, preset })
  }
  return levels
}

// Decides the level from frame times alone. Not every slow frame is the graphics' fault (a slow
// processor, a browser held at 30 fps to save power): if even the lowest level helps nothing, it
// goes back to where it was and leaves it alone for a while.
export function createGovernor(count) {
  let level = 0
  let sum = 0 // ms in this window
  let frames = 0
  let slow = 0 // slow windows in a row
  let calm = 0 // s of fast windows in a row
  let upWait = Q.upAfter // s of calm asked for before going up; doubles when going up was a mistake
  let settle = 0 // windows to ignore after a change
  let climbed = false // the last change was upwards
  let from = null // where a way down began: { level, ms }
  let rest = 0 // s left of leaving it alone
  let pace = 1000 / Q.slowFps // ms: the best this screen has managed; some refresh a little below 60

  function move(to) {
    level = to
    slow = calm = 0
    settle = 1
    return true
  }
  function judge(ms, seconds) {
    pace = Math.min(pace, ms)
    if (rest > 0) {
      rest -= seconds
      return false
    }
    if (settle > 0) {
      settle--
      return false
    }
    if (ms > Math.max(1000 / Q.slowFps, pace * 1.04)) {
      calm = 0
      if (++slow < Q.slowWindows) return false
      if (climbed) {
        climbed = false
        upWait = Math.min(upWait * 2, Q.upAfterMax)
      }
      from ||= { level, ms }
      if (level < count - 1) return move(level + 1)
      const start = from
      from = null
      slow = 0
      if (ms < start.ms * Q.helped) return false // slow still, but better than it was
      rest = Q.rest
      return start.level !== level && move(start.level)
    }
    slow = 0
    from = null
    if (ms > Math.max(1000 / Q.fastFps, pace * 1.02)) {
      calm = 0
      return false
    }
    calm += seconds
    if (level === 0 || calm < upWait) return false
    climbed = true
    return move(level - 1)
  }

  return {
    get level() {
      return level
    },
    // One frame of `ms`. True when the level changed.
    frame(ms) {
      if (ms > Q.stall) return false // a hidden tab or a one-off hitch says nothing about the graphics
      sum += ms
      frames++
      if (sum < Q.window * 1000) return false
      const mean = sum / frames
      const seconds = sum / 1000
      sum = frames = 0
      return judge(mean, seconds)
    },
  }
}
