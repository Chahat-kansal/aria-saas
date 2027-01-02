/** GAPS-1 (K11) — the shapes and the request builder the approvals screens use. No server imports. */
export interface Approval {
  key: string
  queue: 'decision' | 'idea'
  /** Newest first. The same thing raised again is one line; "Not now" answers all of them. */
  ids: string[]
  title: string
  detail: string | null
  /** The amount the row itself carries. Null is "no amount given", never $0. */
  amount_cents: number | null
  /** M54 — what kind of thing it is, in words: "Stock orders". */
  sort: string
  needs_stepup: boolean
  /** What a yes does, in words: only a connected-app request is carried out by Aria. */
  on_yes: string
  /** M89 — a yes does something at once that cannot be taken back. Said before the press. */
  cannot_undo?: boolean
  urgent: boolean
  created_at: string
  /** S5-2 — by id: a print of what this line shows. The press sends it back. */
  prints?: Record<string, string>
}
/** M54 — one kind of thing waiting. `unpriced` are the titles that give no amount: they are never counted as $0. */
export interface ApprovalGroup { sort: string; count: number; amount_cents: number; unpriced: string[] }
export interface Approvals { items: Approval[]; total: number; older: number; amount_cents: number; without_amount: number; groups: ApprovalGroup[] }

const SORTS: Array<[RegExp, string]> = [
  [/^refund_owed$/, 'Refunds to send back'], [/^card_payment_check$/, 'Card payments to check'], [/^card_fraud_warning$/, 'Card fraud warnings'], [/^card_dispute$/, 'Card payment disputes'],
  [/^(till_fraud_watch|till_weeks|cash_variance_analysis|gift_card_fraud_alert)$/, 'Till checks'], [/^hypothesis$/, 'Ideas'],
  [/purchase_order|reorder|restock|supplier_order/, 'Stock orders'], [/^supplier_payment|^supplier_bank|^supplier_invoice|^supplier_bill/, 'Supplier bills'],
]
const AREAS: Record<string, string> = { money: 'Other money', people: 'Team', growth: 'Customers and marketing', supply: 'Stock and suppliers', compliance: 'Rules and records' }
export const sortOf = (kind: unknown, domain: unknown): string => SORTS.find(([re]) => re.test(String(kind ?? '')))?.[1] ?? AREAS[String(domain ?? '')] ?? 'Other'
/** Biggest amount first, then the most waiting. The amounts add up to the total on the same screen: both come from `items`. */
export function groupApprovals(items: Approval[]): ApprovalGroup[] {
  const by = new Map<string, ApprovalGroup>()
  for (const i of items) {
    const g = by.get(i.sort) ?? { sort: i.sort, count: 0, amount_cents: 0, unpriced: [] }; by.set(i.sort, g); g.count++
    if (i.amount_cents === null) g.unpriced.push(i.title); else g.amount_cents += i.amount_cents
  }
  return [...by.values()].sort((a, b) => b.amount_cents - a.amount_cents || b.count - a.count || a.sort.localeCompare(b.sort))
}

/** The request one tap makes. Client-safe shape; the routes decide. */
export function approvalRequest(a: Pick<Approval, 'queue' | 'prints'>, id: string, businessId: string, yes: boolean, stepup?: string): { url: string; method: 'POST' | 'PATCH'; body: Record<string, unknown> } {
  return a.queue === 'decision'
    ? { url: '/api/owner/decisions', method: 'POST', body: { business_id: businessId, id, action: yes ? 'approve' : 'decline', ...(stepup ? { stepup_token: stepup } : {}), ...(yes && a.prints?.[id] ? { shown: a.prints[id] } : {}) } }
    : { url: '/api/aria/actions/' + id, method: 'PATCH', body: { status: yes ? 'approved' : 'ignored' } }
}

/** What "Ask about it" asks. */
export function askAboutText(a: Pick<Approval, 'title'>): string { return 'Tell me about "' + a.title + '"' }
