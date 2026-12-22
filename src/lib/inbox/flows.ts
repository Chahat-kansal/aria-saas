/**
 * INBOX-1 P4 — AUTOMATIONS & FLOWS.
 *
 * A flow = one TRIGGER + an ordered list of STEPS (the builder draws them as a vertical chain — the
 * 375px-friendly form of a node graph). Triggers:
 *   conversation: message · keyword · new_customer (first message on a new thread) · tag (a tag added)
 *   customer events (from the POS ledger, read hourly — never in the sale path): sale · booking
 *   business events: schedule (venue clock) · low_stock
 * Steps: reply (template) · draft (Aria's grounded draft, always a proposal) · tag · assign · create_deal ·
 *        wait (minutes; resumed by the hourly proactive-tick, no new cron) · condition (continue only if) ·
 *        handoff · webhook (https, SSRF-guarded).
 *
 * THE RULES THAT DO NOT BEND
 *   · Every outbound send (reply step, webhook) is a PROPOSAL — a draft in the thread for a person to
 *     send — unless the owner switched on auto-send for THAT automation (`auto_send`, off by default).
 *   · A message to a customer that is not a reply to their own message (sale / booking triggers) is
 *     MARKETING: it goes through the consent rail (sendSMS/sendEmail/sendWhatsApp 'marketing'), and a
 *     proposal carries that category, so a person tapping Send cannot launder it into transactional.
 *   · Templates fill {name} and {business} only — never a price, stock level or allergen.
 *   · Automations run BEFORE the auto-reply; one that replies, drafts or hands over CLAIMS the message.
 */
import { randomUUID } from 'node:crypto'
import { guardUrl } from '@/lib/security/url-guard'
import { AGENT_TYPES, type InboxChannel } from './types'

export const TRIGGERS = ['message', 'keyword', 'new_customer', 'tag', 'sale', 'booking', 'schedule', 'low_stock'] as const
export type TriggerType = (typeof TRIGGERS)[number]
export const STEP_TYPES = ['reply', 'draft', 'tag', 'assign', 'create_deal', 'wait', 'condition', 'handoff', 'webhook'] as const
export type StepType = (typeof STEP_TYPES)[number]

export interface Trigger {
  type: TriggerType
  channel?: InboxChannel | 'any'
  keywords?: string[]
  tag?: string
  /** schedule: venue weekdays (0=Sun) + hour (0–23). */
  weekdays?: number[]
  hour?: number
  /** sale: only sales at or above this many dollars (owner's own threshold). */
  min_total?: number | null
}

export type Condition =
  | { field: 'text_contains'; value: string }
  | { field: 'channel'; value: InboxChannel }
  | { field: 'has_customer'; value: boolean }
  | { field: 'tag'; value: string }
  | { field: 'within_hours'; value: boolean }

export interface Step {
  id: string
  type: StepType
  text?: string
  tag?: string
  assign_to?: string | 'round_robin'
  deal_kind?: 'catering' | 'event' | 'large_order' | 'wholesale' | 'other'
  deal_title?: string
  minutes?: number
  condition?: Condition
  note?: string
  url?: string
}

export interface Flow {
  id: string
  name: string
  enabled: boolean
  /** Owner switched on sending for THIS automation. Off → every send step is a draft for a person. */
  auto_send: boolean
  trigger: Trigger
  steps: Step[]
  updated_at: string
}

export interface FlowRun { id: string; flow_id: string; thread_id: string | null; next: number; resume_at: string; ctx: FlowContext }

export interface FlowsDoc {
  v: 1
  flows: Flow[]
  runs: FlowRun[]
  /** POS-event cursors (ISO) and per-day fire keys, so an hourly tick never double-fires. */
  cursors: { sale?: string; booking?: string }
  fired: Record<string, string>
  /** Last 50 runs and what each step did — shown under Automations, so nothing happens invisibly. */
  log: FlowLogEntry[]
}

export interface FlowLogEntry { at: string; flow_id: string; flow: string; thread_id: string | null; did: string[] }

export interface FlowContext {
  threadId: string | null
  channel: InboxChannel | null
  text: string
  customerId: string | null
  name: string | null
  tags: string[]
  /** customer-event triggers: marketing; conversation triggers: transactional reply. */
  category: 'transactional' | 'marketing'
  withinHours?: boolean | null
  event?: Record<string, unknown>
}

export const MAX_FLOWS = 50
export const MAX_STEPS = 20
export const MAX_RUNS = 500

