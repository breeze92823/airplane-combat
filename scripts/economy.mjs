// When does a player get what? Plays the economy for weak, average and strong pilots and prints a table.
// `node scripts/economy.mjs`. Run it after changing a price, a level or a payout.
import { CASH, ENDLESS } from '../src/shared/tuning.js'
import { JETS, levelOf, UPGRADE_LEVELS, UPGRADES, upgradePrice } from '../src/shared/jets.js'
import { CRATE } from '../src/shared/looks.js'
import { LOG_TIERS, logGain, logTier } from '../src/shared/log.js'
import { DAILY_CASH, dailyGoals, WEEKLY } from '../src/shared/goals.js'

// Five minutes of each kind of pilot, mostly against bots. smash: Cash for scenery; boss: share of its visits they help to win; hours: how long they play a day.
const PILOTS = {
  weak: { bots: 2, people: 0.3, wings: 1.5, assists: 0.7, targets: 1, smash: 25, boss: 0.35, missions: 0.4, hours: 0.75 },
  average: { bots: 4, people: 0.8, wings: 2.5, assists: 1, targets: 1.5, smash: 50, boss: 0.6, missions: 0.7, hours: 1 },
  strong: { bots: 7, people: 2, wings: 4, assists: 1.2, targets: 2, smash: 80, boss: 0.85, missions: 0.95, hours: 1.5 },
}
const ROUND_HOURS = 5 / 60
const AIR = 0.85 // of the time they are in the air
const VISITS = 300 / (ENDLESS.bossEvery + ENDLESS.bossStay) // of the airship in five minutes
const crate = CRATE.reduce((n, c) => n + c.chance * (c.cash ?? 0), 0)

export function play(p, hours = 200) {
  const perRound = ENDLESS.pay * AIR * (5 / ENDLESS.payEvery) + VISITS * p.boss * (CASH.boss + 3 * CASH.bossPart) + p.bots * CASH.botTakedown + p.people * CASH.takedown + p.wings * CASH.wingTakedown + p.assists * CASH.assist + p.targets * 10 + p.smash
  let cash = 0, xp = 0, h = 0, today = 0, day = 0
  const up = Object.fromEntries(UPGRADES.map((u) => [u.id, 0]))
  const owned = new Set(['sparrow'])
  const got = {}
  const at = {}
  const gain = (n) => { cash += n; xp += n }
  // The Flight Log: what each month's playing earns on top (a style item counts for nothing here).
  let month = 0, logged = 0, paid = 0
  const track = (n) => {
    if (Math.floor(day / 30) !== month) { month = Math.floor(day / 30); logged = paid = 0 }
    logged += n
    while (paid < Math.min(LOG_TIERS, logTier(logged))) { const g = logGain(month, ++paid); gain(g.cash ?? (g.crates ? crate : 0)) }
  }
  const newDay = () => {
    gain(DAILY_CASH[day % 7])
    gain(dailyGoals(day).reduce((n, g) => n + g.cash, 0) * p.missions + p.missions ** 3 * crate)
    gain((WEEKLY.reduce((n, g) => n + g.cash, 0) * p.missions) / 7)
  }
  newDay()
  while (h < hours) {
    gain(perRound)
    track(perRound)
    h += ROUND_HOURS
    if ((today += ROUND_HOURS) >= p.hours) { today = 0; day++; newDay() }
    // Buys the next jet when they can. Upgrades only from what they do not need for it soon.
    for (;;) {
      const next = JETS.find((j) => !owned.has(j.id))
      if (next && cash >= next.price && levelOf(xp) >= next.level) {
        cash -= next.price
        owned.add(next.id)
        got[next.id] = { hours: h, day: day + 1, round: Math.round(h / ROUND_HOURS) }
        continue
      }
      const u = UPGRADES.filter((x) => up[x.id] < UPGRADE_LEVELS).sort((a, b) => up[a.id] - up[b.id])[0]
      const price = u && upgradePrice(up[u.id])
      if (!u || cash < price || (next && price > next.price * 0.06)) break
      cash -= price
      up[u.id]++
    }
    for (const mark of [1, 5, 20, 60]) if (h >= mark && !at[mark]) at[mark] = `L${levelOf(xp)}, ${owned.size} jets, ${Object.values(up).reduce((a, b) => a + b)} up`
  }
  return { perRound, got, at }
}

if (process.argv[1]?.endsWith('economy.mjs')) {
  for (const [name, p] of Object.entries(PILOTS)) {
    const r = play(p)
    console.log(`\n${name}: $${Math.round(r.perRound)} in five minutes, ${p.hours} h a day`)
    console.log(' ', JETS.slice(1).map((j) => `${j.name} ${r.got[j.id] ? `${r.got[j.id].hours.toFixed(1)} h (day ${r.got[j.id].day})` : 'later'}`).join(' · '))
    console.log(' ', Object.entries(r.at).map(([h, s]) => `${h} h: ${s}`).join(' | '))
  }
}
export { PILOTS }
