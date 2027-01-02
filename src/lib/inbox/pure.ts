/**
 * INBOX-1 — the PURE rules of the inbox: thread keys, round-robin, the auto-reply gate, state
 * defaults. No database, no network — every rule here is unit-tested and run by the eval
 * (lib/inbox/eval-compute.ts).
 */
import { DEFAULT_SETTINGS, INBOX_CHANNELS, type InboxChannel, type InboxMessage, type InboxSettings, type ThreadState, type ThreadStateDoc } from './types'

// ── thread keys ──────────────────────────────────────────────────────────────────────────────────

const PREFIX: Record<Exclude<InboxChannel, 'web'>, string> = { sms: 'sms:', email: 'email:', whatsapp: 'wa:' }

/** The widget_conversations.visitor_id for a channel thread. Web threads keep the widget's own id. */
export function threadKey(channel: Exclude<InboxChannel, 'web'>, address: string): string {
  const a = channel === 'email' ? address.trim().toLowerCase() : address.trim()
  return PREFIX[channel] + a
}

/** Which channel a visitor_id belongs to, and the address to reply to (null for web). */
export function parseThreadKey(visitorId: string): { channel: InboxChannel; address: string | null } {
  for (const [ch, p] of Object.entries(PREFIX) as Array<[Exclude<InboxChannel, 'web'>, string]>) {
    if (visitorId.startsWith(p)) return { channel: ch, address: visitorId.slice(p.length) }
  }
  return { channel: 'web', address: null }
}

/**
 * MB13 — a visitor id that arrived from a BROWSER. Text, email, WhatsApp and phone threads are keyed by a
 * name anyone can work out from a phone number or an address, so a browser presenting one of those would be
 * handed that person's conversation (and could open a thread that replies to an address of its choosing).
 * Such an id is treated as no id at all.
 */
export function browserVisitorId(raw: unknown): string | undefined {
  const v = typeof raw === 'string' ? raw.trim().slice(0, 100) : ''
  if (!v || v.toLowerCase().startsWith('phone:') || parseThreadKey(v.toLowerCase()).channel !== 'web') return undefined
  return v
}

/** "Jess Smith <jess@x.com>" → { email, name }. */
export function parseEmailAddress(raw: string): { email: string; name: string | null } {
  const m = String(raw ?? '').match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/)
  if (m) return { email: m[2].trim().toLowerCase(), name: m[1].trim() || null }
  return { email: String(raw ?? '').trim().toLowerCase(), name: null }
}

// ── state ────────────────────────────────────────────────────────────────────────────────────────

export function newThreadState(now: Date): ThreadState {
  return { status: 'open', assignee: null, tags: [], mode: 'ai', auto_count: 0, handoff_note: null, last_read_at: null, customer_id: null, updated_at: now.toISOString() }
}

export function normaliseStateDoc(raw: unknown): ThreadStateDoc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const threads = (r.threads && typeof r.threads === 'object' ? r.threads : {}) as Record<string, ThreadState>
  return { v: 1, threads, rr_last: typeof r.rr_last === 'string' ? r.rr_last : null }
}

export function normaliseSettings(raw: unknown): InboxSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const ar = (r.auto_reply && typeof r.auto_reply === 'object' ? r.auto_reply : {}) as Record<string, unknown>
  const num = (v: unknown, d: number, lo: number, hi: number) => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d
  }
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  return {
    v: 1,
    // Every channel is OFF unless the owner explicitly set it to true.
    auto_reply: Object.fromEntries(INBOX_CHANNELS.map(c => [c, ar[c] === true])) as InboxSettings['auto_reply'],
    reply_cap: num(r.reply_cap, DEFAULT_SETTINGS.reply_cap, 1, 10),
    account_rate_per_hour: num(r.account_rate_per_hour, DEFAULT_SETTINGS.account_rate_per_hour, 1, 200),
    round_robin: r.round_robin !== false,
    assignees: Array.isArray(r.assignees) ? (r.assignees as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 50) : [],
    sms_number: str(r.sms_number),
    email_address: str(r.email_address)?.toLowerCase() ?? null,
    wa_phone_number_id: str(r.wa_phone_number_id),
    updated_at: str(r.updated_at),
  }
}

/** Closed threads untouched for 90 days leave the state doc (their messages stay on the row). */
export function pruneStateDoc(doc: ThreadStateDoc, now: Date, keep = 2_000): ThreadStateDoc {
  const cutoff = now.getTime() - 90 * 86_400_000
  let entries = Object.entries(doc.threads).filter(([, s]) => !(s.status === 'closed' && Date.parse(s.updated_at) < cutoff))
  if (entries.length > keep) entries = entries.sort((a, b) => Date.parse(b[1].updated_at) - Date.parse(a[1].updated_at)).slice(0, keep)
  return { ...doc, threads: Object.fromEntries(entries) }
}

