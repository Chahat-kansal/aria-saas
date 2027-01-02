/**
 * INBOX-1 — what happens right after a customer message lands (every channel, one place), in order:
 *   1 · the customer asked for a person ("can I talk to someone", "refund", "manager") → handed to a
 *       human at once, with a note. Aria does not answer it.
 *   2 · AUTOMATIONS (P4) see the message first; one that replies or hands over CLAIMS it.
 *   3 · the owner-enabled AUTO-REPLY (P2) — OFF on every channel by default; per-conversation cap
 *       (default 3) + per-business hourly rate; at the cap the thread is handed to a person with a note.
 * A message from an unauthenticated sender, or a STOP/START keyword, is recorded and never auto-answered.
 */
import { randomUUID } from 'node:crypto'
import { rateLimit } from '@/lib/security/rate-limit'
import { appendMessages, getThread, loadSettings, patchThreadState } from './store'
import { pingInbox, sendOnChannel } from './channels'
import { autoReplyGate, wantsHuman } from './pure'
import { ariaStopped } from '@/lib/aria/stop-all'
import { draftReply } from './copilot'
import { businessName, threadStateOf } from './service'
import { runConversationFlows } from './flow-runner'
import { kbFor } from './kb-for'
import type { IngestResult, InboundMessage } from './ingest'
import type { InboxSettings, ThreadState } from './types'

export { kbFor } from './kb-for'

export type AutoOutcome = { sent: boolean; reason: string }

/** One owner-enabled auto-reply attempt. Exported for the eval/tests (deps injectable). */
export async function maybeAutoReply(
  r: IngestResult, m: InboundMessage, settings: InboxSettings, flowClaimed: boolean,
  deps: { hourlyAllowed?: () => Promise<boolean> } = {},
): Promise<AutoOutcome> {
  const state = r.state as ThreadState
  // The hourly rate counter only moves when every other gate passes (rateLimit counts on check).
  const pre = autoReplyGate({ settings, channel: m.channel, state, flowClaimed, accountSentLastHour: 0, text: m.text })
  if (!pre.allow) {
    if (pre.reason === 'cap_reached' && state.mode !== 'human') {
      await patchThreadState(m.businessId, r.threadId, () => ({ mode: 'human', handoff_note: `Aria auto-replied ${settings.reply_cap} times — over to your team.` }))
    }
    return { sent: false, reason: pre.reason }
  }
  if (await ariaStopped(m.businessId)) return { sent: false, reason: 'stopped' } // M11P3
  const allowed = deps.hourlyAllowed ? await deps.hourlyAllowed() : (await rateLimit('inbox:auto:' + m.businessId, settings.account_rate_per_hour, 3600, { failClosed: true })).allowed
  if (!allowed) {
    await patchThreadState(m.businessId, r.threadId, () => ({ mode: 'human', handoff_note: 'Auto-reply hourly limit reached — over to your team.' }))
    return { sent: false, reason: 'account_rate' }
  }
  const row = await getThread(m.businessId, r.threadId)
  if (!row) return { sent: false, reason: 'missing' }
  const draft = await draftReply({ businessId: m.businessId, messages: row.messages, kb: await kbFor(m.businessId, m.text) })
  if (!draft.ok || !draft.text.trim()) {
    await patchThreadState(m.businessId, r.threadId, () => ({ mode: 'human', handoff_note: 'Aria could not draft a reply — over to your team.' }))
    return { sent: false, reason: draft.error ?? 'no_draft' }
  }
  const outcome = await sendOnChannel({ businessId: m.businessId, businessName: await businessName(m.businessId), row, text: draft.text, settings, category: 'transactional', customerId: state.customer_id })
  await appendMessages(m.businessId, r.threadId, [{ id: randomUUID(), role: 'assistant', by: 'auto', channel: m.channel, content: draft.text, timestamp: new Date().toISOString(), status: outcome.status, error: outcome.error, source: draft.dietary ? 'allergen answer (structured fields only)' : 'auto-reply' }])
  if (outcome.status === 'sent') await patchThreadState(m.businessId, r.threadId, s => ({ auto_count: s.auto_count + 1 }))
  await pingInbox(m.businessId, r.threadId)
  return { sent: outcome.status === 'sent', reason: outcome.status === 'sent' ? 'sent' : outcome.error ?? outcome.status }
}

export async function afterCustomerMessage(r: IngestResult, m: InboundMessage): Promise<void> {
  if (r.duplicate || !r.state) return
  if (m.keyword) return
  if (wantsHuman(m.text) && r.state.mode !== 'human') {
    r.state = await patchThreadState(m.businessId, r.threadId, () => ({ mode: 'human', handoff_note: 'The customer asked for a person.' }))
    return
  }
  let claimed = false
  try {
    const row = r.row
    const res = await runConversationFlows({
      businessId: m.businessId, threadId: r.threadId, channel: m.channel, text: m.text, created: r.created,
      customerId: r.state.customer_id, name: row?.visitor_name ?? m.name ?? null, tags: r.state.tags,
    })
    claimed = res.claimed
  } catch (e) { console.error('[inbox] automations failed:', (e as Error).message) }
  if (m.trusted === false) return
  const settings = await loadSettings(m.businessId)
  r.state = await threadStateOf(m.businessId, r.threadId)
  await maybeAutoReply(r, m, settings, claimed)
}
