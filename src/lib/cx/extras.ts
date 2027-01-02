/** MS-GUEST — the shapes and the sums behind shop-extras.ts. PURE and client-safe. */
export interface WeekChallenge { id: string; title: string; target: number; progress: number; points: number; ends: string | null }
export interface Place { id: string; name: string | null; slug: string | null; suburb: string | null; city: string | null; postcode: string | null; lat: number | null; lng: number | null; logo_url: string | null }
export interface NearbyShop { name: string; slug: string; place: string | null; logo: string | null; km: number | null }
export const NEAR_KM = 5

const at = (p: Place): [number, number] | null => {
  const lat = p.lat == null ? NaN : Number(p.lat), lng = p.lng == null ? NaN : Number(p.lng)
  return Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0) ? [lat, lng] : null
}
/** Straight-line distance in kilometres, or null when either shop has no position saved. */
export function kmBetween(a: Place, b: Place): number | null {
  const p = at(a), q = at(b)
  if (!p || !q) return null
  const rad = Math.PI / 180, s = Math.sin((q[0] - p[0]) * rad / 2) ** 2 + Math.cos(p[0] * rad) * Math.cos(q[0] * rad) * Math.sin((q[1] - p[1]) * rad / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(s)))
}
/** Near is within 5 km, or the same postcode when a position is missing. A distance is only said when both positions are known. */
export function nearTo(here: Place, shops: Place[], max = 6): NearbyShop[] {
  return shops.filter(s => s.id !== here.id && s.slug && s.name?.trim()).flatMap(s => {
    const km = kmBetween(here, s)
    if (km === null ? !(here.postcode?.trim() && here.postcode.trim() === s.postcode?.trim()) : km > NEAR_KM) return []
    return [{ name: s.name!.trim(), slug: s.slug!, place: s.suburb || s.city || null, logo: s.logo_url, km }]
  }).sort((a, b) => (a.km ?? NEAR_KM) - (b.km ?? NEAR_KM) || a.name.localeCompare(b.name)).slice(0, max)
}
export const kmWords = (km: number): string => (km < 1 ? 'Less than 1 km' : 'About ' + Math.round(km) + ' km')
