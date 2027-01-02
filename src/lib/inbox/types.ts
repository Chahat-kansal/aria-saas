/**
 * INBOX-1 — the customer shared inbox. Shapes shared by the store, the channels, the copilot, the
 * pipeline, the automations and the UI.
 *
 * WHERE IT LIVES (no new schema — RULE 10a; the dedicated tables are drafted in
 * docs/aria/ddl-pack/15_inbox1.sql as the scale path):
 *   · a THREAD is a `widget_conversations` row — the website chat's own table (UNIQUE business_id +
 *     visitor_id, messages jsonb, visitor name/email/phone). Web chats keep their existing visitor id;
 *     SMS / email / WhatsApp threads use a channel-prefixed key (thread-key.ts).
 *   · thread STATE (status, assignee, tags, AI/human mode, auto-reply count, read marker) and the
 *     round-robin cursor are one `agent_settings` row, agent_type 'inbox_threads', enabled=false
 *     (the PARITY-12 owner_channels precedent — autonomy crons never treat it as an agent).
 *   · settings · knowledge base · deals · automations are sibling agent_settings rows.
 */

export const INBOX_CHANNELS = ['web', 'sms', 'email', 'whatsapp'] as const
export type InboxChannel = (typeof INBOX_CHANNELS)[number]

export type MessageRole = 'user' | 'assistant' | 'note'
/** Who wrote it. `aria` = the website chat's own AI turn; `auto` = an owner-enabled auto-reply; `flow` = an automation step. */
export type MessageAuthor = 'customer' | 'aria' | 'auto' | 'staff' | 'owner' | 'flow' | 'system'
export type MessageStatus = 'sent' | 'failed' | 'skipped' | 'proposed' | 'discarded'

export interface InboxMedia { url: string; type: string; name?: string }

/** One message inside widget_conversations.messages. `role`/`content`/`timestamp` are the widget's own keys. */
export interface InboxMessage {
  /** V8 — a booking being made by talking, as far as it has got. Present only on what Aria said about it. null = it is over. */
  booking?: import('@/lib/booking/spoken-booking').Talk | null
  id?: string
  role: MessageRole
  content: string
  timestamp: string
  channel?: InboxChannel
  by?: MessageAuthor
  staff_id?: string | null
  staff_name?: string | null
  media?: InboxMedia[]
  external_id?: string | null
  status?: MessageStatus
  error?: string | null
  /** For a proposal: what produced it (copilot draft, automation id). */
  source?: string | null
  intent?: string
  /** Email only: the subject line, so a reply threads as "Re: …". */
  subject?: string | null
  /** A proposal made by an automation to a customer who did not write first is MARKETING — sending it keeps that category (consent rail). */
  category?: 'transactional' | 'marketing'
}

export type ThreadStatus = 'open' | 'pending' | 'closed'
export type ThreadMode = 'ai' | 'human'

export interface ThreadState {
  status: ThreadStatus
  assignee: string | null
  tags: string[]
  /** 'human' = a person took over: no auto-reply, and the website chat stops answering with AI. */
  mode: ThreadMode
  /** Auto-replies sent since the customer last heard from a person (reset by a staff/owner reply). */
  auto_count: number
  handoff_note: string | null
  last_read_at: string | null
  customer_id: string | null
  updated_at: string
}

export interface ThreadStateDoc {
  v: 1
  threads: Record<string, ThreadState>
  /** staff_members.id last given a thread by round-robin. */
  rr_last: string | null
}

export interface InboxSettings {
  v: 1
  /** Owner-enabled auto-reply, PER CHANNEL. Every one is OFF until the owner turns it on. */
  auto_reply: Record<InboxChannel, boolean>
  /** Max auto-replies per conversation before it is handed to a person. */
  reply_cap: number
  /** Max auto-replies across the whole business per hour. */
  account_rate_per_hour: number
  round_robin: boolean
  /** Staff eligible for round-robin; empty = every active staff member. */
  assignees: string[]
  /** The business's dedicated ClickSend number (E.164) — how an inbound SMS finds this business. */
  sms_number: string | null
  /** The inbound address customers email (Resend inbound) — how an inbound email finds this business. */
  email_address: string | null
  /** Meta WhatsApp Cloud API phone_number_id for this business. */
  wa_phone_number_id: string | null
  updated_at: string | null
}

export const DEFAULT_SETTINGS: InboxSettings = {
  v: 1,
  auto_reply: { web: false, sms: false, email: false, whatsapp: false },
  reply_cap: 3,
  account_rate_per_hour: 30,
  round_robin: true,
  assignees: [],
  sms_number: null,
  email_address: null,
  wa_phone_number_id: null,
  updated_at: null,
}

export interface ThreadSummary {
  id: string
  channel: InboxChannel
  visitor_id: string
  name: string | null
  phone: string | null
  email: string | null
  preview: string
  last_at: string
  unread: boolean
  proposals: number
  state: ThreadState
}

export const AGENT_TYPES = {
  settings: 'inbox',
  threads: 'inbox_threads',
  kb: 'inbox_kb',
  deals: 'inbox_deals',
  flows: 'inbox_flows',
} as const
