/**
 * M277 — the shop's own papers and when they end: licences, registration, insurance, the lease. Client-safe and pure.
 * Kept as compliance_items (category 'licence_<kind>', the end date in expiry_date), so the compliance page, its calendar and
 * its 90/60/30-day reminders cover them too.
 */
export const PAPERS = {
  liquor:    { label: 'Liquor licence',                stops: 'Without it the shop cannot sell alcohol.' },
  food:      { label: 'Food registration',             stops: 'Without it the shop cannot sell food.' },
  tobacco:   { label: 'Tobacco licence',               stops: 'Without it the shop cannot sell tobacco.' },
  lease:     { label: 'Lease',                         stops: 'When it ends the shop can lose its premises.' },
  workers:   { label: 'Workers compensation insurance', stops: 'The shop must have it to employ people.' },
  liability: { label: 'Public liability insurance',    stops: null },
  contents:  { label: 'Building or stock insurance',   stops: null },
  music:     { label: 'Music licence',                 stops: null },
  other:     { label: 'Something else',                stops: null },
} as const
export type PaperKind = keyof typeof PAPERS
export const PAPER_KEYS = Object.keys(PAPERS) as PaperKind[]
export const isPaperKind = (v: unknown): v is PaperKind => typeof v === 'string' && v in PAPERS
export const categoryOf = (k: PaperKind) => 'licence_' + k
export const kindOf = (category: string | null | undefined): PaperKind | null => { const k = String(category ?? '').replace(/^licence_/, ''); return String(category ?? '').startsWith('licence_') && isPaperKind(k) ? k : null }

/** One that can close the shop is said two months ahead, the rest one month: a licence takes weeks to renew. */
export const WARN_DAYS = { stops: 60, other: 30 } as const
export interface PaperRow { id: string; title: string | null; category: string | null; expiry_date?: string | null; status?: string | null }
export interface PaperState { kind: PaperKind; name: string; state: 'none' | 'ok' | 'soon' | 'ended'; days: number | null; words: string; stops: string | null }

const day = (ymd: string) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
export function paperState(r: PaperRow, today: string): PaperState | null {
  const kind = kindOf(r.category)
  if (!kind || r.status === 'na') return null
  const { label, stops } = PAPERS[kind], name = r.title?.trim() || label, end = r.expiry_date?.slice(0, 10) ?? null
  if (!end) return { kind, name, stops, state: 'none', days: null, words: 'No end date typed in yet' }
  const days = Math.round((Date.parse(end + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86400000)
  // It still counts on its last day.
  if (days < 0) return { kind, name, stops, state: 'ended', days, words: `Ended on ${day(end)}` }
  const near = days <= (stops ? WARN_DAYS.stops : WARN_DAYS.other)
  return { kind, name, stops, state: near ? 'soon' : 'ok', days, words: days === 0 ? 'Ends today' : near ? `Ends on ${day(end)}, in ${days} ${days === 1 ? 'day' : 'days'}` : `Until ${day(end)}` }
}
export interface NeedsPaper { id: string; name: string; words: string; stops: string | null; ended: boolean }
/** What the owner has to be told: ended first, then the nearest; one that can close the shop before one that cannot. */
export function needsYou(rows: PaperRow[], today: string): NeedsPaper[] {
  return rows.flatMap(r => { const s = paperState(r, today); return s && (s.state === 'ended' || s.state === 'soon') ? [{ r, s }] : [] })
    .sort((a, b) => Number(b.s.state === 'ended') - Number(a.s.state === 'ended') || Number(!!b.s.stops) - Number(!!a.s.stops) || a.s.days! - b.s.days!)
    .map(({ r, s }) => ({ id: r.id, name: s.name, words: s.words, stops: s.stops, ended: s.state === 'ended' }))
}
