/**
 * PARITY-2A PHASE 2 — APPROVE / EDIT / REJECT ON THE DEFAULT ASK SURFACE (decision #12, approved
 * by the founder 20 Dec 2026).
 *
 * ⚠️ NO NEW APPROVAL PATH. Both requests below are the ones the classic page already makes
 * (classic/page.tsx `confirmAction` and `cancelAction`):
 *
 *   approve → POST /api/aria/ask         { message: 'confirm', conversation_id }
 *             → the pending-action lane → executeAction → settleConfirmedAction, behind every gate
 *               the server already applies. The client decides nothing about whether it may run.
 *   reject  → POST /api/aria/ask/action  { intent: 'cancel', conversation_id }
 *             → clears `pending_action`, so a later "yes" has nothing to confirm.
 *
 * ⚠️ A REJECT NEVER EXECUTES. It goes to the route that only clears, and its body carries no
 * confirmation word — `action-approval.test.ts` asserts both, and the mutation check flips it.
 *
 * Pure: no fetch, no React — the surface does the I/O, this decides its shape.
 */

import { actionPrint, confirmWith } from '@/lib/decisions/exact'

/** The planned action as the route sends it (`action-planner.ts` PlannedAction), read defensively. */
export interface ProposedAction {
  type: string
  title: string
  description: string
  preview: string[]
  affected_count: number
  payload: Record<string, unknown>
  estimated_impact?: string
  reversible?: boolean
  risk?: 'low' | 'medium' | 'high'
}

export interface ActionProposal {
  planned: ProposedAction
  /** Price and roster changes: the server stages them for review; the card offers no Approve. */
  proposeOnly: boolean
  /** S5-2 — this card replaced one that was approved but had changed: what that card said. */
  was?: ProposedAction
}

/** The card last approved on this screen, so that an answer saying "it changed" can be set beside what was pressed. Memory of this page only. */
let pressed: ProposedAction | null = null

/** Read `result.action` from an ask response. Null unless it is a staged, not-yet-run action. */
export function proposalFrom(action: unknown): ActionProposal | null {
  if (!action || typeof action !== 'object') return null
  const a = action as { action?: unknown; planned?: unknown; propose_only?: unknown; changed?: unknown }
  if (a.action !== 'fork' && a.action !== 'preview') return null
  const p = a.planned as Partial<ProposedAction> | undefined
  if (!p || typeof p !== 'object' || typeof p.title !== 'string' || typeof p.type !== 'string') return null
  return {
    planned: {
      type: p.type,
      title: p.title,
      description: typeof p.description === 'string' ? p.description : '',
      preview: Array.isArray(p.preview) ? p.preview.filter((l): l is string => typeof l === 'string') : [],
      affected_count: Number.isFinite(Number(p.affected_count)) ? Number(p.affected_count) : 0,
      payload: p.payload && typeof p.payload === 'object' ? p.payload as Record<string, unknown> : {},
      estimated_impact: typeof p.estimated_impact === 'string' ? p.estimated_impact : undefined,
      reversible: p.reversible === true,
      risk: p.risk === 'low' || p.risk === 'medium' || p.risk === 'high' ? p.risk : undefined,
    },
    proposeOnly: a.propose_only === true,
    ...(a.changed === true && pressed ? { was: pressed } : {}),
  }
}

export type ActionDecision = 'approve' | 'reject'

export function actionDecisionRequest(decision: ActionDecision, conversationId: string, planned?: ProposedAction): {
  url: string
  body: Record<string, unknown>
} {
  if (decision === 'approve' && planned) {
    pressed = planned
    return { url: '/api/aria/ask', body: { message: confirmWith(actionPrint(planned)), conversation_id: conversationId } }
  }
  if (decision === 'approve') {
    return { url: '/api/aria/ask', body: { message: 'confirm', conversation_id: conversationId } }
  }
  return { url: '/api/aria/ask/action', body: { intent: 'cancel', conversation_id: conversationId } }
}

