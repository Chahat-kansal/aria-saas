/**
 * INBOX-1 P4 — running automations against the database: conversation triggers (from after-ingest, BEFORE
 * the auto-reply), tag triggers, and the hourly tick (waits resuming, schedules, POS events). The tick is
 * called from the existing proactive-tick cron (no new cron).
 */
import { allRows } from '@/lib/pos/read-all'
import { isStockTracked } from '@/lib/products/availability'
import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { venueClock } from '@/lib/aria/proactive/schedule'
import { normaliseCustomerPhone } from '@/lib/phone'
import { appendMessages, findOrCreateThread, getThread, loadDoc, loadSettings, mutateDoc, patchThreadState } from './store'
import { pingInbox, sendOnChannel } from './channels'
import { nextRoundRobin, threadKey } from './pure'
import { eligiblePool } from './ingest'
import { draftReply } from './copilot'
import { kbFor } from './kb-for'
import { createDeal } from './deals'
import { businessName } from './service'
import {
  FLOWS_AGENT_TYPE, MAX_RUNS, categoryForTrigger, conditionHolds, fillTemplate, matchesConversation, normaliseFlowsDoc, scheduleDue,
  type Flow, type FlowContext, type FlowRun, type FlowsDoc, type FlowLogEntry,
} from './flows'
import type { InboxChannel } from './types'

export interface StepDeps {
  now?: Date
  /** Injected in tests; defaults to a real https POST with a 5s timeout. */
  postWebhook?: (url: string, body: unknown) => Promise<boolean>
}

async function realPost(url: string, body: unknown): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'Aria-Inbox-Automation/1' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5_000), redirect: 'manual' })
    return res.ok
  } catch { return false }
}

/** Make sure a customer-event context has a thread to write to (SMS if we have a phone, else email). */
async function ensureThread(businessId: string, ctx: FlowContext): Promise<FlowContext> {
  if (ctx.threadId || !ctx.customerId) return ctx
  const { data, error } = await supabaseAdmin.from('pos_customers').select('name, phone, email').eq('id', ctx.customerId).eq('business_id', businessId).is('deleted_at', null).limit(1).maybeSingle()
  if (error) throw new Error('customer read failed: ' + error.message)
  if (!data) return ctx
  const phone = data.phone ? normaliseCustomerPhone(data.phone as string) : ''
  const channel: InboxChannel | null = phone ? 'sms' : data.email ? 'email' : null
  if (!channel) return ctx
  const key = channel === 'sms' ? threadKey('sms', phone) : threadKey('email', String(data.email))
  const { row } = await findOrCreateThread(businessId, key, { name: (data.name as string | null) ?? null, phone: phone || null, email: (data.email as string | null) ?? null })
  return { ...ctx, threadId: row.id, channel, name: ctx.name ?? (data.name as string | null) ?? null }
}

/**
 * Run a flow's steps from `from`. Returns what happened, whether the conversation was claimed, and a
 * wait to persist (the caller stores it in the same doc write).
 */
