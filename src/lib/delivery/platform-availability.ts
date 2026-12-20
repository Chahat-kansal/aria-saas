// FIX-ROUND-5 P6 (phone audit 4, U4) — Deliveroo ended its Australian operations in November 2022
// (audit sources: Deliveroo corporate announcement; BBC). An Australian business is not offered it to
// add or import. The platform is NOT deleted: a business outside Australia still sees it, and an AU
// business that already has a Deliveroo connection keeps seeing it (its history stays readable).

/** Platforms that no longer operate in a country (ISO-ish country value → platform keys). */
const WITHDRAWN: Record<string, readonly string[]> = { AU: ['deliveroo'] }

/** businesses.country as stored (null → Australia, the product's home market). */
export function countryCode(country: string | null | undefined): string {
  const c = (country ?? '').trim().toLowerCase()
  if (!c || c === 'au' || c === 'aus' || c === 'australia') return 'AU'
  return c.toUpperCase()
}

export function isPlatformOffered(platformKey: string, country: string | null | undefined, alreadyConnected = false): boolean {
  if (alreadyConnected) return true
  return !(WITHDRAWN[countryCode(country)] ?? []).includes(platformKey)
}
