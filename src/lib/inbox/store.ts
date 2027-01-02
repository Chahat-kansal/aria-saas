/**
 * INBOX-1 — persistence over EXISTING tables (no new schema; see types.ts for where each thing lives).
 * Every Supabase call checks its error (RULE 7). Every read is scoped by business_id.
 * Writes to a thread or a doc are compare-and-swap on updated_at, so two webhooks landing at once
 * (or a webhook and a staff reply) cannot overwrite each other's message.
 */
import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { normaliseCustomerPhone } from '@/lib/phone'
import { AGENT_TYPES, type InboxMessage, type InboxSettings, type ThreadState, type ThreadStateDoc } from './types'
import { capMessages, newThreadState, normaliseSettings, normaliseStateDoc, pruneStateDoc } from './pure'

// STEAL-1 — 'loyalty_extras' (lib/loyalty/extras-settings.ts) shares this CAS writer rather than copying it.
// TEAM-3 — 'team_rules' (lib/staff/team-rules.ts) shares it too.
type AgentType = (typeof AGENT_TYPES)[keyof typeof AGENT_TYPES] | 'loyalty_extras' | 'brand_mark' | 'team_rules' | 'early_pay' | 'team_onboarding' | 'team_hiring' | 'team_people' | 'team_reports' | 'team_papers' | 'team_handbook' | 'staff_questions' | 'report_sends' | 'report_channels' | 'roster_pending' | 'auto_roster' | 'roster_patterns'
  // FEAT-186 — the owner's settings per tool, marks on chats, and the last bank details seen on each supplier's bills.
  | 'aria_tool_permissions' | 'chat_marks' | 'supplier_bank_seen'
  // CX-APP-2 — the customer app: home slides, ingredient notes, what has run out today, the visit card, gift cards.
  | 'cx_app'
  // TRY-OUT — the items being tried with a new name and price, and how each one went.
  | 'try_outs'
  // MS-GROW — sales records the owner has shared with a landlord, supplier or buyer.
  | 'trading_records'
  // MS-MONEY — what the owner typed for the Made today card: cash in the bank, and what their card machine charges.
  | 'money_today'
  // MS-MONEY — supplier bills that came by email; the invoice chase; payment links.
  | 'email_bills' | 'invoice_chase' | 'payment_links'
  // MS-MONEY (M93d) — the shop's own Stripe account: how far its set-up is, and refunds sent back to cards.
  | 'shop_stripe'
  // MS-BOOK — who may buy on account and up to how much; booking deposits; the waitlist.
  | 'house_accounts' | 'booking_deposits' | 'booking_waitlist'
  // M33 — what the shop checks for food safety, as dated lists (lib/food/record-server.ts).
  | 'food_safety'
  // MS-WATCH — the live sales push: on or off, from how many dollars, the quiet hours, and how far it has told.
  | 'live_sales'
  // ARIA-PHONE-7 — Clock off: whether the owner is off, until when, what may wake them, and what has.
  | 'owner_rest'
  // M56 — the numbers pinned to Home, and the offers somebody said no to.
  | 'home_tiles'
  // M146 — last night's checks of the shop's own records (lib/ops/invariants.ts).
  | 'data_checks'
  // M11P3 — the owner has stopped everything Aria does by herself (lib/aria/stop-all.ts).
  | 'aria_stop'
  // S8c — where two parts of Aria disagreed, and which one the owner went with (lib/aria/disagree.ts).
  | 'disagreements'
  // MB12 — casual staff with regular weeks the owner has already looked at (lib/staff/casual-pattern.ts).
  | 'casual_checked'
  // BEAT-THEM-1 — which bookings Aria seated herself and the table moves staff approved (lib/bookings/make-room.ts).
  | 'table_moves'
  // BEAT-THEM-1 — the lowest margin a near-expiry markdown may leave (lib/inventory/markdown-learning.ts).
  | 'markdown_learning'
  // BEAT-THEM-1 — this shop's yes to being compared with shops like it, and the few shares it gives (lib/aria/similar/peers.ts).
  | 'peer_sharing'
  // M11P2 — which price, order line or roster week an approved card has changed (lib/decisions/write-claims.ts).
  | 'write_claims'
  // V14 — each goal's weekly checks, and which goal is a food-cost goal (lib/aria/goals/weekly-run.ts).
  | 'goal_checks'
  // MB4 + G5 — the standing checks somebody has been offered, and their answer (lib/aria/proactive/standing-offer-load.ts).
  | 'standing_offers'
  // S3-2 — the house rules drafted from the till that the owner has answered (lib/aria/rule-drafts-load.ts).
  | 'rule_drafts'

