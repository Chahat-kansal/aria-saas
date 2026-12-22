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
  needs_stepup: boolean
  /** What a yes does, in words: only a connected-app request is carried out by Aria. */
  on_yes: string
  urgent: boolean
  created_at: string
}
export interface Approvals { items: Approval[]; total: number; older: number; amount_cents: number; without_amount: number }

/** The request one tap makes. Client-safe shape; the routes decide. */
export function approvalRequest(a: Pick<Approval, 'queue'>, id: string, businessId: string, yes: boolean, stepup?: string): { url: string; method: 'POST' | 'PATCH'; body: Record<string, unknown> } {
  return a.queue === 'decision'
    ? { url: '/api/owner/decisions', method: 'POST', body: { business_id: businessId, id, action: yes ? 'approve' : 'decline', ...(stepup ? { stepup_token: stepup } : {}) } }
    : { url: '/api/aria/actions/' + id, method: 'PATCH', body: { status: yes ? 'approved' : 'ignored' } }
}

/** What "Ask about it" asks. */
export function askAboutText(a: Pick<Approval, 'title'>): string { return 'Tell me about "' + a.title + '"' }