// ── round-robin ──────────────────────────────────────────────────────────────────────────────────

/**
 * The next staff member after `last`, in a stable order (sorted ids). A real rotation: A → B → C → A,
 * never "first member every time". `last` gone from the list (left, deactivated) → the one that
 * would have followed it in sort order, so the rotation does not restart at the top.
 */
export function nextRoundRobin(eligible: string[], last: string | null): string | null {
  const ids = [...new Set(eligible)].sort()
  if (!ids.length) return null
  if (!last) return ids[0]
  const after = ids.find(id => id > last)
  return after ?? ids[0]
}

// ── the auto-reply gate ──────────────────────────────────────────────────────────────────────────

export type AutoReplyVerdict =
  | { allow: true }
  | { allow: false; reason: 'channel_off' | 'human_mode' | 'closed' | 'cap_reached' | 'account_rate' | 'flow_claimed' | 'empty' }

/**
 * May Aria answer this inbound message on its own? Every gate must pass:
 *   · the owner turned auto-reply ON for this channel (all OFF by default);
 *   · a person has not taken the thread over (human mode) and it is not closed;
 *   · an automation did not already claim the message (flows take precedence);
 *   · fewer than `reply_cap` auto-replies since a person last replied (default 3);
 *   · the business is under its hourly auto-reply rate.
 * When the cap is reached the caller hands the thread to a person (mode → human, with a note).
 */
export function autoReplyGate(args: {
  settings: InboxSettings
  channel: InboxChannel
  state: ThreadState
  flowClaimed: boolean
  accountSentLastHour: number
  text: string
}): AutoReplyVerdict {
  if (!args.text.trim()) return { allow: false, reason: 'empty' }
  if (args.settings.auto_reply[args.channel] !== true) return { allow: false, reason: 'channel_off' }
  if (args.state.status === 'closed') return { allow: false, reason: 'closed' }
  if (args.state.mode === 'human') return { allow: false, reason: 'human_mode' }
  if (args.flowClaimed) return { allow: false, reason: 'flow_claimed' }
  if (args.state.auto_count >= args.settings.reply_cap) return { allow: false, reason: 'cap_reached' }
  if (args.accountSentLastHour >= args.settings.account_rate_per_hour) return { allow: false, reason: 'account_rate' }
  return { allow: true }
}

/** Customer wording that asks for a person — handed over at once, never answered by the model. */
const HUMAN_RE = /\b(human|real person|a person|staff member|someone real|speak to (?:someone|a manager|the owner)|talk to (?:someone|a person|a human|staff|the owner|a manager)|manager|complain(?:t)?|refund)\b/i
export function wantsHuman(text: string): boolean { return HUMAN_RE.test(String(text ?? '')) }

// ── messages ─────────────────────────────────────────────────────────────────────────────────────

/** What a customer-facing surface may see: never an internal note, never an unsent proposal. */
export function customerVisible(messages: InboxMessage[]): InboxMessage[] {
  return messages.filter(m => (m.role === 'user' || m.role === 'assistant') && (m.status === undefined || m.status === 'sent'))
}

/** The model turns for a thread (user/assistant only, sent only), last `n`. */
export function modelHistory(messages: InboxMessage[], n = 10): Array<{ role: 'user' | 'assistant'; content: string }> {
  return customerVisible(messages).slice(-n).map(m => ({ role: m.role as 'user' | 'assistant', content: String(m.content ?? '') }))
}

/** True when the last message is from the customer and nobody has answered it. */
export function awaitingReply(messages: InboxMessage[]): boolean {
  const vis = customerVisible(messages)
  return vis.length > 0 && vis[vis.length - 1].role === 'user'
}

/** Meta only allows a free-form WhatsApp reply within 24h of the customer's last message. */
export function whatsappWindowOpen(messages: InboxMessage[], now: Date): boolean {
  const lastIn = [...messages].reverse().find(m => m.role === 'user')
  return !!lastIn && now.getTime() - Date.parse(lastIn.timestamp) < 24 * 3_600_000
}

export const MAX_THREAD_MESSAGES = 300
export function capMessages(messages: InboxMessage[]): InboxMessage[] {
  return messages.length > MAX_THREAD_MESSAGES ? messages.slice(-MAX_THREAD_MESSAGES) : messages
}