// ── agent_settings documents (CAS) ──────────────────────────────────────────────────────────────

export async function loadDoc(businessId: string, agentType: AgentType): Promise<{ config: unknown; updatedAt: string | null }> {
  const { data, error } = await supabaseAdmin.from('agent_settings').select('config, updated_at')
    .eq('business_id', businessId).eq('agent_type', agentType).limit(1).maybeSingle()
  if (error) throw new Error(`inbox ${agentType} read failed: ${error.message}`)
  return { config: data?.config ?? null, updatedAt: (data?.updated_at as string | null) ?? null }
}

/**
 * Read → mutate → write, retried when someone else wrote in between. `mutate` returns the new
 * config (and may return a value for the caller). enabled=false: these rows are data, not agents.
 */
export async function mutateDoc<C, R = void>(
  businessId: string,
  agentType: AgentType,
  normalise: (raw: unknown) => C,
  mutate: (doc: C) => { doc: C; result?: R },
  attempts = 5,
): Promise<{ doc: C; result: R | undefined }> {
  for (let i = 0; i < attempts; i++) {
    const cur = await loadDoc(businessId, agentType)
    const { doc, result } = mutate(normalise(cur.config))
    // Nothing to change (a refusal, a claim somebody else has): nothing is written.
    if (cur.config !== null && JSON.stringify(doc) === JSON.stringify(cur.config)) return { doc, result }
    // Always later than what was read: two writes in one millisecond would carry the same stamp, and the check below would let both through.
    const now = new Date(Math.max(Date.now(), (Date.parse(cur.updatedAt ?? '') || 0) + 1)).toISOString()
    if (cur.updatedAt === null && cur.config === null) {
      const { error } = await supabaseAdmin.from('agent_settings').insert({ business_id: businessId, agent_type: agentType, enabled: false, config: doc, updated_at: now })
      if (!error) return { doc, result }
      if (error.code !== '23505') throw new Error(`inbox ${agentType} create failed: ${error.message}`)
      continue // someone created it first — re-read and apply on top
    }
    let q = supabaseAdmin.from('agent_settings').update({ config: doc, updated_at: now }).eq('business_id', businessId).eq('agent_type', agentType)
    q = cur.updatedAt ? q.eq('updated_at', cur.updatedAt) : q.is('updated_at', null)
    const { data, error } = await q.select('business_id')
    if (error) throw new Error(`inbox ${agentType} write failed: ${error.message}`)
    if ((data ?? []).length === 1) return { doc, result }
  }
  throw new Error(`inbox ${agentType} write conflicted ${attempts} times — try again`)
}

export async function loadSettings(businessId: string): Promise<InboxSettings> {
  return normaliseSettings((await loadDoc(businessId, AGENT_TYPES.settings)).config)
}

export async function saveSettings(businessId: string, next: Partial<InboxSettings>): Promise<InboxSettings> {
  // A field the caller did not send keeps its value: `undefined` never overwrites (it would reset to default).
  const given = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as Partial<InboxSettings>
  const { doc } = await mutateDoc(businessId, AGENT_TYPES.settings, normaliseSettings, cur => ({
    doc: normaliseSettings({ ...cur, ...given, auto_reply: { ...cur.auto_reply, ...(given.auto_reply ?? {}) }, updated_at: new Date().toISOString() }),
  }))
  return doc
}

