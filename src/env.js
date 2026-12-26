// The only place Bloxity URLs come from. The platform tells the page which environment it is in
// (never guess from the hostname); production when nothing was told.
const PROD = {
  env: 'prod',
  apiUrl: 'https://api.bloxity.io',
  playUrl: 'https://play.bloxity.io',
  portalUrl: 'https://bloxity.io',
  staticUrl: 'https://static.bloxity.io',
}

export function bloxityEnv() {
  try {
    const told = window.Legion?.SDK?.environment?.()
    if (told?.apiUrl) return { ...PROD, ...told }
  } catch {
    // Older SDK builds have no environment().
  }
  return window.BLOXITY_ENV?.apiUrl ? { ...PROD, ...window.BLOXITY_ENV } : PROD
}
