// Who gets to be heard. A fixed number of voices; when all are busy the least important sound makes
// room, and a sound less important than all of them is not played at all. No Web Audio in here.
export class Voices {
  constructor(count, sounds) {
    this.sounds = sounds
    this.list = Array.from({ length: count }, (_, index) => ({ index, name: '', until: 0, pri: 0, start: -1, volume: 0 }))
    this.last = {} // when each sound last started
  }
  // Asks for a voice at time `now` for `length` s. volume 0..1 as heard. Returns
  //   { voice, steal }  play it there, or   { merge: voice }  make that one louder, or   null.
  ask(name, now, length, volume) {
    const s = this.sounds[name]
    if (volume < 0.012) return null
    let same = 0
    let quietest = null
    let newest = null
    for (const v of this.list) {
      if (v.until <= now || v.name !== name) continue
      same++
      if (!quietest || v.volume < quietest.volume) quietest = v
      if (!newest || v.start > newest.start) newest = v
    }
    if (s.gap && now - (this.last[name] ?? -9) < s.gap) return s.merge && newest ? { merge: newest } : null
    const pri = s.pri + Math.min(1, volume) * 0.9
    let pick = null
    if (same >= s.cap) {
      // Enough of these: only in place of a quieter one, or the oldest of its kind.
      if (quietest.volume > volume * 1.3) return s.merge ? { merge: quietest } : null
      pick = quietest
      for (const v of this.list) if (v.until > now && v.name === name && v.volume <= volume * 1.3 && v.start < pick.start) pick = v
    } else {
      for (const v of this.list) if (v.until <= now) { pick = v; break }
      if (!pick) {
        for (const v of this.list) if (!pick || v.pri < pick.pri || (v.pri === pick.pri && v.start < pick.start)) pick = v
        if (pick.pri >= pri) return null
      }
    }
    const steal = pick.until > now
    pick.name = name
    pick.start = now
    pick.until = now + length
    pick.pri = pri
    pick.volume = volume
    this.last[name] = now
    return { voice: pick, steal }
  }
  busy(now) {
    let n = 0
    for (const v of this.list) if (v.until > now) n++
    return n
  }
}
