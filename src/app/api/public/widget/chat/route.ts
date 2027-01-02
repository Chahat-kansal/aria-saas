export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 45

import { allRows } from '@/lib/pos/read-all'
import { isSoldOut, isStockTracked } from '@/lib/products/availability'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { takesTalk, talkTurn } from '@/lib/booking/talk'
import { clientIp } from '@/lib/security/rate-limit'
import { tellOwnerOfBooking } from '@/lib/widget/booking-alert'
import { phoneCall } from '@/lib/widget/phone-call'
import { gateFor, widgetPreflight } from '@/lib/widget/origin'
import { appointmentProblem } from '@/lib/widget/appointment'
import type { HoursRow } from '@/lib/trading-hours'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadWidgetOpeningHours } from '@/lib/trading-hours-widget'
import Anthropic from '@anthropic-ai/sdk'
import { limit } from '@/lib/rate-limit'
import {
  type PublicCatalogueItem, policyFromConfig, PUBLIC_CHAT_FIGURES_NOTE,
  isDietarySafetyQuestion, renderDietaryAnswer, guardPublicReply,
} from '@/lib/aria/public-chat-guard'
import { proveStock } from '@/lib/public/answers-store'
import { storedThread, ownConversation, saveWidgetTurn, widgetMode, storedModelHistory, HUMAN_HOLDING_REPLY } from '@/lib/inbox/widget-bridge'

import { browserVisitorId } from '@/lib/inbox/pure'
import { isOwnPhoneLine } from '@/lib/voice/telephony/own-line'

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

interface Message { role: 'user' | 'assistant'; content: string }

// ── Parse appointment details from AI response ─────────────────────────────
function parseAppointmentJSON(text: string): Record<string, string> | null {
  const match = text.match(/```json\s*([\s\S]*?)```/) || text.match(/\{[\s\S]*"booking_confirmed"[\s\S]*\}/)
  if (!match) return null
  try { return JSON.parse(match[1] ?? match[0]) } catch { return null }
}

const METHODS = 'POST, OPTIONS'
const PreflightQuery = z.object({ w: z.string().optional() }).passthrough()

export async function OPTIONS(req: Request) {
  const q = validateQuery(req, PreflightQuery)
  return 'error' in q ? q.error : widgetPreflight(q.params.get('w'), req.headers.get('origin'), METHODS)
}

// EXTERNAL-1 — this route is called from the business's own website and never said that was allowed, so on
// every site but ours the browser threw the answer away ("Connection error"). Every answer now carries the
// permission for exactly the site that asked, and only when the widget belongs there (lib/widget/origin.ts).
export async function POST(req: Request) {
  const cors: Record<string, string> = { Vary: 'Origin' }
  const res = await handle(req, cors)
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v)
  return res
}