export async function executeSteps(businessId: string, flow: Flow, ctx0: FlowContext, from: number, deps: StepDeps = {}): Promise<{ did: string[]; claimed: boolean; wait: FlowRun | null }> {
  const now = deps.now ?? new Date()
  const did: string[] = []
  let claimed = false
  let ctx = ctx0
  for (let i = from; i < flow.steps.length; i++) {
    const s = flow.steps[i]
    switch (s.type) {
      case 'condition': {
        if (!s.condition || !conditionHolds(s.condition, ctx)) { did.push('stopped: condition not met'); return { did, claimed, wait: null } }
        did.push('condition met'); break
      }
      case 'wait': {
        const resume = new Date(now.getTime() + (s.minutes ?? 60) * 60_000).toISOString()
        did.push('waiting until ' + resume)
        return { did, claimed, wait: { id: randomUUID(), flow_id: flow.id, thread_id: ctx.threadId, next: i + 1, resume_at: resume, ctx } }
      }
      case 'tag': {
        if (!ctx.threadId || !s.tag) break
        const tag = s.tag
        await patchThreadState(businessId, ctx.threadId, st => ({ tags: [...new Set([...st.tags, tag])].slice(0, 12) }))
        ctx = { ...ctx, tags: [...new Set([...ctx.tags, tag])] }
        did.push('tagged #' + tag); break
      }
      case 'assign': {
        if (!ctx.threadId) break
        const settings = await loadSettings(businessId)
        const pool = s.assign_to && s.assign_to !== 'round_robin' ? [s.assign_to] : await eligiblePool(businessId, settings.assignees)
        if (!pool.length) { did.push('assign skipped: no active staff'); break }
        const st = await patchThreadState(businessId, ctx.threadId, (cur, doc) => {
          if (cur.assignee && s.assign_to === 'round_robin') return {}
          const next = s.assign_to && s.assign_to !== 'round_robin' ? s.assign_to : nextRoundRobin(pool, doc.rr_last)
          return next ? { assignee: next, ...(s.assign_to === 'round_robin' ? { rr_last: next } : {}) } : {}
        })
        did.push(st.assignee ? 'assigned' : 'assign skipped'); break
      }
      case 'create_deal': {
        const d = await createDeal(businessId, { title: (s.deal_title ?? 'New enquiry') + (ctx.name ? ' — ' + ctx.name : ''), kind: s.deal_kind ?? 'other', customer_id: ctx.customerId, thread_id: ctx.threadId, actor: 'flow' })
        did.push('deal created: ' + d.title); break
      }
      case 'handoff': {
        if (!ctx.threadId) break
        await patchThreadState(businessId, ctx.threadId, () => ({ mode: 'human', handoff_note: s.note ?? 'An automation handed this to your team.' }))
        claimed = true; did.push('handed to a person'); break
      }
      case 'draft': {
        if (!ctx.threadId) break
        const row = await getThread(businessId, ctx.threadId)
        if (!row) break
        const d = await draftReply({ businessId, messages: row.messages, kb: await kbFor(businessId, ctx.text) })
        if (!d.ok) { did.push('draft failed: ' + (d.error ?? 'unknown')); break }
        await appendMessages(businessId, ctx.threadId, [{ id: randomUUID(), role: 'assistant', by: 'flow', content: d.text, timestamp: now.toISOString(), status: 'proposed', source: 'Aria draft · ' + flow.name, category: 'transactional' }])
        claimed = true; did.push('draft waiting for approval'); break
      }
      case 'reply': {
        ctx = await ensureThread(businessId, ctx)
        if (!ctx.threadId) { did.push('reply skipped: no phone or email for this customer'); break }
        const text = fillTemplate(s.text ?? '', { name: ctx.name, business: await businessName(businessId) })
        if (!flow.auto_send) {
          await appendMessages(businessId, ctx.threadId, [{ id: randomUUID(), role: 'assistant', by: 'flow', content: text, timestamp: now.toISOString(), status: 'proposed', source: 'Automation · ' + flow.name, category: ctx.category }])
          claimed = true; did.push('reply drafted for approval'); break
        }
        const row = await getThread(businessId, ctx.threadId)
        if (!row) break
        const settings = await loadSettings(businessId)
        const out = await sendOnChannel({ businessId, businessName: await businessName(businessId), row, text, settings, category: ctx.category, customerId: ctx.customerId, now })
        await appendMessages(businessId, ctx.threadId, [{ id: randomUUID(), role: 'assistant', by: 'flow', content: text, timestamp: now.toISOString(), status: out.status, error: out.error, source: 'Automation · ' + flow.name, category: ctx.category }])
        claimed = true; did.push('reply ' + out.status + (out.error ? ' (' + out.error + ')' : '')); break
      }
      case 'webhook': {
        if (!s.url) break
        if (!flow.auto_send) { did.push('webhook NOT called — auto-send is off for this automation'); break }
        const ok = await (deps.postWebhook ?? realPost)(s.url, { event: flow.trigger.type, automation: flow.name, thread_id: ctx.threadId, channel: ctx.channel, customer_name: ctx.name, text: ctx.text.slice(0, 2_000), tags: ctx.tags, at: now.toISOString(), ...(ctx.event ? { details: ctx.event } : {}) })
        did.push('webhook ' + (ok ? 'delivered' : 'failed')); break
      }
    }
  }
  if (ctx.threadId) await pingInbox(businessId, ctx.threadId)
  return { did, claimed, wait: null }
}

function logEntry(flow: Flow, threadId: string | null, did: string[], now: Date): FlowLogEntry {
  return { at: now.toISOString(), flow_id: flow.id, flow: flow.name, thread_id: threadId, did }
}