export async function loadStateDoc(businessId: string): Promise<ThreadStateDoc> {
  return normaliseStateDoc((await loadDoc(businessId, AGENT_TYPES.threads)).config)
}

/** Patch one thread's state (creating it if new). Returns the new state. */
export async function patchThreadState(
  businessId: string,
  threadId: string,
  patch: (s: ThreadState, doc: ThreadStateDoc) => Partial<ThreadState> & { rr_last?: string | null },
): Promise<ThreadState> {
  const now = new Date()
  const { result } = await mutateDoc<ThreadStateDoc, ThreadState>(businessId, AGENT_TYPES.threads, normaliseStateDoc, doc => {
    const cur = doc.threads[threadId] ?? newThreadState(now)
    const { rr_last, ...p } = patch(cur, doc)
    const next: ThreadState = { ...cur, ...p, updated_at: now.toISOString() }
    const out = pruneStateDoc({ ...doc, threads: { ...doc.threads, [threadId]: next }, rr_last: rr_last === undefined ? doc.rr_last : rr_last }, now)
    return { doc: out, result: next }
  })
  return result as ThreadState
}

// ── threads (widget_conversations) ──────────────────────────────────────────────────────────────

export interface ThreadRow {
  id: string
  business_id: string
  visitor_id: string
  visitor_name: string | null
  visitor_email: string | null
  visitor_phone: string | null
  booking_id: string | null
  messages: InboxMessage[]
  created_at: string | null
  updated_at: string | null
}

const THREAD_COLS = 'id, business_id, visitor_id, visitor_name, visitor_email, visitor_phone, booking_id, messages, created_at, updated_at'

function asRow(r: Record<string, unknown>): ThreadRow {
  return { ...(r as unknown as ThreadRow), messages: Array.isArray(r.messages) ? (r.messages as InboxMessage[]) : [] }
}

export async function listThreads(businessId: string, limit = 80): Promise<ThreadRow[]> {
  const { data, error } = await supabaseAdmin.from('widget_conversations').select(THREAD_COLS)
    .eq('business_id', businessId).order('updated_at', { ascending: false, nullsFirst: false }).limit(limit)
  if (error) throw new Error('inbox threads read failed: ' + error.message)
  return ((data ?? []) as Array<Record<string, unknown>>).map(asRow)
}

export async function getThread(businessId: string, threadId: string): Promise<ThreadRow | null> {
  const { data, error } = await supabaseAdmin.from('widget_conversations').select(THREAD_COLS)
    .eq('id', threadId).eq('business_id', businessId).limit(1).maybeSingle()
  if (error) throw new Error('inbox thread read failed: ' + error.message)
  return data ? asRow(data as Record<string, unknown>) : null
}

/** The thread for (business, visitor key), created if this is the first message. */
export async function findOrCreateThread(
  businessId: string,
  visitorId: string,
  contact: { name?: string | null; email?: string | null; phone?: string | null },
): Promise<{ row: ThreadRow; created: boolean }> {
  const { data, error } = await supabaseAdmin.from('widget_conversations').select(THREAD_COLS)
    .eq('business_id', businessId).eq('visitor_id', visitorId).limit(1).maybeSingle()
  if (error) throw new Error('inbox thread lookup failed: ' + error.message)
  if (data) return { row: asRow(data as Record<string, unknown>), created: false }
  const now = new Date().toISOString()
  const { data: ins, error: insErr } = await supabaseAdmin.from('widget_conversations').insert({
    business_id: businessId, visitor_id: visitorId, messages: [], updated_at: now,
    visitor_name: contact.name ?? null, visitor_email: contact.email ?? null, visitor_phone: contact.phone ?? null,
  }).select(THREAD_COLS).single()
  if (insErr) {
    if (insErr.code === '23505') return findOrCreateThread(businessId, visitorId, contact) // raced: another webhook created it
    throw new Error('inbox thread create failed: ' + insErr.message)
  }
  return { row: asRow(ins as Record<string, unknown>), created: true }
}

