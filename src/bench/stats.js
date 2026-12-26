// Turns frame times into the few numbers worth comparing.
export function summarize(list) {
  if (!list.length) return null
  const a = [...list].sort((x, y) => x - y)
  const at = (k) => a[Math.min(a.length - 1, Math.floor(k * a.length))]
  const mean = (l) => l.reduce((x, y) => x + y, 0) / l.length
  return { mean: mean(a), median: at(0.5), p95: at(0.95), worst1: mean(a.slice(Math.floor(a.length * 0.99))) }
}
