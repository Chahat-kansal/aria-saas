/** M56 — the reads behind the numbers on Home. Server only; the caller has checked who is asking. The figures are the live page's own (artifacts/data-ledger). */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { buildArtifactLedger, defaultLedgerSources } from '@/lib/artifacts/data-ledger'
import { liveTiles, toolNamesFromTurn, type LiveTile } from '@/lib/artifacts/live/live'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { toAESTWallClock } from '@/lib/date-au'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { LOOK_BACK_DAYS, MOST_TILES, normaliseTiles, offerFrom, type Asked, type TileDoc } from './habit'

export interface HomeTiles { tiles: LiveTile[]; offer: { key: string; label: string; times: number } | null; catalogue?: Array<{ key: string; label: string }>; full: boolean }
/** Names for an offer made before any figure is read. The same words as the live page. */
const NAMES: Record<string, string> = {
  takings_today: 'today’s takings', takings_week_to_date: 'this week’s takings', takings_last_7d: 'the last 7 days’ takings', takings_month_to_date: 'this month’s takings', revenue_30d: 'the last 30 days’ takings',
  sales_count_today: 'how many sales today', sales_count_week_to_date: 'how many sales this week', sales_count_last_7d: 'how many sales in 7 days', sales_count_month_to_date: 'how many sales this month',
  labour_cost_7d: 'the last 7 days’ wages', low_stock_lines: 'what is low on stock', loyalty_members: 'how many loyalty members',
}

export async function loadHomeTiles(businessId: string, userId: string, o: { catalogue?: boolean } = {}, now = Date.now()): Promise<HomeTiles> {
  const doc = normaliseTiles((await loadDoc(businessId, 'home_tiles')).config)
  const [figures, asked] = await Promise.all([doc.keys.length || o.catalogue ? readFigures(businessId, doc.keys) : null, questions(businessId, userId, now).catch((e: Error) => { console.error('[home-tiles] questions not read, so no offer:', e.message); return [] as Asked[] })])
  const offer = offerFrom(asked, doc)
  return { tiles: figures?.tiles ?? [], offer: offer && NAMES[offer.key] ? { ...offer, label: NAMES[offer.key] } : null, full: doc.keys.length >= MOST_TILES, ...(o.catalogue ? { catalogue: figures?.catalogue ?? [] } : {}) }
}
async function readFigures(businessId: string, keys: string[]) {
  const all = defaultLedgerSources(businessId, null), built = await buildArtifactLedger(businessId, { sources: { snapshot: all.snapshot, dashboard: all.dashboard } })
  return { tiles: liveTiles(built.ledger, keys, toolNamesFromTurn(built.turn)), catalogue: Object.values(built.ledger.figures).filter(f => f.unit !== 'text').map(f => ({ key: f.key, label: f.label })) }
}
/** This person's own questions. Never another person's, and never a private chat. */
async function questions(businessId: string, userId: string, now: number): Promise<Asked[]> {
  const since = new Date(now - LOOK_BACK_DAYS * 86_400_000).toISOString(), tz = await resolveBusinessTimezone(businessId)
  const { data, error } = await supabaseAdmin.from('aria_conversations').select('messages, last_message_at, created_at').eq('business_id', businessId).eq('user_id', userId).eq('is_incognito', false).is('deleted_at', null).gte('last_message_at', since).order('last_message_at', { ascending: false }).limit(60)
  if (error) throw new Error(error.message)
  const out: Asked[] = []
  for (const c of data ?? []) for (const m of (Array.isArray(c.messages) ? c.messages : []) as Array<{ role?: unknown; content?: unknown; ts?: unknown; superseded_by?: unknown }>) {
    if (m?.role !== 'user' || typeof m.content !== 'string' || m.superseded_by) continue // an edited question is asked once
    const at = String(m.ts ?? c.last_message_at ?? c.created_at)
    if (Number.isFinite(Date.parse(at)) && at >= since) out.push({ text: m.content, day: toAESTWallClock(at, tz).toISOString().slice(0, 10) })
  }
  return out
}
export async function changeTiles(businessId: string, c: { pin?: string; unpin?: string; no?: string }): Promise<{ doc: TileDoc; full: boolean }> {
  const { doc, result } = await mutateDoc<TileDoc, boolean>(businessId, 'home_tiles', normaliseTiles, d => {
    if (c.pin && !d.keys.includes(c.pin) && d.keys.length >= MOST_TILES) return { doc: d, result: true }
    const keys = d.keys.filter(k => k !== c.unpin)
    return { doc: normaliseTiles({ keys: c.pin ? [...keys, c.pin] : keys, no: c.no ? [...d.no, c.no] : d.no.filter(k => k !== c.pin) }), result: false }
  })
  return { doc, full: !!result }
}
