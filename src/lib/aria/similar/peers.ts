/** BEAT-THEM-1 — the shops that said yes, kept in agent_settings ('peer_sharing'). Off until the owner turns it on; turning it off deletes the figures at once. Names never leave here. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { mutateDoc, loadDoc } from '@/lib/inbox/store'
import { getRevenueForRange } from '@/lib/aria/revenue-snapshot'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, businessToday } from '@/lib/date-au'
import { loadComparison, WINDOW } from './load'
import type { Comparison } from './compare'
import type { GroupKey } from './ato'
import { NONE, normaliseSharing, peerLines, peersOf, rounded, type PeerFigures, type PeerLine, type PeerShop, type SharingDoc } from './peers-rules'

const change = <R,>(bid: string, fn: (d: SharingDoc) => { doc: SharingDoc; result?: R }) => mutateDoc<SharingDoc, R>(bid, 'peer_sharing', normaliseSharing, fn)
export const loadSharing = async (bid: string): Promise<SharingDoc> => normaliseSharing((await loadDoc(bid, 'peer_sharing')).config)

/** The four figures this shop would give, exactly as they would leave it. */
export async function figuresOf(bid: string, c: Comparison): Promise<PeerFigures> {
  const line = (k: 'goods' | 'labour' | 'rent') => c.lines.find(l => l.key === k)?.yours ?? null; if (!c.lines.length) return NONE
  const tz = await resolveBusinessTimezone(bid), today = businessToday(tz), r = await getRevenueForRange(bid, addDaysYmd(today, -WINDOW), addDaysYmd(today, -1), tz)
  return rounded({ goods: line('goods'), labour: line('labour'), rent: line('rent'), basket: r.transaction_count > 0 ? r.revenue / r.transaction_count : null })
}

export interface PeerAnswer { on: boolean; since: string | null; group: GroupKey | null; plural: string | null; gives: PeerFigures; /** Other owners in the group. Shown only once sharing. */ shops: number; lines: PeerLine[]; owner: boolean }
export async function peerAnswer(bid: string, isOwner: boolean, now = new Date()): Promise<PeerAnswer> {
  const [doc, c] = await Promise.all([loadSharing(bid), loadComparison(bid)]), gives = await figuresOf(bid, c), base = { on: doc.on, since: doc.since, group: c.group, plural: c.plural, gives, owner: isOwner }
  // Give to see: a shop that shares nothing is told nothing about the others.
  if (!doc.on) return { ...base, shops: 0, lines: [] }
  const rows = await allRows(supabaseAdmin.from('agent_settings').select('business_id, config').eq('agent_type', 'peer_sharing').order('business_id')); if (rows.error) throw new Error('shops read failed: ' + rows.error.message)
  const docs = ((rows.data ?? []) as Array<{ business_id: string; config: unknown }>).map(r => ({ business_id: r.business_id, doc: normaliseSharing(r.config) })).filter(r => r.doc.on || r.business_id === bid), ids = docs.map(d => d.business_id)
  const who = await allRowsFor(ids, some => supabaseAdmin.from('businesses').select('id, user_id, is_active').in('id', some).order('id')); if (who.error) throw new Error('owners read failed: ' + who.error.message)
  const owner = new Map(((who.data ?? []) as Array<{ id: string; user_id: string | null; is_active: boolean | null }>).filter(b => b.user_id && b.is_active !== false).map(b => [b.id, b.user_id!]))
  const all: PeerShop[] = docs.filter(d => owner.has(d.business_id)).map(d => ({ ...d, owner: owner.get(d.business_id)! })), peers = peersOf({ business_id: bid, owner: owner.get(bid) ?? bid, group: c.group }, all, now.getTime())
  return { ...base, shops: peers.length, lines: peerLines(gives, peers) }
}

/** Yes: these figures, from now. No: they are gone, and the next answer anybody gets is without them. */
export async function setSharing(bid: string, on: boolean, now = new Date()): Promise<void> {
  if (!on) { await change(bid, () => ({ doc: normaliseSharing({ on: false }) })); return }
  const c = await loadComparison(bid), figures = await figuresOf(bid, c)
  await change(bid, d => ({ doc: { on: true, since: d.since ?? now.toISOString(), group: c.group, figures, at: now.toISOString() } }))
}
/** Once a week: the shops that said yes, worked out again. One that said no meanwhile stays out. */
export async function refreshSharing(now = new Date()): Promise<{ shops: number; failed: number }> {
  const rows = await allRows(supabaseAdmin.from('agent_settings').select('business_id, config').eq('agent_type', 'peer_sharing').order('business_id')); if (rows.error) throw new Error('shops read failed: ' + rows.error.message)
  let shops = 0, failed = 0
  for (const r of (rows.data ?? []) as Array<{ business_id: string; config: unknown }>) {
    if (!normaliseSharing(r.config).on) continue
    try { const c = await loadComparison(r.business_id), figures = await figuresOf(r.business_id, c); await change(r.business_id, d => ({ doc: d.on ? { ...d, group: c.group, figures, at: now.toISOString() } : d })); shops++ } catch (e) { failed++; console.error('[peers] not worked out:', r.business_id, (e as Error).message) }
  }
  return { shops, failed }
}
/** The shops that said yes. Anything that puts shops' figures together asks here first. */
export async function shopsSharing(): Promise<Set<string>> {
  const rows = await allRows(supabaseAdmin.from('agent_settings').select('business_id, config').eq('agent_type', 'peer_sharing').order('business_id')); if (rows.error) throw new Error('shops read failed: ' + rows.error.message)
  return new Set(((rows.data ?? []) as Array<{ business_id: string; config: unknown }>).filter(r => normaliseSharing(r.config).on).map(r => r.business_id))
}