/** GAPS-1 (B3) — the Send tap for a drafted message. The digest ties the tap to the words on this card. */
export function sendMessageRequest(conversationId: string, planned: Pick<ProposedAction, 'payload'>): { url: string; body: Record<string, unknown> } {
  return { url: '/api/aria/ask/action', body: { intent: 'send', conversation_id: conversationId, digest: String(planned.payload?.digest ?? '') } }
}

const money = (n: number) =>
  '$' + n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

/**
 * The dollar figures THE PAYLOAD ITSELF CARRIES, labelled. Never computed from anything the payload
 * does not hold, never a $0.00 standing in for "not given" — GROUNDING-TEETH. A percentage is a
 * percentage, not a dollar figure, so it is shown as one. An invoice line with no price makes the
 * total "not known" rather than a smaller number.
 */
export function actionMoneyLines(planned: Pick<ProposedAction, 'type' | 'payload'>): Array<{ label: string; value: string }> {
  const p = planned.payload ?? {}
  const out: Array<{ label: string; value: string }> = []
  switch (planned.type) {
    case 'bulk_price_update': {
      const v = num(p.price_change_value)
      const t = String(p.price_change_type ?? '')
      if (v === null) break
      if (t === 'set') out.push({ label: 'New price, each', value: money(v) })
      else if (t === 'increase_abs') out.push({ label: 'Price rise, each', value: '+' + money(v) })
      else if (t === 'decrease_abs') out.push({ label: 'Price cut, each', value: '−' + money(v) })
      else if (t === 'increase_pct') out.push({ label: 'Price rise', value: '+' + v + '%' })
      else if (t === 'decrease_pct') out.push({ label: 'Price cut', value: '−' + v + '%' })
      break
    }
    case 'create_promotion': {
      const v = num(p.discount_amount)
      const t = String(p.promotion_type ?? '')
      if (v !== null && t === 'fixed_discount') out.push({ label: 'Discount', value: money(v) })
      else if (v !== null && t === 'percentage_discount') out.push({ label: 'Discount', value: v + '%' })
      const ms = num(p.min_spend)
      if (ms !== null) out.push({ label: 'Minimum spend', value: money(ms) })
      break
    }
    case 'update_promotion': {
      const pct = num(p.discount_percent)
      const amt = num(p.discount_amount)
      const bundle = num(p.bundle_price)
      if (pct !== null) out.push({ label: 'New discount', value: pct + '%' })
      if (amt !== null) out.push({ label: 'New discount', value: money(amt) })
      if (bundle !== null) out.push({ label: 'New bundle price', value: money(bundle) })
      break
    }
    case 'apply_category_discount': {
      const pct = num(p.discount_percent)
      if (pct !== null) out.push({ label: 'Discount', value: pct + '%' })
      break
    }
    case 'create_invoice': {
      const items = Array.isArray(p.items) ? p.items as Array<Record<string, unknown>> : []
      if (items.length === 0) break
      let total = 0
      let unknown = false
      for (const it of items) {
        const q = num(it.quantity)
        const u = num(it.unit_price)
        if (q === null || u === null) { unknown = true; continue }
        total += q * u
      }
      out.push({ label: 'Invoice total', value: unknown ? 'Not known — a line has no price' : money(total) })
      break
    }
    // PARITY-3 P1 — a docket's proposed receipt: the total PRINTED on the docket (never re-added from
    // lines that may be unreadable) and how many supplier costs it would change.
    case 'receive_delivery': {
      const t = num(p.docket_total)
      out.push({ label: 'Docket total (as printed)', value: t === null ? 'Not known — not readable on the docket' : money(t) })
      const changes = Array.isArray(p.price_changes) ? p.price_changes.length : 0
      if (changes > 0) out.push({ label: 'Supplier cost changes', value: String(changes) })
      break
    }
    default:
      break
  }
  return out
}
