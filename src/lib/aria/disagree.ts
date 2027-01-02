import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { addDaysYmd, businessToday } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { getRevenueSnapshot } from '@/lib/aria/revenue-snapshot'
import { opposed } from '@/lib/aria/council-conflicts'
import { agentWord } from '@/lib/aria/agent-words'

/**
 * S8c ENGINES-DISAGREE — when two parts of Aria say different things about the same thing, the owner sees both,
 * with where each came from, and settles it. Aria never picks one quietly and never averages them.
 *
 * Compared by code, and only where it is certain they mean the same thing: the same product's order amount, the
 * same product's price, opposite advice about one product or about staff hours, and a brief's takings against the
 * till's own. A figure that is missing is not a disagreement.
 *
 * Settling is not approving. The one that is chosen still waits for its yes; the other is put away.
 */
export const DOC = 'disagreements' as const
type Queue = 'agent' | 'decision' | 'draft' | 'fact'
export interface Claim { ref: string; source: string; says: string; value: number | null; at: string; why: string | null }
export interface Disagreement { /** The item, outlet or day they are about. */ subject: string; key: string; about: string; measure: 'order' | 'price' | 'advice' | 'takings'; claims: Claim[] }
interface Settled { key: string; kept: string; at: string }
interface Doc { settled: Settled[] }
const normalise = (raw: unknown): Doc => ({ settled: Array.isArray((raw as Doc | null)?.settled) ? (raw as Doc).settled.slice(0, 200) : [] })

export interface RawClaim extends Claim { subject: string; about: string; measure: Disagreement['measure'] }
const money = (c: number) => '$' + (c / 100).toFixed(2)
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: unknown) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
type Row = Record<string, unknown>
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {})

/** Order amounts within a tenth, and prices to the cent, are the same answer. */
function differ(m: Disagreement['measure'], a: Claim, b: Claim): boolean {
  if (a.value === null || b.value === null) return false
  if (m === 'order') return Math.abs(a.value - b.value) > Math.max(1, Math.max(a.value, b.value) * 0.1)
  return Math.abs(a.value - b.value) >= (m === 'takings' ? 100 : 1)
}
/** Pure: claims → the things two different parts of Aria do not agree on. The newest from each part speaks for it. */
export function findDisagreements(claims: RawClaim[], settled: readonly Settled[] = []): Disagreement[] {
  const by = new Map<string, RawClaim[]>(), done = new Set(settled.map(s => s.key)), out: Disagreement[] = []
  for (const c of [...claims].sort((a, b) => b.at.localeCompare(a.at))) {
    const k = c.measure + '|' + c.subject, list = by.get(k) ?? []
    if (!list.some(x => x.source === c.source)) list.push(c)
    by.set(k, list)
  }
  for (const list of by.values()) {
    const keep = list.filter(c => list.some(o => o !== c && (c.measure === 'advice' ? opposed(c.says, o.says) : differ(c.measure, c, o))))
    if (keep.length < 2) continue
    const key = keep.map(c => c.ref).sort().join('+')
    if (!done.has(key)) out.push({ subject: keep[0].subject, key, about: keep[0].about, measure: keep[0].measure, claims: keep.map(({ ref, source, says, value, at, why }) => ({ ref, source, says, value, at, why })) })
  }
  return out.sort((a, b) => b.claims[0].at.localeCompare(a.claims[0].at))
}

/** Pure: what each waiting card claims. */
export function claimsFrom(p: { agents: Row[]; decisions: Row[]; drafts: Row[] }): RawClaim[] {
  const out: RawClaim[] = [], linked = new Set(p.agents.map(a => text(obj(a.decision_data).draft_id)).filter(Boolean))
  const order = (ref: string, source: string, at: string, why: string | null, id: unknown, name: unknown, qty: unknown) => {
    const q = num(qty), pid = text(id); if (!pid || q === null || q <= 0) return
    out.push({ ref, source, at, why, subject: pid, about: `How many ${text(name) ?? 'of this item'} to order`, measure: 'order', value: q, says: `Order ${q}` })
  }
  const price = (ref: string, source: string, at: string, why: string | null, id: unknown, name: unknown, dollars: unknown) => {
    const d = num(dollars), pid = text(id); if (!pid || d === null || d <= 0) return
    out.push({ ref, source, at, why, subject: pid, about: `The price of ${text(name) ?? 'this item'}`, measure: 'price', value: Math.round(d * 100), says: `Charge ${money(Math.round(d * 100))}` })
  }
  for (const a of p.agents) {
    const d = obj(a.decision_data), ref = 'agent:' + a.id, who = agentWord(a.agent_type), at = String(a.created_at), why = text(a.reasoning)
    if (a.agent_type === 'reorder') for (const l of (Array.isArray(d.lines) ? d.lines : []) as Row[]) order(ref, who, at, why, l.product_id, l.product_name, l.qty)
    if (a.agent_type === 'pricing') price(ref, who, at, why, d.product_id, d.product_name, d.suggested_price)
  }
  for (const r of p.drafts) {
    if (linked.has(String(r.id))) continue
    for (const l of (Array.isArray(r.items) ? r.items : []) as Row[]) order('draft:' + r.id, 'Weekly order' + (text(r.supplier_name) ? ' for ' + text(r.supplier_name) : ''), String(r.created_at), text(r.aria_reasoning), l.product_id, l.product_name, l.manual_qty ?? l.suggested_qty)
  }
  for (const r of p.decisions) {
    const d = obj(r.action_data), ref = 'decision:' + r.id, who = agentWord(r.agent_type), at = String(r.created_at), why = text(r.reasoning) ?? text(r.description)
    price(ref, who, at, why, d.product_id, d.product_name, d.suggested_price ?? d.new_price)
    const words = text(r.title) ?? '', pid = text(d.product_id)
    if (pid && words) out.push({ ref, source: who, at, why, subject: pid, about: `What to do with ${text(d.product_name) ?? 'this item'}`, measure: 'advice', value: null, says: words })
    if (/\b(staff|roster|shifts?|hours)\b/i.test(words)) out.push({ ref, source: who, at, why, subject: 'staff:' + (text(r.outlet_id) ?? ''), about: 'Staff hours', measure: 'advice', value: null, says: words })
  }
  return out
}

