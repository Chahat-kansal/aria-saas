/**
 * INBOX-1 P2 — THE REPLY COPILOT. Aria's twist on "AI drafts a reply": the draft is anchored on the
 * business's LIVE ledger, and every figure in it is written by CODE, never by the model.
 *
 *   · prices / stock     — the structured catalogue (pos_products / recipes), rendered by
 *                          public-chat-guard's renderFacts under the model's prose; any figure the
 *                          model writes is scrubbed (guardPublicReply). Same rail as the website chat.
 *   · allergens / dietary — never reach the model at all (RULE 6 hard rule): renderDietaryAnswer.
 *   · hours              — Settings → Trading hours (loadWidgetOpeningHours), rendered by code.
 *   · bookings           — today-forward slot load from `bookings` vs the owner's max per slot,
 *                          rendered by code ("2 of 3 taken"), never a model claim of "we have space".
 *   · knowledge base     — the owner's own FAQ / policy text (P5), quoted as owner text.
 * The model (cheap tier, via the gateway → logged to aria_ai_calls) only writes the friendly sentence.
 */
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { callModel } from '@/lib/ai/gateway'
import { buildWebsiteAssistantContext } from '@/lib/aria/website-assistant-data'
import { loadWidgetOpeningHours } from '@/lib/trading-hours-widget'
import {
  type PublicCatalogueItem, type PublicChatPolicy, policyFromConfig, PUBLIC_CHAT_FIGURES_NOTE,
  isDietarySafetyQuestion, renderDietaryAnswer, guardPublicReply,
} from '@/lib/aria/public-chat-guard'
import { customerVisible } from './pure'
import type { InboxMessage } from './types'

export interface Grounding {
  businessName: string
  industry: string | null
  city: string | null
  phone: string | null
  catalogue: PublicCatalogueItem[]
  policy: PublicChatPolicy
  hours: Record<string, string>
  ownerText: string
  faqs: Array<{ q?: string; a?: string }>
  services: string | null
  bookingsEnabled: boolean
  maxPerSlot: number
}

export async function loadGrounding(businessId: string): Promise<Grounding> {
  const [{ data: cfg, error: cErr }, { data: biz, error: bErr }] = await Promise.all([
    supabaseAdmin.from('widget_configs').select('*').eq('business_id', businessId).limit(1).maybeSingle(),
    supabaseAdmin.from('businesses').select('name, industry, city, phone').eq('id', businessId).limit(1).maybeSingle(),
  ])
  if (cErr) throw new Error('widget config read failed: ' + cErr.message)
  if (bErr) throw new Error('business read failed: ' + bErr.message)
  const config = (cfg ?? {}) as Record<string, unknown>
  const hours = await loadWidgetOpeningHours(businessId, config.opening_hours)
  const ctx = await buildWebsiteAssistantContext(businessId, { ...config, opening_hours: hours })
  const catalogue: PublicCatalogueItem[] = [
    ...ctx.recipes.map((r): PublicCatalogueItem => ({ name: r.name, kind: 'menu', priceCents: r.sell_price_cents ?? null, stock: null, allergens: r.allergens ?? null })),
    ...ctx.products.map((p): PublicCatalogueItem => ({
      name: p.name, kind: 'product', priceCents: p.price_cents ?? null, stock: p.track_stock === false ? null : (p.current_stock ?? null),
      allergens: p.allergens ?? null, isGlutenFree: p.is_gluten_free ?? null, isVegan: p.is_vegan ?? null, isVegetarian: p.is_vegetarian ?? null,
    })),
  ]
  const faqs = Array.isArray(config.faqs) ? (config.faqs as Array<{ q?: string; a?: string }>) : []
  const ownerText = [config.services, config.delivery_policy, config.pickup_policy, config.returns_policy, config.custom_rules, config.escalation_message, ...faqs.map(f => (f?.q ?? '') + ' ' + (f?.a ?? ''))]
    .filter(Boolean).map(String).join('\n')
  return {
    businessName: (biz?.name as string | null) ?? 'our business', industry: (biz?.industry as string | null) ?? null, city: (biz?.city as string | null) ?? null,
    phone: (config.escalation_phone as string | null) || (biz?.phone as string | null) || null,
    catalogue, policy: policyFromConfig(config), hours, ownerText, faqs,
    services: (config.services as string | null) ?? null,
    bookingsEnabled: config.appointments_enabled === true,
    maxPerSlot: Math.max(1, Number(config.max_bookings_per_slot ?? 1) || 1),
  }
}

const BOOKING_Q = /\b(book|booking|reserv|table for|appointment|slot|availability|available (?:on|at|for)|space (?:on|for)|cater|function|event|party)\b/i
const HOURS_Q = /\b(open|close|closing|hours|trading|what time|when do you)\b/i
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** The week's hours, written by code from Settings → Trading hours. */
export function renderHours(hours: Record<string, string>): string {
  const entries = Object.entries(hours).filter(([, v]) => v)
  if (!entries.length) return ''
  return 'Our hours:\n' + DAYS.slice(1).concat('sunday').map(d => {
    const v = entries.find(([k]) => k.toLowerCase().startsWith(d.slice(0, 3)))?.[1]
    return v ? '• ' + d[0].toUpperCase() + d.slice(1) + ': ' + v : null
  }).filter(Boolean).join('\n')
}

