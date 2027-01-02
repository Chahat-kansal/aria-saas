/** M208 — what a shop's home page says about visiting it: open now, hours, address, phone, photos, reviews. All from what the shop has on file; a part that is not there is left out. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getBusinessAddress } from '@/lib/business-address'
import { DAY_NAMES, formatAuTime, normaliseTime, WEEK_ORDER, type HoursRow } from '@/lib/trading-hours'
import { formatAuDate, toAESTWallClock } from '@/lib/date-au'
import { openingStatus } from './opening-status'

export interface HomeReview { name: string; rating: number; text: string; when: string }
export interface HomeFacts {
  /** MB8 — a few times a table for two is still free today. */
  tables?: string[]
  status: { state: 'open' | 'closed' | 'unknown'; label: string }; today: number; hours: Array<{ day: number; name: string; text: string }>
  address: string; mapsUrl: string | null; phone: string | null; photos: string[]
  reviews: HomeReview[]; /** Google's own average and count, and when Aria last read them. null = never read. */ rating: { average: number; count: number; read: string | null } | null
}
export interface HomeBiz { id: string; name: string; timezone: string | null; phone?: string | null; community_cover_url?: string | null; google_average_rating?: number | null; google_rating?: number | null; google_total_reviews?: number | null; google_review_count?: number | null; google_reviews_last_synced?: string | null }

const PICTURE = /^(https:\/\/|\/(?!\/))/, NOT_PICTURE = /\.(mp4|mov|webm|m3u8)(\?|$)/i
/** The first name and an initial: enough to read as a person, not a full name on somebody else's page. */
export const shortName = (n: string | null): string => { const p = (n ?? '').trim().split(/\s+/).filter(Boolean); return p.length ? p[0] + (p.length > 1 ? ' ' + p[p.length - 1][0].toUpperCase() + '.' : '') : 'A customer' }
const cut = (t: string) => { const s = t.trim().replace(/\s+/g, ' '); return s.length > 220 ? s.slice(0, 220).replace(/\s+\S*$/, '') + '…' : s }

export function hoursList(rows: HoursRow[]): HomeFacts['hours'] {
  return WEEK_ORDER.flatMap(day => {
    const r = rows.find(x => Number(x.day_of_week) === day), a = normaliseTime(r?.open_time), b = normaliseTime(r?.close_time)
    return !r ? [] : r.is_closed ? [{ day, name: DAY_NAMES[day], text: 'Closed' }] : a && b ? [{ day, name: DAY_NAMES[day], text: `${formatAuTime(a)} to ${formatAuTime(b)}` }] : []
  })
}
export async function loadHomeFacts(b: HomeBiz, now = new Date()): Promise<HomeFacts & { rows: HoursRow[] }> {
  const [hours, address, posts, reviews] = await Promise.all([
    supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', b.id).limit(14),
    getBusinessAddress(b.id),
    supabaseAdmin.from('community_posts').select('media_urls, is_story').eq('business_id', b.id).eq('status', 'published').not('media_urls', 'is', null).order('published_at', { ascending: false }).limit(12),
    // The newest with words, whatever they say: a shop's good ones picked out would mislead.
    supabaseAdmin.from('google_reviews').select('reviewer_name, rating, comment, review_date').eq('business_id', b.id).not('comment', 'is', null).order('review_date', { ascending: false }).limit(8),
  ])
  for (const [what, r] of [['hours', hours], ['photos', posts], ['reviews', reviews]] as const) if (r.error) console.error('[home]', what, 'read failed:', r.error.message)
  const rows = (hours.data ?? []) as HoursRow[], s = openingStatus(rows, b.timezone, now), photos = new Set<string>()
  for (const p of (posts.data ?? []) as Array<{ media_urls: string[] | null; is_story: boolean | null }>) if (!p.is_story) for (const u of p.media_urls ?? []) if (typeof u === 'string' && PICTURE.test(u) && !NOT_PICTURE.test(u)) photos.add(u)
  if (b.community_cover_url && PICTURE.test(b.community_cover_url)) photos.add(b.community_cover_url)
  const day = (iso: string | null | undefined) => (iso && Number.isFinite(Date.parse(iso)) ? formatAuDate(toAESTWallClock(iso, b.timezone).toISOString().slice(0, 10)) : '')
  const where = address?.formatted ?? '', average = Number(b.google_average_rating) || Number(b.google_rating) || 0, count = Number(b.google_total_reviews) || Number(b.google_review_count) || 0
  return {
    rows, status: { state: s.state, label: s.label }, today: toAESTWallClock(now.toISOString(), b.timezone).getUTCDay(), hours: hoursList(rows), address: where,
    mapsUrl: where ? address?.mapsUrl ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.name}, ${where}`)}` : null,
    phone: (b.phone ?? '').trim() || null, photos: [...photos].slice(0, 9),
    reviews: ((reviews.data ?? []) as Array<{ reviewer_name: string | null; rating: number; comment: string | null; review_date: string }>).filter(r => r.comment?.trim()).slice(0, 3).map(r => ({ name: shortName(r.reviewer_name), rating: Number(r.rating) || 0, text: cut(r.comment!), when: day(r.review_date) })),
    rating: average > 0 && count > 0 ? { average, count, read: day(b.google_reviews_last_synced) || null } : null,
  }
}
const SCHEMA_DAY = DAY_NAMES
/** For search engines. Reviews are left out on purpose: Google asks sites not to mark up ratings of themselves or ones collected from elsewhere. */
export function homeJsonLd(f: HomeFacts & { rows: HoursRow[] }, a: { food: boolean; menuUrl: string; bookUrl: string | null; address: { line1: string | null; suburb: string | null; state: string | null; postcode: string | null; country: string; lat: number | null; lng: number | null } | null }): Record<string, unknown> {
  const open = f.rows.flatMap(r => { const o = normaliseTime(r.open_time), c = normaliseTime(r.close_time); return !r.is_closed && o && c ? [{ '@type': 'OpeningHoursSpecification', dayOfWeek: SCHEMA_DAY[Number(r.day_of_week)], opens: o, closes: c }] : [] }), p = a.address
  return {
    '@type': a.food ? 'FoodEstablishment' : 'Store', ...(f.phone ? { telephone: f.phone } : {}), ...(open.length ? { openingHoursSpecification: open } : {}), ...(f.mapsUrl ? { hasMap: f.mapsUrl } : {}),
    ...(a.food ? { hasMenu: a.menuUrl, acceptsReservations: !!a.bookUrl } : {}),
    ...(p && (p.line1 || p.suburb) ? { address: { '@type': 'PostalAddress', ...(p.line1 ? { streetAddress: p.line1 } : {}), ...(p.suburb ? { addressLocality: p.suburb } : {}), ...(p.state ? { addressRegion: p.state } : {}), ...(p.postcode ? { postalCode: p.postcode } : {}), addressCountry: p.country } } : {}),
    ...(p && p.lat !== null && p.lng !== null ? { geo: { '@type': 'GeoCoordinates', latitude: p.lat, longitude: p.lng } } : {}),
  }
}
