// The one thing to save for next, as a line in the HUD. s: the `profile` message, cash and xp live.
import { JETS, levelOf, UPGRADE_LEVELS, UPGRADES, upgradePrice, xpFor } from './shared/jets.js'

const money = (n) => `$${n.toLocaleString('en')}`
export function nextGoal(s, cash, xp) {
  if (!s) return ''
  const jet = JETS.find((j) => !s.jets.includes(j.id))
  if (jet) {
    if (cash < jet.price) return `${jet.name}: ${money(jet.price - cash)} to go`
    if (levelOf(xp) < jet.level) return `${jet.name}: ${money(xpFor(jet.level) - xp)} more to level ${jet.level}`
    return `You can buy the ${jet.name}!`
  }
  const up = UPGRADES.filter((u) => s.up[u.id] < UPGRADE_LEVELS).sort((a, b) => s.up[a.id] - s.up[b.id])[0]
  if (!up) return ''
  const price = upgradePrice(s.up[up.id])
  return cash < price ? `${up.name} ${s.up[up.id] + 1}: ${money(price - cash)} to go` : `You can upgrade your ${up.name.toLowerCase()}!`
}