async function record(businessId: string, entries: FlowLogEntry[], waits: FlowRun[], extra?: (doc: FlowsDoc) => FlowsDoc): Promise<void> {
  if (!entries.length && !waits.length && !extra) return
  await mutateDoc(businessId, FLOWS_AGENT_TYPE, normaliseFlowsDoc, doc => {
    const base = extra ? extra(doc) : doc
    return { doc: { ...base, log: [...base.log, ...entries].slice(-50), runs: [...base.runs, ...waits].slice(-MAX_RUNS) } }
  })
}

/** Conversation triggers for one inbound message. Runs BEFORE the auto-reply; returns whether a flow claimed it. */
export async function runConversationFlows(args: { businessId: string; threadId: string; channel: InboxChannel; text: string; created: boolean; customerId: string | null; name: string | null; tags: string[]; tag?: string }, deps: StepDeps = {}): Promise<{ claimed: boolean; ran: number }> {
  const doc = normaliseFlowsDoc((await loadDoc(args.businessId, FLOWS_AGENT_TYPE)).config)
  const kinds: Array<'message' | 'new_customer' | 'tag'> = args.tag ? ['tag'] : args.created ? ['new_customer', 'message'] : ['message']
  const now = deps.now ?? new Date()
  let claimed = false
  let ran = 0
  const entries: FlowLogEntry[] = []
  const waits: FlowRun[] = []
  for (const flow of doc.flows) {
    if (!kinds.some(kind => matchesConversation(flow, { kind, channel: args.channel, text: args.text, tag: args.tag }))) continue
    ran++
    const ctx: FlowContext = { threadId: args.threadId, channel: args.channel, text: args.text, customerId: args.customerId, name: args.name, tags: args.tags, category: categoryForTrigger(flow.trigger.type) }
    try {
      const r = await executeSteps(args.businessId, flow, ctx, 0, deps)
      claimed = claimed || r.claimed
      entries.push(logEntry(flow, args.threadId, r.did, now))
      if (r.wait) waits.push(r.wait)
    } catch (e) { entries.push(logEntry(flow, args.threadId, ['failed: ' + (e as Error).message], now)) }
  }
  await record(args.businessId, entries, waits)
  return { claimed, ran }
}

/** The hourly part (from proactive-tick): resume waits, fire schedules, react to sales / bookings / low stock. */
export async function runInboxFlowsTick(now = new Date(), deps: StepDeps = {}): Promise<{ businesses: number; steps: number; errors: string[] }> {
  const out = { businesses: 0, steps: 0, errors: [] as string[] }
  const { data, error } = await supabaseAdmin.from('agent_settings').select('business_id').eq('agent_type', FLOWS_AGENT_TYPE)
  if (error) { out.errors.push('inbox flows: ' + error.message); return out }
  for (const { business_id: bid } of (data ?? []) as Array<{ business_id: string }>) {
    try { out.steps += await tickBusiness(bid, now, deps); out.businesses++ }
    catch (e) { out.errors.push('inbox flows ' + bid + ': ' + (e as Error).message) }
  }
  return out
}