export async function readDisagreements(bid: string, now = new Date()): Promise<{ items: Disagreement[]; not_read: string[] }> {
  const nowIso = now.toISOString(), from = new Date(now.getTime() - 14 * 86_400_000).toISOString(), not_read: string[] = []
  const rows = async (what: string, q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> => { const r = await q; if (r.error) { console.error('[disagree]', what, 'not read:', r.error.message); not_read.push(what); return [] } return (r.data ?? []) as Row[] }
  const live = (r: Row) => !r.expires_at || String(r.expires_at) > nowIso
  const [agents, decisions, drafts, doc, facts] = await Promise.all([
    rows('the agents’ cards', supabaseAdmin.from('agent_decisions').select('id, agent_type, decision_data, reasoning, created_at, expires_at').eq('business_id', bid).eq('status', 'pending').gte('created_at', from).order('created_at', { ascending: false }).limit(200)),
    rows('what is waiting for you', allRows(supabaseAdmin.from('aria_autopilot_actions').select('id, agent_type, title, description, reasoning, action_data, outlet_id, created_at, expires_at').eq('business_id', bid).eq('status', 'pending').gte('created_at', from).order('created_at', { ascending: false }).order('id'))),
    rows('draft orders', supabaseAdmin.from('purchase_order_drafts').select('id, supplier_name, items, aria_reasoning, created_at').eq('business_id', bid).eq('draft_type', 'ai_generated').in('status', ['draft', 'pending_approval']).gte('created_at', from).order('created_at', { ascending: false }).limit(50)),
    loadDoc(bid, DOC).then(d => normalise(d.config)).catch((e: Error) => { console.error('[disagree] settled ones not read:', e.message); not_read.push('what you already settled'); return { settled: [] } as Doc }),
    takings(bid, now).catch((e: Error) => { console.error('[disagree] takings not compared:', e.message); not_read.push('the takings in your brief'); return [] as RawClaim[] }),
  ])
  return { items: findDisagreements([...claimsFrom({ agents: agents.filter(live), decisions: decisions.filter(live), drafts }), ...facts], doc.settled), not_read }
}

/** The takings this morning's brief gave for yesterday, beside the till's own. */
async function takings(bid: string, now: Date): Promise<RawClaim[]> {
  const tz = await resolveBusinessTimezone(bid), today = businessToday(tz, now), day = addDaysYmd(today, -1)
  const { data, error } = await supabaseAdmin.from('pos_daily_briefings').select('id, yesterday_revenue, generated_at').eq('business_id', bid).eq('briefing_date', today).eq('briefing_type', 'morning').limit(1).maybeSingle()
  if (error) throw new Error(error.message)
  const said = num(data?.yesterday_revenue)
  if (!data || said === null) return []
  const till = await getRevenueSnapshot(bid, day, tz), about = `Takings for ${Number(day.slice(8))}/${Number(day.slice(5, 7))}`
  const c = (ref: string, source: string, dollars: number, at: string, why: string): RawClaim => ({ ref, source, at, why, subject: day, about, measure: 'takings', value: Math.round(dollars * 100), says: money(Math.round(dollars * 100)) })
  return [c('fact:till:' + day, 'Your till', till.revenue, now.toISOString(), 'Every completed sale that day, added up just now.'), c('fact:brief:' + data.id, 'This morning’s brief', said, String(data.generated_at), 'The figure as it was when the brief was written. A sale rung up offline, or changed later, would not be in it.')]
}

/** One item off an order that is still waiting. Written only if its state and total are still what was read, so a change the owner is making at that moment is not lost. */
async function takeOff(bid: string, userId: string, queue: Queue, id: string, productId: string, note: string, at: string): Promise<'done' | 'gone' | 'failed'> {
  const bad = (e: { message: string } | null) => { if (e) console.error('[disagree] an order line was not taken off:', e.message); return !!e }
  const without = (lines: unknown) => (Array.isArray(lines) ? lines as Row[] : []).filter(l => String(l.product_id) !== productId)
  const draft = async (draftId: string): Promise<'done' | 'gone' | 'failed'> => {
    const { data: r, error } = await supabaseAdmin.from('purchase_order_drafts').select('id, items, status, total_cost_cents').eq('id', draftId).eq('business_id', bid).in('status', ['draft', 'pending_approval']).maybeSingle()
    if (bad(error)) return 'failed'
    if (!r) return 'gone'
    const items = without(r.items); let total = 0
    for (const i of items) total += (num(i.manual_qty) ?? num(i.suggested_qty) ?? num(i.qty) ?? 0) * (num(i.unit_cost_cents) ?? 0)
    const q = supabaseAdmin.from('purchase_order_drafts').update(items.length ? { items, total_cost_cents: Math.round(total) } : { status: 'cancelled' }).eq('id', draftId).eq('business_id', bid).eq('status', r.status)
    const { data: w, error: e } = await (r.total_cost_cents === null ? q.is('total_cost_cents', null) : q.eq('total_cost_cents', r.total_cost_cents)).select('id')
    return bad(e) ? 'failed' : (w ?? []).length ? 'done' : 'failed'
  }
  if (queue === 'draft') return draft(id)
  if (queue !== 'agent') return 'gone'
  const { data: a, error } = await supabaseAdmin.from('agent_decisions').select('id, decision_data').eq('id', id).eq('business_id', bid).eq('status', 'pending').maybeSingle()
  if (bad(error)) return 'failed'
  if (!a) return 'gone'
  const data = obj(a.decision_data), lines = without(data.lines); let total = 0
  for (const l of lines) total += num(l.total) ?? (num(l.qty) ?? 0) * (num(l.unit_cost) ?? 0)
  const linked = text(data.draft_id)
  if (linked && await draft(linked) === 'failed') return 'failed'
  const { data: w, error: e } = await supabaseAdmin.from('agent_decisions')
    .update(lines.length ? { decision_data: { ...data, lines, total_cost: +total.toFixed(2) } } : { status: 'rejected', reviewed_by: userId, reviewed_at: at, outcome: { message: note } })
    .eq('id', id).eq('business_id', bid).eq('status', 'pending').select('id')
  return bad(e) ? 'failed' : (w ?? []).length ? 'done' : 'gone'
}

export type SettleResult = { ok: true; put_away: number } | { ok: false; status: number; error: string }
/** The owner's answer. Read again first: a pair that is no longer there is not settled blind. */
export async function settle(bid: string, userId: string, key: string, keep: string, now = new Date()): Promise<SettleResult> {
  const d = (await readDisagreements(bid, now)).items.find(x => x.key === key)
  if (!d || !d.claims.some(c => c.ref === keep)) return { ok: false, status: 409, error: 'This has changed since you opened it. Have another look.' }
  const at = now.toISOString(), note = `You settled “${d.about}” another way: ${d.claims.find(c => c.ref === keep)!.says} (${d.claims.find(c => c.ref === keep)!.source})`
  let put_away = 0
  for (const c of d.claims) {
    const [queue, id] = [c.ref.split(':')[0] as Queue, c.ref.slice(c.ref.indexOf(':') + 1)]
    if (c.ref === keep || queue === 'fact') continue
    // M11P2 — a whole order is not thrown away because one line of it was different: only that line comes off. An order with nothing left is put away.
    if (d.measure === 'order') {
      const r = await takeOff(bid, userId, queue, id, d.subject, note, at)
      if (r === 'failed') return { ok: false, status: 500, error: 'The other order could not be changed, so nothing was settled. Try again.' }
      if (r === 'done') put_away++
      continue
    }
    const q = queue === 'agent'
      ? supabaseAdmin.from('agent_decisions').update({ status: 'rejected', reviewed_by: userId, reviewed_at: at, outcome: { message: note } }).eq('id', id).eq('business_id', bid).eq('status', 'pending').select('id')
      : supabaseAdmin.from('aria_autopilot_actions').update({ status: 'dismissed', resolved_by: userId, resolved_at: at, outcome_note: note }).eq('id', id).eq('business_id', bid).eq('status', 'pending').select('id')
    const { data, error } = await q
    if (error) return { ok: false, status: 500, error: 'The other one could not be put away, so nothing was settled. Try again.' }
    put_away += (data ?? []).length
  }
  await mutateDoc(bid, DOC, normalise, x => ({ doc: { settled: [{ key, kept: keep, at }, ...x.settled.filter(s => s.key !== key)].slice(0, 200) } }))
  return { ok: true, put_away }
}
