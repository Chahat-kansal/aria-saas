/**
 * M33 — where the record is kept. No new table: every check is one row of pos_audit_log (the shop's own log, which an owner can read and nobody
 * can change from the app), and a fridge or freezer temperature is ALSO the reading in pos_temperature_logs that the stock app and Close the
 * day already write and read (fresh.ts), under the same id. What to check is a dated list in agent_settings. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { logTemp } from '@/lib/inventory/fresh'
import { deviceTime } from '@/lib/pos/register-sync'
import { toAESTStart, toAESTEnd } from '@/lib/date-au'
import { atSite, judge, LIMITS, listOn, normaliseList, type Check, type Entry, type ListVersion } from './record'

export const ACTION = 'food_check'
export interface Who { userId: string; staffId: string | null; name: string }
type Meta = { check?: Check; by?: string } | null

export const loadVersions = async (bid: string): Promise<ListVersion[]> => normaliseList((await loadDoc(bid, 'food_safety')).config).versions
export async function saveList(bid: string, v: ListVersion): Promise<ListVersion[]> {
  const { doc } = await mutateDoc(bid, 'food_safety', normaliseList, d => ({ doc: { versions: [...d.versions, v] } }))
  return doc.versions
}

/** The same id twice is the same check. null = kept. */
export async function keepCheck(bid: string, who: Who, sent: Check, kept = false, main: string | null = null, now = new Date()): Promise<string | null> {
  const got = now.toISOString(), at = deviceTime(sent.at, now.getTime()), made = deviceTime(sent.made_at, now.getTime())
  const check: Check = { ...sent, at, made_at: made < at ? at : made }
  const db = supabaseAdmin
  const had = await db.from('pos_audit_log').select('id').eq('id', check.id).eq('business_id', bid).maybeSingle()
  if (had.error) throw new Error(had.error.message)
  if (had.data) return null
  const other = check.fixes ?? check.about
  if (other) {
    const [a, t] = await Promise.all([db.from('pos_audit_log').select('id').eq('id', other).eq('business_id', bid).eq('action', ACTION).maybeSingle(), db.from('pos_temperature_logs').select('id').eq('id', other).eq('business_id', bid).maybeSingle()])
    if (a.error ?? t.error) throw new Error((a.error ?? t.error)!.message)
    if (!a.data && !t.data) return 'The entry this belongs to was not found.'
  }
  check.limit = check.kind === 'delivery' && check.side ? LIMITS[check.side] : null
  if (check.kind === 'temp') {
    // The number it is measured against is the shop's own, from the list in use that day; never what the phone says.
    const versions = atSite(await loadVersions(bid), check.site ?? main, main), { venueYmd } = await import('@/lib/ui/venue-time'), { resolveBusinessTimezone } = await import('@/lib/aria/business-timezone')
    const day = venueYmd(at, await resolveBusinessTimezone(bid)), find = (v: ListVersion | null | undefined) => v?.places.find(p => p.id === check.on), place = find(listOn(versions, day)) ?? [...versions].reverse().map(find).find(Boolean)
    if (!place) return 'That place is not on the list.'
    Object.assign(check, { name: place.name, side: place.side, limit: place.limit })
    // Somebody is there: they are asked. Kept with no signal and sent later: nobody is, and the record shows that nothing was written.
    if (!kept && judge(check)?.ok === false && !check.done) return `That is out of range: the list says ${judge(check)!.rule}. Write what was done.`
    if (place.side !== 'hot' && !check.fixes) { const r = await logTemp(db, bid, check.site ?? null, place.name, check.reading!, place.limit, who.staffId ?? who.userId, who.name, { id: check.id, at }); if (!r.ok) throw new Error('temperature not written') }
  }
  const { error } = await db.from('pos_audit_log').insert({ id: check.id, business_id: bid, action: ACTION, reason_note: check.name.slice(0, 300) || null, performed_by: who.userId, created_at: got, metadata: { check, by: who.name, by_staff_member_id: who.staffId, source: 'food_record' } })
  if (error && error.code !== '23505') throw new Error(error.message)
  return null
}

/** Everything written down for these days, late ones and corrections included. */
export async function readEntries(bid: string, from: string, to: string, tz: string): Promise<Entry[]> {
  const start = toAESTStart(from, tz), end = toAESTEnd(to, tz)
  const [log, temps] = await Promise.all([
    // created_at is when it reached Aria, so it is never before the check itself: no upper end, or a late one would be missed.
    allRows(supabaseAdmin.from('pos_audit_log').select('id, created_at, metadata').eq('business_id', bid).eq('action', ACTION).gte('created_at', start).order('id')),
    allRows(supabaseAdmin.from('pos_temperature_logs').select('id, location, reading_c, threshold_c, logged_at, created_at, logged_by_name, outlet_id').eq('business_id', bid).gte('logged_at', start).lte('logged_at', end).order('id')),
  ])
  if (log.error ?? temps.error) throw new Error((log.error ?? temps.error)!.message)
  const mine = ((log.data ?? []) as Array<{ id: string; created_at: string; metadata: Meta }>).flatMap(r => (r.metadata?.check ? [{ ...r.metadata.check, id: r.id, by: r.metadata.by || 'Not known', got_at: new Date(r.created_at).toISOString(), source: 'record' as const }] : []))
  const ids = new Set(mine.map(e => e.id)), inside = (iso: string) => Date.parse(iso) >= Date.parse(start) && Date.parse(iso) <= Date.parse(end)
  const stock = ((temps.data ?? []) as Array<{ id: string; location: string; reading_c: number; threshold_c: number | null; logged_at: string; created_at: string | null; logged_by_name: string | null; outlet_id: string | null }>).filter(t => !ids.has(t.id)).map((t): Entry => ({
    id: t.id, kind: 'temp', site: t.outlet_id, at: new Date(t.logged_at).toISOString(), made_at: new Date(t.logged_at).toISOString(), on: null, name: t.location, side: 'cold', limit: t.threshold_c == null ? null : Number(t.threshold_c), reading: Number(t.reading_c), by: t.logged_by_name || 'Not known', got_at: new Date(t.created_at ?? t.logged_at).toISOString(), source: 'stock',
  }))
  const shown = new Set([...mine, ...stock].filter(e => inside(e.at)).map(e => e.id))
  return [...mine, ...stock].filter(e => shown.has(e.id) || shown.has(e.fixes ?? '') || shown.has(e.about ?? '') || (e.kind === 'cooling' && mine.some(s => s.batch === e.batch && shown.has(s.id))))
}