// Which steps make sense for which trigger family.
const CONVERSATION: TriggerType[] = ['message', 'keyword', 'new_customer', 'tag']
const CUSTOMER_EVENT: TriggerType[] = ['sale', 'booking']
export function allowedSteps(t: TriggerType): StepType[] {
  if (CONVERSATION.includes(t)) return [...STEP_TYPES]
  if (CUSTOMER_EVENT.includes(t)) return ['reply', 'tag', 'create_deal', 'wait', 'condition', 'webhook']
  return ['webhook', 'create_deal']
}

export function normaliseFlowsDoc(raw: unknown): FlowsDoc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<FlowsDoc>
  return {
    v: 1,
    flows: Array.isArray(r.flows) ? r.flows.filter(f => f && typeof f.id === 'string') : [],
    runs: Array.isArray(r.runs) ? r.runs : [],
    cursors: r.cursors && typeof r.cursors === 'object' ? r.cursors : {},
    fired: r.fired && typeof r.fired === 'object' ? r.fired : {},
    log: Array.isArray(r.log) ? r.log.slice(-50) : [],
  }
}

/** Validate + clean a flow the builder sent. Returns errors in the owner's words. */
export function validateFlow(input: Partial<Flow>): { flow?: Flow; errors: string[] } {
  const errors: string[] = []
  const name = String(input.name ?? '').trim().slice(0, 120)
  if (!name) errors.push('Give the automation a name.')
  const t = input.trigger
  if (!t || !(TRIGGERS as readonly string[]).includes(t.type)) { errors.push('Pick what starts it.'); return { errors } }
  const trigger: Trigger = { type: t.type, channel: t.channel ?? 'any' }
  if (t.type === 'keyword') {
    trigger.keywords = (t.keywords ?? []).map(k => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 20)
    if (!trigger.keywords.length) errors.push('Add at least one keyword.')
  }
  if (t.type === 'tag') { trigger.tag = String(t.tag ?? '').trim().toLowerCase(); if (!trigger.tag) errors.push('Say which tag starts it.') }
  if (t.type === 'schedule') {
    trigger.weekdays = (t.weekdays ?? []).map(Number).filter(d => d >= 0 && d <= 6)
    trigger.hour = Number(t.hour)
    if (!trigger.weekdays.length || !(trigger.hour >= 0 && trigger.hour <= 23)) errors.push('Pick the days and hour it runs.')
  }
  if (t.type === 'sale') trigger.min_total = t.min_total == null || t.min_total === ('' as unknown) ? null : Math.max(0, Number(t.min_total))
  const allowed = allowedSteps(trigger.type)
  const steps: Step[] = []
  for (const s of (input.steps ?? []).slice(0, MAX_STEPS)) {
    if (!(STEP_TYPES as readonly string[]).includes(s.type)) { errors.push('Unknown step.'); continue }
    if (!allowed.includes(s.type)) { errors.push(`“${s.type}” can't follow a ${trigger.type} trigger.`); continue }
    const c: Step = { id: typeof s.id === 'string' && s.id ? s.id : randomUUID(), type: s.type }
    if (s.type === 'reply') { c.text = String(s.text ?? '').trim().slice(0, 1000); if (!c.text) errors.push('A reply step needs its message.') }
    if (s.type === 'tag') { c.tag = String(s.tag ?? '').trim().toLowerCase().slice(0, 32); if (!c.tag) errors.push('A tag step needs a tag.') }
    if (s.type === 'assign') c.assign_to = s.assign_to ? String(s.assign_to) : 'round_robin'
    if (s.type === 'create_deal') { c.deal_kind = s.deal_kind ?? 'other'; c.deal_title = String(s.deal_title ?? '').trim().slice(0, 200) || 'New enquiry' }
    if (s.type === 'wait') { c.minutes = Math.min(30 * 24 * 60, Math.max(60, Math.round(Number(s.minutes) || 60))) }
    if (s.type === 'condition') { if (!s.condition) errors.push('A condition step needs its rule.'); else c.condition = s.condition }
    if (s.type === 'handoff') c.note = String(s.note ?? '').trim().slice(0, 300) || 'An automation handed this to your team.'
    if (s.type === 'webhook') {
      const g = guardUrl(String(s.url ?? ''))
      if (!g.ok || g.url?.protocol !== 'https:') errors.push('A webhook needs a public https:// address.')
      else c.url = g.url.toString()
    }
    steps.push(c)
  }
  if (!steps.length) errors.push('Add at least one step.')
  if (errors.length) return { errors }
  return {
    errors,
    flow: {
      id: typeof input.id === 'string' && input.id ? input.id : randomUUID(),
      name, enabled: input.enabled === true, auto_send: input.auto_send === true, trigger, steps, updated_at: new Date().toISOString(),
    },
  }
}