async function handle(req: Request, cors: Record<string, string>): Promise<NextResponse> {
  try {
    // ── Validate chat_token (replaces api_key — which is burned) ──────────
    const { chat_token, message, conversation_id, visitor_id: sentVisitorId, messages: history = [] } = await req.json() as {
      chat_token: string
      message: string
      conversation_id?: string
      visitor_id?: string
      messages?: Message[]
    }

    // MB13 — a browser may not name itself as a phone caller or a text thread; only our own phone line may.
    const visitor_id = isOwnPhoneLine(req) ? sentVisitorId : browserVisitorId(sentVisitorId)

    if (!chat_token || !message) {
      return NextResponse.json({ error: 'chat_token and message required' }, { status: 400 })
    }

    // ── Load widget config by chat_token ──────────────────────────────────
    const { data: config, error: cfgErr } = await supabaseAdmin
      .from('widget_configs')
      .select('*')
      .eq('chat_token', chat_token)
      .eq('enabled', true)
      .maybeSingle()

    if (cfgErr || !config) {
      return NextResponse.json({ error: 'Invalid or disabled widget' }, { status: 403 })
    }

    // ── Origin check: exact site or its sub-sites, per widget ─────────────
    const gate = await gateFor(config as { business_id: string; allowed_domain: string | null }, req.headers.get('origin'), METHODS)
    Object.assign(cors, gate.cors)
    if (!gate.ok) return NextResponse.json({ error: 'Origin not allowed' }, { status: 403 })

    const businessId = config.business_id as string

    // ── Per-session + per-business-day rate limits (Upstash, fail-closed in prod) ─
    const sessionKey = (visitor_id ?? 'anon') + ':' + businessId
    const [sessionRl, bizRl] = await Promise.all([
      limit('widget:session:' + sessionKey, { requests: 10, window: '1 m', whenDown: 'refuse' }),
      limit('widget:business:' + businessId, { requests: 100, window: '1 d', whenDown: 'refuse' }),
    ])
    if (!sessionRl.ok) {
      return NextResponse.json({
        reply: "You've sent a lot of messages! Please wait a moment before sending more.",
        conversation_id: conversation_id ?? null,
        booking_created: false,
        booking_id: null,
      })
    }
    if (!bizRl.ok) {
      return NextResponse.json({
        reply: 'Our chat assistant is resting for today. Please visit us in-store or give us a call directly.',
        conversation_id: conversation_id ?? null,
        booking_created: false,
        booking_id: null,
      })
    }

    // ── INBOX-1 P1 — the conversation id must be THIS business's thread (else a new one starts), and a
    // conversation a person has taken over is answered by that person, not the AI. ───────────────────
    const ownConvId = await ownConversation(businessId, conversation_id)
    if (ownConvId && (await widgetMode(businessId, ownConvId)) === 'human') {
      await saveWidgetTurn({ businessId, conversationId: ownConvId, visitorId: visitor_id, turn: [{ role: 'user', content: String(message).slice(0, 4_000) }] })
      return NextResponse.json({ reply: HUMAN_HOLDING_REPLY, conversation_id: ownConvId, booking_created: false, booking_id: null, human: true })
    }

    // ── Load business details ─────────────────────────────────────────────
    const { data: biz } = await supabaseAdmin
      .from('businesses')
      .select('name, industry, city, phone, email, google_average_rating, google_total_reviews, timezone, slug, booking_link_slug, bookings_enabled')
      .eq('id', businessId)
      .maybeSingle()

    // ── Load products (structured fields) ─────────────────────────────────
    // FIX-SAFETY-1 — prices, stock and allergen fields are read here but NO LONGER go into the
    // model's prompt. They reach the visitor only through public-chat-guard.ts, rendered by code
    // (RULE 6 hard rule). The model sees names and descriptions so it can still talk about them.
    let productContext = ''
    const { data: products, error: productsErr } = await supabaseAdmin
      .from('pos_products')
      .select('id, name, price, stock_quantity, track_stock, track_inventory, status, is_active, description, allergens, is_gluten_free, is_vegan, is_vegetarian')
      .eq('business_id', businessId)
      .eq('is_active', true)
      .is('deleted_at', null)
      .order('name')
      .limit(40)
    if (productsErr) console.error('[public/widget/chat] product read failed — facts will say "ask staff":', productsErr.message)
    type ProductRow = {
      id: string; name: string; price: number | null; stock_quantity: number | null; track_stock: boolean | null; track_inventory?: boolean | null; status?: string | null
      description?: string | null; allergens: string[] | null
      is_gluten_free: boolean | null; is_vegan: boolean | null; is_vegetarian: boolean | null
    }
    const catalogue: PublicCatalogueItem[] = ((products ?? []) as ProductRow[]).map(p => ({
      id: p.id,
      name: p.name,
      kind: 'product',
      // pos_products.price is DOLLARS (RULE 6); the guard works in cents.
      priceCents: p.price === null || p.price === undefined ? null : Math.round(Number(p.price) * 100),
      soldOut: isSoldOut(p),
      stock: !isStockTracked(p) || p.stock_quantity === null || p.stock_quantity === undefined ? null : Number(p.stock_quantity),
      allergens: p.allergens,
      isGlutenFree: p.is_gluten_free,
      isVegan: p.is_vegan,
      isVegetarian: p.is_vegetarian,
    }))
    const policy = policyFromConfig(config)
    if (products?.length) {
      // A sold-out item stays in the facts below ("sold out") but is not one the model should suggest.
      productContext = (products as ProductRow[]).filter(p => !isSoldOut(p)).map(p => {
        const descBit = p.description ? ' — ' + String(p.description).slice(0, 80) : ''
        return p.name + descBit
      }).join('\n')
    }

    // ── Top 3 best-sellers (last 30 days) ────────────────────────────────
    let topSellersContext = ''
    try {
      const since = new Date(Date.now() - 30 * 86400_000).toISOString()
      const { data: items } = await allRows(supabaseAdmin.from('pos_sale_items')
        .select('product_name, quantity, pos_sales!inner(business_id, created_at, status)')
        .eq('pos_sales.business_id', businessId)
        .eq('pos_sales.status', 'completed')
        .gte('pos_sales.created_at', since).order('id'))
      const counts: Record<string, number> = {}
      for (const r of (items ?? []) as Array<{ product_name: string | null; quantity: number | null }>) {
        if (!r.product_name) continue
        counts[r.product_name] = (counts[r.product_name] ?? 0) + Number(r.quantity ?? 0)
      }
      const top3 = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n]) => n)
      if (top3.length > 0) topSellersContext = 'Top sellers: ' + top3.join(', ')
    } catch (e) { console.error('[non-fatal]', e) }

    // ── Membership mention — no identity lookup (WIDGET-PII-LEAK-FIX / AG-W0) ─────
    // This used to query pos_customers directly by whatever email/phone the visitor typed and
    // hand the result (name, points, tier) back in the chat context — a fully public, unverified
    // caller could enumerate any customer of this business with no ownership proof at all. A public
    // widget has no session concept to check ownership against, so the lookup is removed entirely
    // rather than gated — the model is told to defer to the verified loyalty flow instead.
    let memberContext = ''
    if (config.recognise_members !== false) {
      const emailMatch = message.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)
      const phoneMatch = message.match(/(?:\+?61|0)\d{8,9}|\d{10}/)
      if (emailMatch || phoneMatch) {
        memberContext = 'The visitor shared a contact detail asking about loyalty membership. You cannot look up or share any points, tier, balance, or "member found" status in this chat — invite them to check their balance by signing in to their loyalty account, or ask a staff member if they are in-store. Never guess or invent a membership status.'
      }
    }

    // ── Build system prompt ───────────────────────────────────────────────
    const now = new Date().toLocaleString('en-AU', { timeZone: (biz?.timezone as string | null) || 'Australia/Melbourne', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    // V8 — a shop with its booking page set up takes chat bookings by the same rules, in code. The model's own way is only for shops without one.
    const talks = biz?.bookings_enabled === true && await takesTalk(businessId)
    const apptEnabled = config.appointments_enabled === true && !talks
    // FIX-ROUND-7 P4 (V6) — hours come from Settings → Trading hours (business_hours); the widget's own
    // stored text only when the owner has never set trading hours.
    const openingHours = await loadWidgetOpeningHours(businessId, config.opening_hours)

    const systemPrompt = [
      'You are ' + (config.bot_name ?? 'Aria') + ', the AI assistant for ' + (biz?.name ?? 'this business') + ' — an Australian ' + (biz?.industry ?? 'retail') + ' business' + (biz?.city ? ' in ' + biz.city : '') + '.',
      'Current time: ' + now + '.',
      'Tone: ' + (config.tone ?? 'friendly') + '. Answer length: ' + (config.answer_length ?? 'normal') + '.',
      config.assistant_role === 'sales'
        ? 'Your goal is to help visitors with questions, guide them to products, and encourage them to visit or book.'
        : 'Your goal is to answer questions accurately and helpfully.',
      '',
      Object.keys(openingHours).length > 0
        ? 'Opening hours:\n' + Object.entries(openingHours).map(([d, h]) => d + ': ' + h).join('\n')
        : '',
      config.services ? 'Services offered:\n' + config.services : '',
      biz?.phone ? 'Phone: ' + biz.phone : '',
      biz?.email ? 'Email: ' + biz.email : '',
      biz?.google_average_rating ? 'Google rating: ' + biz.google_average_rating + '★ (' + (biz.google_total_reviews ?? 0) + ' reviews)' : '',
      productContext ? 'Products we sell (names only):\n' + productContext : '',
      PUBLIC_CHAT_FIGURES_NOTE,
      topSellersContext,
      memberContext,
      'PRIVACY: Never invent loyalty points, tiers, or benefits. Only state membership data when MEMBER LOOKUP is provided above. Never reveal data about other customers.',
      config.faqs?.length > 0
        ? 'FAQs:\n' + (config.faqs as Array<{q:string;a:string}>).map(f => 'Q: ' + f.q + '\nA: ' + f.a).join('\n')
        : '',
      config.delivery_policy ? 'Delivery policy: ' + config.delivery_policy : '',
      config.returns_policy ? 'Returns policy: ' + config.returns_policy : '',
      config.age_restricted_policy ? 'Age restrictions: ' + config.age_restricted_policy : '',
      config.custom_rules ? 'Important rules:\n' + config.custom_rules : '',
      config.guardrails ? 'Restrictions: ' + config.guardrails : '',
      '',
      apptEnabled
        ? ('APPOINTMENT BOOKING: You CAN book appointments for this business. When a visitor wants to book, collect:\n' +
          '1. Their name\n' +
          '2. Their preferred date (within the next ' + (config.appointment_lead_days ?? 14) + ' days)\n' +
          '3. Their preferred time\n' +
          '4. Service they want (if applicable): ' + (config.appointment_services ?? 'any service') + '\n' +
          '5. Their phone number or email for confirmation\n\n' +
          'If a previous turn said a slot was already taken, suggest 2-3 alternative times rather than re-proposing the same slot.\n' +
          'When you have ALL required details, confirm the booking and respond with ONLY this JSON block at the end of your message:\n' +
          '```json\n' +
          '{"booking_confirmed": true, "visitor_name": "NAME", "booking_date": "YYYY-MM-DD", "booking_time": "HH:MM", "service": "SERVICE", "visitor_phone": "PHONE", "visitor_email": "EMAIL"}\n' +
          '```\n' +
          'Do NOT include the JSON block unless you have all details confirmed.')
        : talks ? 'BOOKINGS: the booking system takes them, not you. Never say that something is booked, free or held. If the visitor wants one, ask them to write the day, the time and how many people, for example "a table for 4 on Friday at 7 pm".'
        : 'You cannot book appointments — direct visitors to call or email.',
      '',
      config.show_talk_to_staff && (config.escalation_phone || config.escalation_email)
        ? ('If the visitor needs human help: "' + (config.escalation_message ?? 'Please contact us directly.') + '". ' +
          (config.escalation_phone ? 'Phone: ' + config.escalation_phone : '') + ' ' +
          (config.escalation_email ? 'Email: ' + config.escalation_email : ''))
        : '',
    ].filter(Boolean).join('\n')

    // ── FIX-SAFETY-1 — allergen / dietary-safety questions never reach the model ─────────────
    // RULE 6 hard rule: the answer is structured owner fields + "please ask staff", written by code.
    if (isDietarySafetyQuestion(message)) {
      const dietaryReply = renderDietaryAnswer({
        message,
        catalogue,
        faqs: Array.isArray(config.faqs) ? (config.faqs as Array<{ q?: string; a?: string }>) : [],
        contactPhone: (config.escalation_phone as string | null) || biz?.phone || null,
      })
      // INBOX-1 P1 — appended to the STORED thread (business-scoped), not overwritten by the browser's copy.
      const dietaryConvId = await saveWidgetTurn({
        businessId, conversationId: ownConvId, visitorId: visitor_id, legacyHistory: history,
        turn: [{ role: 'user', content: message }, { role: 'assistant', content: dietaryReply }],
      })
      return NextResponse.json({ reply: dietaryReply, conversation_id: dietaryConvId, booking_created: false, booking_id: null })
    }

    // ── V8 — looking up a time and booking it: by code, on the booking page's own rules, after a read-back and a yes ──
    if (talks) {
      const call = phoneCall(req), turn = await talkTurn({
        shop: { id: businessId, name: (biz?.name as string | null) ?? 'the shop', slug: String(biz?.slug ?? ''), booking_link_slug: (biz?.booking_link_slug as string | null) ?? null, timezone: (biz?.timezone as string | null) ?? null },
        message, thread: await storedThread(businessId, ownConvId), by: call ? 'phone' : 'web', calling: call?.from, who: call ? String(visitor_id) : clientIp(req),
      })
      if (turn) {
        const done = turn.booked
        const talkConvId = await saveWidgetTurn({
          businessId, conversationId: ownConvId, visitorId: visitor_id, legacyHistory: history,
          turn: [{ role: 'user', content: message }, { role: 'assistant', content: turn.reply, booking: turn.talk }],
          ...(done ? { contact: { booking_id: done.id, visitor_name: done.name, visitor_phone: done.phone } } : {}),
        })
        if (done?.paid) await tellOwnerOfBooking({ businessId, shop: biz?.name ?? '', phone: config.notification_phone || biz?.phone || null, email: config.notification_email, by: call ? 'phone' : 'web', customer: done.name, date: done.date, time: done.time, party: done.party, customerPhone: done.phone })
        return NextResponse.json({ reply: turn.reply, conversation_id: talkConvId, booking_created: !!done, booking_id: done?.id ?? null })
      }
    }

    // ── Build message history for Claude ──────────────────────────────────
    // INBOX-1 P1 — a stored thread is the history (it has the replies a person sent from the inbox); the
    // browser's copy is used only for a conversation that has nothing stored yet.
    const stored = await storedModelHistory(businessId, ownConvId)
    const msgs: Message[] = [
      ...(stored ?? history.slice(-10)),
      { role: 'user', content: message },
    ]

    // ── Call Claude (max_tokens capped at 350) ────────────────────────────
    const t0 = Date.now()
    const response = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 350,
      system: systemPrompt,
      messages: msgs,
    })
    const latencyMs = Date.now() - t0

    const replyText = response.content[0].type === 'text' ? response.content[0].text : ''

    // ── Log usage to aria_ai_calls (non-fatal) ────────────────────────────
    void supabaseAdmin.from('aria_ai_calls').insert({
      agent_key: 'widget-chat',
      provider: 'anthropic',
      business_id: businessId,
      role: 'chat',
      model_id: 'claude-haiku-4-5-20251001',
      model_provider: 'anthropic',
      input_tokens: response.usage?.input_tokens ?? 0,
      output_tokens: response.usage?.output_tokens ?? 0,
      latency_ms: latencyMs,
      success: true,
      request_summary: message.slice(0, 120),
    }).then(undefined, () => {})

    // ── Detect and process appointment booking ────────────────────────────
    let bookingId: string | null = null
    let convId: string | null = ownConvId
    const apptData = apptEnabled ? parseAppointmentJSON(replyText) : null

    let slotFullMessage = ''
    let bookingFailed = false
    let slotProblem: string | null = null
    if (apptData?.booking_confirmed) {
      const { data: hourRows, error: hoursErr } = await supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', businessId)
      if (hoursErr) console.error('[widget/chat] trading hours read failed:', hoursErr.message)
      slotProblem = appointmentProblem({
        date: apptData.booking_date, time: apptData.booking_time, leadDays: Number(config.appointment_lead_days ?? 14),
        hours: (hourRows ?? []) as HoursRow[], timezone: (biz?.timezone as string | null) ?? null,
      })
    }
    if (apptData?.booking_confirmed && !slotProblem) {
      const maxPerSlot = Number(config.max_bookings_per_slot ?? 1)
      const { data: existing } = await allRows(supabaseAdmin
        .from('bookings').select('id')
        .eq('business_id', businessId)
        .eq('booking_date', apptData.booking_date)
        .eq('booking_time', apptData.booking_time)
        .neq('status', 'cancelled').order('id'))
      const slotFull = (existing?.length ?? 0) >= maxPerSlot

      if (slotFull) {
        slotFullMessage = '\n\nThat time slot (' + apptData.booking_date + ' at ' + apptData.booking_time + ') is already booked — sorry! Please pick another time and I\'ll lock it in for you.'
      } else {
        // BROKEN-WRITES-1 (B10) — source 'widget' is refused by the table and the error was dropped, so the owner
        // was texted a booking that did not exist. 'website' is the value the booking page already uses; the
        // customer_* columns are the ones the Bookings screen shows.
        const { data: booking, error: bookingErr } = await supabaseAdmin.from('bookings').insert({
          business_id: businessId,
          customer_name: apptData.visitor_name,
          customer_phone: apptData.visitor_phone || null,
          customer_email: apptData.visitor_email || null,
          visitor_name: apptData.visitor_name,
          visitor_phone: apptData.visitor_phone || null,
          visitor_email: apptData.visitor_email || null,
          booking_date: apptData.booking_date,
          booking_time: apptData.booking_time,
          service: apptData.service || null,
          duration_minutes: Number(config.appointment_duration_mins) || 60,
          status: 'confirmed',
          source: 'website',
          notes: 'Booked via website chat widget',
        }).select('id').single()

        bookingId = booking?.id ?? null
        if (!bookingId) {
          bookingFailed = true
          console.error('[widget/chat] booking was not saved:', bookingErr?.message)
        }

        if (bookingId) await tellOwnerOfBooking({
          businessId, shop: biz?.name ?? '', phone: config.notification_phone || biz?.phone || null, email: config.notification_email, by: 'web',
          customer: apptData.visitor_name, date: apptData.booking_date, time: apptData.booking_time, service: apptData.service, customerPhone: apptData.visitor_phone, customerEmail: apptData.visitor_email,
        })
      }
    }

    // ── Save / update conversation ─────────────────────────────────────────
    // INBOX-1 P1 — moved below the guard (saveWidgetTurn): the thread now stores what the visitor was
    // actually shown, appended to the stored conversation and scoped to this business.

    // ── Strip JSON block from visible reply ───────────────────────────────
    // FIX-SAFETY-1 — then remove any price / stock / dietary sentence the model wrote and attach the
    // exact catalogue values, rendered by code. Owner-authored settings text is the only source of a
    // figure the model may quote back (e.g. a delivery fee in the owner's own policy).
    const ownerText = [
      config.services, config.delivery_policy, config.returns_policy, config.age_restricted_policy,
      config.custom_rules, config.guardrails, config.escalation_message,
      ...(Array.isArray(config.faqs) ? (config.faqs as Array<{ q?: string; a?: string }>).map(f => (f?.q ?? '') + ' ' + (f?.a ?? '')) : []),
    ].filter(Boolean).join('\n')
    await proveStock(businessId, message, catalogue, biz?.timezone as string | null)
    const guarded = guardPublicReply({
      message,
      modelReply: replyText.replace(/```json[\s\S]*?```/g, '').trim(),
      catalogue,
      policy,
      ownerText,
    })
    // The model's own text says "you're booked" — never show it for a booking that was not saved.
    const visibleReply = slotProblem ? slotProblem : bookingFailed
      ? 'Sorry — I could not save that booking just now, so nothing is booked yet. Please try again in a moment' + (biz?.phone ? ', or call us on ' + biz.phone : '') + '.'
      : guarded.reply + (slotFullMessage || '')

    convId = await saveWidgetTurn({
      businessId, conversationId: convId, visitorId: visitor_id, legacyHistory: history,
      turn: [{ role: 'user', content: message }, { role: 'assistant', content: visibleReply }],
      contact: { booking_id: bookingId, visitor_name: apptData?.visitor_name ?? null, visitor_phone: apptData?.visitor_phone ?? null, visitor_email: apptData?.visitor_email ?? null },
    })

    return NextResponse.json({
      reply: visibleReply,
      conversation_id: convId,
      booking_created: !!bookingId,
      booking_id: bookingId,
    })

  } catch (err) {
    console.error('Widget chat error:', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}