/** Append messages (and fill contact fields that are still empty). CAS on updated_at. */
export async function appendMessages(
  businessId: string,
  threadId: string,
  add: InboxMessage[] | ((cur: InboxMessage[]) => InboxMessage[]),
  contact: { name?: string | null; email?: string | null; phone?: string | null } = {},
  attempts = 5,
): Promise<ThreadRow> {
  for (let i = 0; i < attempts; i++) {
    const row = await getThread(businessId, threadId)
    if (!row) throw new Error('thread not found')
    const nextMsgs = typeof add === 'function' ? add(row.messages) : [...row.messages, ...add.map(m => ({ id: m.id ?? randomUUID(), ...m }))]
    const now = new Date().toISOString()
    const patch: Record<string, unknown> = { messages: capMessages(nextMsgs), updated_at: now }
    if (contact.name && !row.visitor_name) patch.visitor_name = contact.name
    if (contact.email && !row.visitor_email) patch.visitor_email = contact.email
    if (contact.phone && !row.visitor_phone) patch.visitor_phone = contact.phone
    let q = supabaseAdmin.from('widget_conversations').update(patch).eq('id', threadId).eq('business_id', businessId)
    q = row.updated_at ? q.eq('updated_at', row.updated_at) : q.is('updated_at', null)
    const { data, error } = await q.select(THREAD_COLS)
    if (error) throw new Error('inbox thread write failed: ' + error.message)
    if ((data ?? []).length === 1) return asRow((data as Array<Record<string, unknown>>)[0])
  }
  throw new Error('inbox thread write conflicted — try again')
}

/** Replace one message in place (e.g. a proposal → sent / discarded). */
export async function updateMessage(businessId: string, threadId: string, messageId: string, patch: Partial<InboxMessage>): Promise<ThreadRow> {
  return appendMessages(businessId, threadId, cur => cur.map(m => (m.id === messageId ? { ...m, ...patch } : m)))
}

// ── people ──────────────────────────────────────────────────────────────────────────────────────

export interface StaffOption { id: string; name: string }

/** Active staff members of THIS business (the round-robin pool, and the assign picker). */
export async function activeStaff(businessId: string): Promise<StaffOption[]> {
  const { data, error } = await supabaseAdmin.from('staff_members').select('id, first_name, last_name, preferred_name, status')
    .eq('business_id', businessId).eq('status', 'active').limit(200)
  if (error) throw new Error('staff read failed: ' + error.message)
  return ((data ?? []) as Array<Record<string, string | null>>).map(s => ({
    id: String(s.id),
    name: (s.preferred_name || [s.first_name, s.last_name].filter(Boolean).join(' ') || 'Staff member').trim(),
  }))
}

export interface CustomerLink { id: string; name: string | null; phone: string | null; email: string | null; visit_count: number | null; sms_consent: boolean | null; email_consent: boolean | null; whatsapp_consent: boolean | null }

/** The pos_customers record a thread belongs to, by phone (E.164) or email. Never another business's. */
export async function linkCustomer(businessId: string, contact: { phone?: string | null; email?: string | null }): Promise<CustomerLink | null> {
  const cols = 'id, name, phone, email, visit_count, sms_consent, email_consent, whatsapp_consent'
  const tries: Array<['phone' | 'email', string]> = []
  if (contact.phone) tries.push(['phone', normaliseCustomerPhone(contact.phone)])
  if (contact.email) tries.push(['email', contact.email.trim().toLowerCase()])
  for (const [col, val] of tries) {
    if (!val) continue
    let q = supabaseAdmin.from('pos_customers').select(cols).eq('business_id', businessId).is('deleted_at', null)
    // ilike for case, with LIKE wildcards escaped: "jo_smith@x.com" must not match "joXsmith@x.com".
    q = col === 'email' ? q.ilike('email', val.replace(/[\\%_]/g, ch => '\\' + ch)) : q.eq('phone', val)
    const { data, error } = await q.limit(1).maybeSingle()
    if (error) throw new Error('customer link failed: ' + error.message)
    if (data) return data as unknown as CustomerLink
  }
  return null
}