/**
 * The send category for a trigger: a conversation trigger answers the customer's own message
 * (transactional); anything else reaches a customer who did not write first (MARKETING → consent rail).
 */
export function categoryForTrigger(t: TriggerType): 'transactional' | 'marketing' {
  return CONVERSATION.includes(t) ? 'transactional' : 'marketing'
}

/** Does this enabled flow start for a conversation event? Pure. */
export function matchesConversation(flow: Flow, ev: { kind: 'message' | 'new_customer' | 'tag'; channel: InboxChannel; text: string; tag?: string }): boolean {
  if (!flow.enabled) return false
  const t = flow.trigger
  if (t.channel && t.channel !== 'any' && t.channel !== ev.channel) return false
  if (t.type === 'message') return ev.kind === 'message'
  if (t.type === 'new_customer') return ev.kind === 'new_customer'
  if (t.type === 'tag') return ev.kind === 'tag' && !!ev.tag && ev.tag === t.tag
  if (t.type === 'keyword') {
    if (ev.kind !== 'message') return false
    const text = ' ' + ev.text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ') + ' '
    return (t.keywords ?? []).some(k => text.includes(' ' + k + ' '))
  }
  return false
}

export function conditionHolds(c: Condition, ctx: FlowContext): boolean {
  switch (c.field) {
    case 'text_contains': return ctx.text.toLowerCase().includes(String(c.value).toLowerCase())
    case 'channel': return ctx.channel === c.value
    case 'has_customer': return !!ctx.customerId === c.value
    case 'tag': return ctx.tags.includes(String(c.value).toLowerCase())
    case 'within_hours': return ctx.withinHours == null ? false : ctx.withinHours === c.value
  }
}

/** {name} and {business} only. Anything else in braces is left as typed. */
export function fillTemplate(text: string, ctx: { name: string | null; business: string }): string {
  return text.replace(/\{name\}/g, (ctx.name ?? '').split(' ')[0] || 'there').replace(/\{business\}/g, ctx.business)
}

/** Should the hourly tick fire this schedule flow now? Once per venue-local date. */
export function scheduleDue(flow: Flow, clock: { date: string; weekday: number; minutes: number }, fired: Record<string, string>): boolean {
  const t = flow.trigger
  if (!flow.enabled || t.type !== 'schedule' || t.hour == null) return false
  if (!(t.weekdays ?? []).includes(clock.weekday)) return false
  if (clock.minutes < t.hour * 60) return false
  return fired['schedule:' + flow.id] !== clock.date
}

export const FLOWS_AGENT_TYPE = AGENT_TYPES.flows

/** Ready-made automations the owner can start from (all OFF, auto-send OFF). */
export const FLOW_TEMPLATES: Array<Omit<Flow, 'id' | 'updated_at'>> = [
  {
    name: 'Catering enquiry → pipeline', enabled: false, auto_send: false,
    trigger: { type: 'keyword', channel: 'any', keywords: ['catering', 'cater', 'function', 'platter', 'event', 'party'] },
    steps: [
      { id: 't1', type: 'tag', tag: 'catering' },
      { id: 't2', type: 'create_deal', deal_kind: 'catering', deal_title: 'Catering enquiry' },
      { id: 't3', type: 'assign', assign_to: 'round_robin' },
      { id: 't4', type: 'draft' },
    ],
  },
  {
    name: 'Wholesale enquiry', enabled: false, auto_send: false,
    trigger: { type: 'keyword', channel: 'any', keywords: ['wholesale', 'bulk', 'trade price', 'stockist'] },
    steps: [{ id: 'w1', type: 'tag', tag: 'wholesale' }, { id: 'w2', type: 'create_deal', deal_kind: 'wholesale', deal_title: 'Wholesale enquiry' }, { id: 'w3', type: 'handoff', note: 'Wholesale — owner to quote.' }],
  },
  {
    name: 'Thanks after a big order (marketing — consent checked)', enabled: false, auto_send: false,
    trigger: { type: 'sale', channel: 'any', min_total: 100 },
    steps: [{ id: 's1', type: 'wait', minutes: 120 }, { id: 's2', type: 'reply', text: 'Hi {name}, thanks for your order at {business} today — we hope you loved it!' }],
  },
]