async function tickBusiness(bid: string, now: Date, deps: StepDeps): Promise<number> {
  const doc = normaliseFlowsDoc((await loadDoc(bid, FLOWS_AGENT_TYPE)).config)
  const enabled = doc.flows.filter(f => f.enabled)
  const due = doc.runs.filter(r => Date.parse(r.resume_at) <= now.getTime())
  if (!enabled.length && !due.length) return 0
  const entries: FlowLogEntry[] = []
  const waits: FlowRun[] = []
  const fired: Record<string, string> = {}
  let steps = 0
  const run = async (flow: Flow, ctx: FlowContext, from: number) => {
    try {
      const r = await executeSteps(bid, flow, ctx, from, { ...deps, now })
      steps += r.did.length
      entries.push(logEntry(flow, ctx.threadId, r.did, now))
      if (r.wait) waits.push(r.wait)
    } catch (e) { entries.push(logEntry(flow, ctx.threadId, ['failed: ' + (e as Error).message], now)) }
  }

  // 1 · waits that are due (a disabled flow's waits are dropped, never run)
  for (const w of due) {
    const flow = enabled.find(f => f.id === w.flow_id)
    if (flow) await run(flow, w.ctx, w.next)
  }

  // 2 · schedules on the venue clock
  const { data: biz, error: bErr } = await supabaseAdmin.from('businesses').select('timezone').eq('id', bid).limit(1).maybeSingle()
  if (bErr) throw new Error('business read failed: ' + bErr.message)
  const clock = venueClock((biz?.timezone as string | null) ?? null, now)
  for (const flow of enabled.filter(f => scheduleDue(f, clock, doc.fired))) {
    fired['schedule:' + flow.id] = clock.date
    await run(flow, { threadId: null, channel: null, text: '', customerId: null, name: null, tags: [], category: 'marketing', event: { schedule: clock.date } }, 0)
  }

  // 3 · POS events since the last tick (first tick only sets the cursor — nothing historical fires)
  const cursors = { ...doc.cursors }
  const saleFlows = enabled.filter(f => f.trigger.type === 'sale')
  if (saleFlows.length) {
    if (cursors.sale) {
      const { data: sales, error: sErr } = await supabaseAdmin.from('pos_sales').select('id, customer_id, total_amount, created_at')
        .eq('business_id', bid).eq('status', 'completed').not('customer_id', 'is', null).gt('created_at', cursors.sale).order('created_at').limit(200)
      if (sErr) throw new Error('sales read failed: ' + sErr.message)
      for (const sale of sales ?? []) {
        for (const flow of saleFlows) {
          if (flow.trigger.min_total != null && Number(sale.total_amount) < flow.trigger.min_total) continue
          await run(flow, { threadId: null, channel: null, text: '', customerId: sale.customer_id as string, name: null, tags: [], category: categoryForTrigger('sale'), event: { sale_id: sale.id } }, 0)
        }
      }
    }
    cursors.sale = now.toISOString()
  }
  const bookingFlows = enabled.filter(f => f.trigger.type === 'booking')
  if (bookingFlows.length) {
    if (cursors.booking) {
      const { data: books, error: kErr } = await supabaseAdmin.from('bookings').select('id, customer_id, customer_name, visitor_name, created_at')
        .eq('business_id', bid).neq('status', 'cancelled').not('customer_id', 'is', null).gt('created_at', cursors.booking).order('created_at').limit(200)
      if (kErr) throw new Error('bookings read failed: ' + kErr.message)
      for (const b of books ?? []) for (const flow of bookingFlows) {
        await run(flow, { threadId: null, channel: null, text: '', customerId: b.customer_id as string, name: (b.customer_name as string | null) ?? (b.visitor_name as string | null), tags: [], category: categoryForTrigger('booking'), event: { booking_id: b.id } }, 0)
      }
    }
    cursors.booking = now.toISOString()
  }
  const lowFlows = enabled.filter(f => f.trigger.type === 'low_stock')
  if (lowFlows.length) {
    const { data: prods, error: pErr } = await allRows(supabaseAdmin.from('pos_products').select('id, name, stock_quantity, current_stock, reorder_point, low_stock_threshold, track_stock, track_inventory')
      .eq('business_id', bid).eq('is_active', true).is('deleted_at', null).order('id'))
    if (pErr) throw new Error('products read failed: ' + pErr.message)
    const low = (prods ?? []).filter(p => {
      if (!isStockTracked(p)) return false
      const stock = p.current_stock ?? p.stock_quantity
      const par = p.reorder_point ?? p.low_stock_threshold
      return stock != null && par != null && Number(stock) <= Number(par)
    })
    for (const p of low) for (const flow of lowFlows) {
      const key = 'low:' + flow.id + ':' + p.id
      if (doc.fired[key] === clock.date) continue // once per product per venue day
      fired[key] = clock.date
      await run(flow, { threadId: null, channel: null, text: '', customerId: null, name: null, tags: [], category: 'marketing', event: { product: p.name, low_stock: true } }, 0)
    }
  }

  await record(bid, entries, waits, d => ({
    ...d,
    runs: d.runs.filter(r => !due.some(x => x.id === r.id)),
    cursors: { ...d.cursors, ...cursors },
    fired: Object.fromEntries(Object.entries({ ...d.fired, ...fired }).filter(([, v]) => v >= clock.date.slice(0, 8))),
  }))
  return steps
}
