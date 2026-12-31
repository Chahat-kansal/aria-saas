/** SPEED-2 — which site's roster was on screen last, on this device, for this business. A convenience: storage that is off or full changes nothing. */
const KEY = 'aria.rosterSite'
export function recallSite(businessId: string | null | undefined): string | null {
  if (!businessId) return null
  try { const [bid, site] = (localStorage.getItem(KEY) ?? '').split('|'); return bid === businessId && site ? site : null } catch { return null }
}
export function keepSite(businessId: string | null | undefined, site: string | null): void {
  if (!businessId) return
  try { if (site) localStorage.setItem(KEY, `${businessId}|${site}`); else localStorage.removeItem(KEY) } catch { /* not kept */ }
}
