/**
 * INBOX-1 — an inbound CUSTOMER message, from any channel, into the shared inbox:
 *   1 · the thread for (business, channel address) — created on first contact;
 *   2 · de-duplicated by the provider's message id (webhooks retry);
 *   3 · linked to the customer record (pos_customers, by phone / email — this business only);
 *   4 · assigned by REAL round-robin when it has no owner yet; a closed thread re-opens;
 *   5 · the open inbox is pinged (content-free);
 *   6 · automations get the event first; then the owner-enabled auto-reply may answer (P2/P4 hooks).
 */
import { randomUUID } from 'node:crypto'
import { activeStaff, appendMessages, findOrCreateThread, linkCustomer, loadSettings, patchThreadState, type ThreadRow } from './store'
import { pingInbox } from './channels'
import { nextRoundRobin, threadKey } from './pure'
import type { InboxChannel, InboxMedia, ThreadState } from './types'

export interface InboundMessage {
  businessId: string
  channel: Exclude<InboxChannel, 'web'>
  /** Phone (sms/whatsapp) or email address. */
  address: string
  name?: string | null
  text: string
  media?: InboxMedia[]
  externalId?: string | null
  subject?: string | null
  /** False when the sender could not be authenticated (e.g. email failing SPF/DKIM) — never auto-answered. */
  trusted?: boolean
  /** True for a STOP/START keyword reply — recorded, never auto-answered. */
  keyword?: boolean
}

export interface IngestResult { threadId: string; created: boolean; duplicate: boolean; state: ThreadState | null; row: ThreadRow | null }

/** The round-robin pool: the owner's chosen staff ∩ active staff, or every active staff member. */
export async function eligiblePool(businessId: string, chosen: string[]): Promise<string[]> {
  const active = new Set((await activeStaff(businessId)).map(s => s.id))
  return chosen.length ? chosen.filter(id => active.has(id)) : [...active]
}

export async function ingestInbound(m: InboundMessage, hooks: { afterIngest?: (r: IngestResult, m: InboundMessage) => Promise<void> } = {}): Promise<IngestResult> {
  const visitorId = threadKey(m.channel, m.address)
  const contact = m.channel === 'email'
    ? { name: m.name ?? null, email: m.address.toLowerCase(), phone: null }
    : { name: m.name ?? null, phone: m.address, email: null }
  const { row, created } = await findOrCreateThread(m.businessId, visitorId, contact)

  if (m.externalId && row.messages.some(x => x.external_id === m.externalId)) {
    return { threadId: row.id, created: false, duplicate: true, state: null, row }
  }

  const updated = await appendMessages(m.businessId, row.id, [{
    id: randomUUID(), role: 'user', by: 'customer', channel: m.channel, content: m.text.slice(0, 8_000),
    timestamp: new Date().toISOString(), media: m.media?.length ? m.media.slice(0, 10) : undefined,
    external_id: m.externalId ?? null, subject: m.subject ?? undefined,
  }], contact)

  const settings = await loadSettings(m.businessId)
  const customer = await linkCustomer(m.businessId, { phone: contact.phone, email: contact.email })
  // The pool is read once; the rotation step runs INSIDE the compare-and-swap, against the cursor as it
  // is at write time — two first messages landing together get consecutive staff, not the same one.
  const pool = settings.round_robin ? await eligiblePool(m.businessId, settings.assignees) : []
  const finalState = await patchThreadState(m.businessId, row.id, (s, doc) => {
    const p: Partial<ThreadState> & { rr_last?: string | null } = {}
    if (s.status === 'closed') p.status = 'open'
    if (!s.customer_id && customer) p.customer_id = customer.id
    if (!s.assignee && pool.length) {
      const next = nextRoundRobin(pool, doc.rr_last)
      if (next) { p.assignee = next; p.rr_last = next }
    }
    return p
  })

  await pingInbox(m.businessId, row.id)
  const result: IngestResult = { threadId: row.id, created, duplicate: false, state: finalState, row: updated }
  if (hooks.afterIngest) await hooks.afterIngest(result, m)
  return result
}