/** Booking load for the next 7 days, from the bookings table (code-rendered). */
export async function bookingLoad(businessId: string, maxPerSlot: number, now = new Date()): Promise<string> {
  const from = now.toISOString().slice(0, 10)
  const to = new Date(now.getTime() + 7 * 86_400_000).toISOString().slice(0, 10)
  const { data, error } = await allRows(supabaseAdmin.from('bookings').select('booking_date, booking_time, status')
    .eq('business_id', businessId).gte('booking_date', from).lte('booking_date', to + 'T23:59:59Z').neq('status', 'cancelled').order('id'))
  if (error) throw new Error('bookings read failed: ' + error.message)
  const bySlot = new Map<string, number>()
  for (const b of data ?? []) {
    if (!b.booking_time) continue
    const k = String(b.booking_date).slice(0, 10) + ' ' + String(b.booking_time).slice(0, 5)
    bySlot.set(k, (bySlot.get(k) ?? 0) + 1)
  }
  const full = [...bySlot.entries()].filter(([, n]) => n >= maxPerSlot).map(([k]) => k).sort()
  return full.length
    ? 'Already fully booked in the next 7 days: ' + full.slice(0, 12).join(', ') + '. Other times are open to request — the team confirms every booking.'
    : 'No time in the next 7 days is fully booked yet — the team confirms every booking.'
}

export interface Draft { text: string; facts: string; usedModel: boolean; dietary: boolean; ok: boolean; error?: string }

/**
 * A reply to the conversation's latest customer message. `kb` is the owner's knowledge-base snippets
 * relevant to it (P5). Never throws for a model failure: ok=false and the caller hands to a person.
 */
export async function draftReply(args: { businessId: string; messages: InboxMessage[]; grounding?: Grounding; kb?: string[]; now?: Date }): Promise<Draft> {
  const g = args.grounding ?? await loadGrounding(args.businessId)
  const vis = customerVisible(args.messages)
  const last = [...vis].reverse().find(m => m.role === 'user')
  const message = String(last?.content ?? '').slice(0, 2_000)
  if (!message.trim()) return { text: '', facts: '', usedModel: false, dietary: false, ok: false, error: 'no_customer_message' }

  if (isDietarySafetyQuestion(message)) {
    const text = renderDietaryAnswer({ message, catalogue: g.catalogue, faqs: g.faqs, contactPhone: g.phone })
    return { text, facts: text, usedModel: false, dietary: true, ok: true }
  }

  const codeFacts: string[] = []
  if (HOURS_Q.test(message)) { const h = renderHours(g.hours); if (h) codeFacts.push(h) }
  if (BOOKING_Q.test(message)) codeFacts.push(await bookingLoad(args.businessId, g.maxPerSlot, args.now))

  const transcript = vis.slice(-10).map(m => (m.role === 'user' ? 'CUSTOMER: ' : 'US: ') + String(m.content).slice(0, 800)).join('\n')
  const kb = (args.kb ?? []).slice(0, 4)
  const system = `You draft a reply from ${g.businessName}${g.industry ? ', a ' + g.industry : ''}${g.city ? ' in ' + g.city + ', Australia' : ' in Australia'} to a customer message. Warm, short (1-3 sentences), Australian English, plain text, no sign-off.
${PUBLIC_CHAT_FIGURES_NOTE}
Opening hours and booking availability are also attached by the system when relevant — refer to them ("details below") rather than stating times or availability yourself.
Never promise a booking, refund, discount or anything the team has not confirmed: say the team will confirm.
${g.services ? 'WHAT WE OFFER (owner text): ' + g.services.slice(0, 600) : ''}
${kb.length ? 'OWNER KNOWLEDGE BASE (quote only what answers the question):\n' + kb.map(k => '- ' + k.slice(0, 600)).join('\n') : ''}`
  const res = await callModel({
    businessId: args.businessId, agentKey: 'inbox_copilot', role: 'chat', model: 'haiku',
    systemPrompt: system, userPrompt: 'Conversation so far:\n' + transcript + '\n\nWrite our reply to the last CUSTOMER message.',
    maxTokens: 300, requestSummary: 'inbox draft: ' + message.slice(0, 80), timeoutMs: 20_000,
  })
  if (!res.ok || !res.raw.trim()) return { text: '', facts: '', usedModel: true, dietary: false, ok: false, error: res.error_message ?? 'model_failed' }
  const ownerText = [g.ownerText, ...kb].join('\n')
  const guarded = guardPublicReply({ message, modelReply: res.raw.trim(), catalogue: g.catalogue, policy: g.policy, ownerText })
  const text = [guarded.reply, ...codeFacts].filter(Boolean).join('\n\n')
  return { text, facts: [guarded.facts, ...codeFacts].filter(Boolean).join('\n\n'), usedModel: true, dietary: false, ok: true }
}
