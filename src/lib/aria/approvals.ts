import { decisionPrint } from '@/lib/decisions/exact'
import { cannotUndoDecision } from '@/lib/undo/can-undo'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { groupApprovals, sortOf, type Approval, type Approvals } from './approvals-shared'
import { OWNER_VISIBLE_ACTIONS_OR } from '@/lib/aria/ops-alerts'

/**
 * GAPS-1 (K11) — ONE LIST OF WHAT IS WAITING ON THE OWNER, over the two tables that never met:
 *   'decision'  aria_autopilot_actions — the phone app's Decisions and Autopilot
 *   'idea'      aria_actions           — Ask's "Awaiting you" and plans saved from a chat
 * READ ONLY. Each tap goes to the route that already owns that table, with its own gates (role, money
 * step-up, not twice): POST /api/owner/decisions and PATCH /api/aria/actions/<id>. Who may approve what is
 * exactly what it was.
 */
export const DECISION_DAYS = 14
export type { Approval, Approvals } from './approvals-shared'
const CARRIED = new Set(['connector_write', 'connector_read'])
const CARRIED_YES = 'Aria does this when you approve.'
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** What a yes does, in words. The approve page says the same. */
export const onYes = (kind: unknown): string => kind === 'refund_owed' ? 'Approve sends this money back to the customer’s card now.' : kind === 'supplier_payment_details_changed' ? 'Approve only after you’ve phoned them on a number you already had. Aria then treats these as their details.' : CARRIED.has(String(kind)) ? CARRIED_YES : 'Approving records your yes. You still do it yourself.'

/** Pure: rows of both queues → the list, repeats folded, urgent first, then newest. */
export function mergeApprovals(decisions: Array<Record<string, unknown>>, ideas: Array<Record<string, unknown>>, older: number): Approvals {
  const by = new Map<string, Approval>()
  const add = (a: Omit<Approval, 'key' | 'ids'>, id: string) => {
    // An amount is part of what is being agreed to: two bills with one title stay two lines. So are two messages to one person with different words (V2).
    const key = (a.on_yes === CARRIED_YES ? a.detail + '|' : '') + a.queue + '|' + a.title.toLowerCase().replace(/\s+/g, ' ') + '|' + (a.amount_cents ?? '')
    const have = by.get(key)
    if (have) { have.ids.push(id); if (a.prints) have.prints = { ...have.prints, ...a.prints }; return }
    by.set(key, { ...a, key, ids: [id] })
  }
  const newest = (x: Record<string, unknown>, y: Record<string, unknown>) => String(y.created_at).localeCompare(String(x.created_at))
  for (const r of [...decisions].sort(newest)) add({
    queue: 'decision', sort: sortOf(r.kind, r.domain), title: text(r.title) ?? 'A decision is waiting', detail: text(r.description),
    // APPROVE-FIX-2 — an idea's figure is Aria's guess at its effect, not money being approved. Six guesses added up to
    // "$-125.50 waiting" on the founder's phone.
    amount_cents: r.kind === 'hypothesis' || r.amount_cents === null || r.amount_cents === undefined ? null : Number(r.amount_cents),
    needs_stepup: r.requires_stepup === true, urgent: r.priority === 'urgent', created_at: String(r.created_at),
    on_yes: onYes(r.kind), ...(cannotUndoDecision(r.kind) ? { cannot_undo: true } : {}), prints: { [String(r.id)]: decisionPrint(r) },
  }, String(r.id))
  for (const r of [...ideas].sort(newest)) add({
    queue: 'idea', sort: 'Ideas', title: text(r.title) ?? 'An idea is waiting', detail: text(r.recommendation), amount_cents: null,
    needs_stepup: false, urgent: r.priority === 'high', created_at: String(r.created_at),
    on_yes: r.status === 'proposed' ? 'A plan you saved. Approving records your yes. You still do it yourself.' : 'Approving records your yes, so Aria can check later whether it helped. You still do it yourself.',
  }, String(r.id))
  const items = [...by.values()].sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.created_at.localeCompare(a.created_at))
  const priced = items.filter(i => i.amount_cents !== null)
  return { items, total: items.length, older, amount_cents: priced.reduce((n, i) => n + (i.amount_cents ?? 0), 0), without_amount: items.length - priced.length, groups: groupApprovals(items) }
}

/** Throws when either queue cannot be read: half a list shown as the whole one is a wrong list. */
export async function listApprovals(businessId: string, now = new Date()): Promise<Approvals> {
  const since = new Date(now.getTime() - DECISION_DAYS * 86_400_000).toISOString(), nowIso = now.toISOString()
  const live = 'expires_at.is.null,expires_at.gt.' + nowIso
  const [d, i, o] = await Promise.all([
    supabaseAdmin.from('aria_autopilot_actions').select('id, title, description, amount_cents, requires_stepup, priority, kind, domain, created_at, action_type, action_data')
      .eq('business_id', businessId).eq('status', 'pending').or(live).gte('created_at', since).order('created_at', { ascending: false }).limit(500),
    supabaseAdmin.from('aria_actions').select('id, title, recommendation, priority, status, created_at')
      .eq('business_id', businessId).in('status', ['pending', 'proposed']).or(OWNER_VISIBLE_ACTIONS_OR).order('created_at', { ascending: false }).limit(200),
    supabaseAdmin.from('aria_autopilot_actions').select('id', { count: 'exact', head: true })
      .eq('business_id', businessId).eq('status', 'pending').or(live).lt('created_at', since),
  ])
  for (const r of [d, i, o]) if (r.error) throw new Error(r.error.message)
  return mergeApprovals(d.data ?? [], i.data ?? [], o.count ?? 0)
}
