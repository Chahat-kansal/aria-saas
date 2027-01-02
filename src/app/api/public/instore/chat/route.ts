export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { isSoldOut, isStockTracked, isUnavailable } from '@/lib/products/availability'
import { logAICallSafe } from '@/lib/aria/log-ai-call'
import { NextResponse } from 'next/server'
import { hasValidKioskSession } from '@/lib/kiosk/cookie'
import { supabaseAdmin } from '@/lib/supabase-admin'
import Anthropic from '@anthropic-ai/sdk'
import { trackAICall } from '@/lib/aria/ai-telemetry'
import { limit } from '@/lib/rate-limit'
import { proveStock } from '@/lib/public/answers-store'
import { NEARLY_GONE } from '@/lib/public/answers'
import {
  type PublicCatalogueItem, PUBLIC_CHAT_FIGURES_NOTE,
  isDietarySafetyQuestion, renderDietaryAnswer, guardPublicReply,
} from '@/lib/aria/public-chat-guard'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// M21 B6 — the in-store kiosk chat. History rows are only checked to be a list.
const InstoreChatBody = z.object({
  business_id: zId.nullish(), message: z.string().nullish(), conversation_id: zId.nullish(),
  visitor_id: zId.nullish(), messages: z.array(z.unknown()).nullish(),
}).passthrough()

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

interface Message { role: 'user' | 'assistant'; content: string }
interface ProductCard { id: string; name: string; price: number | null; stock: number; image_url: string | null; sold_out?: boolean; can_order?: boolean; counted?: boolean; nearly_gone?: boolean }
/** M282 — a customer's screen gets in or out, never the count. `stock` stays for kiosks still running an older page: 0, or 4 (which shows no "only N left"). */
const shownStock = (qty: number) => ({ stock: qty > 0 ? NEARLY_GONE + 1 : 0, nearly_gone: qty > 0 && qty <= NEARLY_GONE })

const PERSONALITY_TONE: Record<string, string> = {
  friendly: 'Warm, upbeat, casual Australian. Like the best staff member on their best day. Light humour where it fits, never forced. Celebrate the customer ("good pick", "great question"). Never sarcastic.',
  witty:    'Warm and a touch playful. More jokes, but always kind and never at the customer\'s expense. Quick, light, Australian. "Pressure\'s on the conversation now though." style.',
  professional: 'Warm but minimal humour. Concise, helpful, accurate. Still genuinely human — not a corporate bot.',
}

function extractProductMentions(text: string, products: Array<{ name: string; id: string }>) {
  const lower = text.toLowerCase()
  return products.filter(p => p.name && lower.includes(p.name.toLowerCase()))
}

function sseLine(obj: unknown): string {
  return 'data: ' + JSON.stringify(obj) + '\n\n'
}

// Defensive safety net for the "never stall" rule. Conservative — matches only
// explicit stall language to avoid false positives ("Let me know if..." stays fine).
const STALL_REGEX = /\b(let me check|give me (a sec|just a sec|a moment|one sec)|hold on|one moment|let me grab|let me look|let me find out|just a sec|wait a sec)\b/i

// First N chars buffered before flushing — long enough to catch a "Let me check..."
// opener, short enough that the customer barely notices the buffer delay.
const STALL_BUFFER_CHARS = 60

export async function POST(req: Request) {
  try {
    const bodyParse = await validateBody(req, InstoreChatBody)
    if ('error' in bodyParse) return bodyParse.error
    const { business_id, message, conversation_id, visitor_id, messages: history = [] } = bodyParse.data as {
      business_id: string
      message: string
      conversation_id?: string
      visitor_id?: string
      messages?: Message[]
    }

    if (!business_id || !message) {
      return NextResponse.json({ error: 'business_id and message required' }, { status: 400 })
    }

    // Require a valid kiosk session (customer 7-min token cookie OR counter-tablet cookie).
    // MB13 — this looked only for the cookie's NAME, which anyone can type into a browser. Same check as its siblings now.
    if (!hasValidKioskSession(business_id)) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 })
    }

    // SECURITY-P1 (M-11) — the kiosk cookie check above proves a valid session but does not
    // bound call volume: a single valid kiosk session could otherwise drive unlimited Claude
    // streaming calls (a cost-attack surface, not an auth gap). New, additive per-business limit
    // scoped only to this route.
    const rl = await limit('instore-chat:' + business_id, { requests: 60, window: '1 h', whenDown: 'refuse' })
    if (!rl.ok) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } })
    }

    // ── Load kiosk config (auto-create if missing) ────────────────────
    let { data: config } = await supabaseAdmin
      .from('instore_kiosk_configs')
      .select('*')
      .eq('business_id', business_id)
      .maybeSingle()

    if (!config) {
      const { data: created } = await supabaseAdmin
        .from('instore_kiosk_configs')
        .insert({ business_id })
        .select('*')
        .single()
      config = created
    }

    if (config && config.enabled === false) {
      return NextResponse.json({ error: 'Kiosk is disabled' }, { status: 403 })
    }

    // ── Load business + product catalogue ─────────────────────────────
    const [bizRes, prodRes] = await Promise.all([
      supabaseAdmin.from('businesses').select('name, industry, city').eq('id', business_id).maybeSingle(),
      supabaseAdmin.from('pos_products')
        .select('id, name, price, stock_quantity, track_stock, track_inventory, status, description, image_url, allergens, is_gluten_free, is_vegan, is_vegetarian, pos_categories(name)')
        .eq('business_id', business_id)
        .eq('is_active', true)
        .is('deleted_at', null)
        .order('name')
        .limit(80),
    ])

    const biz = bizRes.data as { name?: string | null; industry?: string | null; city?: string | null } | null
    type DBProduct = { id: string; name: string; price: number | null; stock_quantity: number | null; track_stock: boolean | null; track_inventory?: boolean | null; status?: string | null; description: string | null; image_url: string | null; allergens?: string[] | null; is_gluten_free?: boolean | null; is_vegan?: boolean | null; is_vegetarian?: boolean | null; pos_categories?: { name?: string | null } | null }
    if (prodRes.error) console.error('[instore/chat] product read failed — facts will say "ask staff":', prodRes.error.message)
    const products = (prodRes.data ?? []) as DBProduct[]

    // FIX-SAFETY-1 P7 — RULE 6 hard rule. Prices and stock no longer go into the model prompt; the
    // model sees names and categories. Exact values reach the customer from code only: the product
    // cards / menu blocks / action card below (already built from these rows) and, in the text, the
    // facts public-chat-guard.ts renders. Out-of-stock items are still left OUT of the list, so the
    // model keeps recommending only what can be bought — that chooses what to mention, it states no figure.
    const productList = products.filter(p => {
      const qty = Number(p.stock_quantity ?? 0)
      return !isSoldOut(p) && (!isStockTracked(p) || qty > 0)
    }).map(p => {
      const catBit = p.pos_categories?.name ? ' [' + p.pos_categories.name + ']' : ''
      return p.name + catBit
    }).join('\n')
    const catalogue: PublicCatalogueItem[] = products.map(p => ({
      id: p.id,
      name: p.name,
      kind: 'product',
      priceCents: p.price === null || p.price === undefined ? null : Math.round(Number(p.price) * 100),
      soldOut: isSoldOut(p),
      stock: !isStockTracked(p) || p.stock_quantity === null || p.stock_quantity === undefined ? null : Number(p.stock_quantity),
      allergens: p.allergens ?? null,
      isGlutenFree: p.is_gluten_free ?? null,
      isVegan: p.is_vegan ?? null,
      isVegetarian: p.is_vegetarian ?? null,
    }))
    // In the shop, telling a customer something is out of stock is the useful answer.
    const policy = { showPrices: true, stockVisibility: 'in_out', showOutOfStock: true }
    const isDietary = isDietarySafetyQuestion(message)

    // ── No identity lookup from a pasted email (WIDGET-PII-LEAK-FIX / AG-W0) ──────
    // A kiosk session (checked above) proves the caller is physically at this business's kiosk —
    // it does NOT prove they own whatever email they typed. This used to query pos_customers by
    // that raw email and hand back name/points/stamps, letting anyone standing at the kiosk pull a
    // stranger's loyalty data by typing a guessed email. Enrolment already happens through the
    // dedicated /api/public/instore/loyalty flow (which no longer echoes identity either); this
    // chat route just nudges the customer toward it instead of resolving identity itself.
    let memberContext = ''
    const emailMatch = message.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)
    if (config?.loyalty_enabled !== false && emailMatch) {
      memberContext = 'The customer typed an email. Do not look up, guess, or share any loyalty points/stamps/balance for it in this chat — invite them to check their balance in the loyalty sign-up flow, or ask a staff member.'
    }

    // ── Build system prompt ───────────────────────────────────────────
    const personality = config?.personality ?? 'friendly'
    const tone = PERSONALITY_TONE[personality] ?? PERSONALITY_TONE.friendly

    const greeting = config?.greeting ? `Greeting style: "${config.greeting}".` : ''
    const systemPrompt = [
      `You are ${config?.kiosk_name ?? 'Aria'}, the in-store assistant for ${biz?.name ?? 'this shop'}${biz?.city ? ' in ' + biz.city : ''} — an Australian ${biz?.industry ?? 'shop'}.`,
      `Tone & personality: ${tone}`,
      greeting,
      'You are speaking to a customer who is IN the shop right now, on a tablet or their phone.',
      'Keep replies SHORT — a few sentences max. People are standing in a shop, not reading an essay.',
      'FORMAT: reply in plain conversational prose. NEVER use markdown — no **asterisks**, no # headings, no `backticks`, no "-" bullet lists. When you name products we show them as cards automatically, so list them naturally in a sentence ("the piccolo, the latte and the cold brew"), not as a bulleted/bolded list.',
      'NEVER sarcastic. NEVER make the customer feel dumb. If they ask something silly, play along kindly.',
      'When you recommend, recommend with ENTHUSIASM — like a staff member who genuinely loves the product.',
      '',
      'CRITICAL: NEVER stall. NEVER say "let me check", "give me a sec", "let me grab the list", "hold on", "one moment", or any variation. You already have the FULL product list below — answer immediately, in ONE reply. You are not fetching anything. You are not looking anything up. The data is right there in your system prompt — use it now.',
      'If you don\'t know something, say so honestly in the same reply and recommend the closest thing you DO have. Never promise a follow-up message.',
      'Examples of good lines: "Good pick!" / "Ooh, great question." / "Honestly the [X] is the one — I\'d recommend it even if no one was asking."',
      '',
      'PRODUCTS AVAILABLE RIGHT NOW (names only — only mention these, never invent products):',
      productList || 'No products loaded yet — apologise warmly and suggest asking a staff member.',
      '',
      'If a customer asks for something not in the list above, say honestly that you don\'t have it,',
      'apologise warmly, and suggest the closest alternative you DO have.',
      PUBLIC_CHAT_FIGURES_NOTE,
      'When recommending, name 1-2 specific products from the list above by their exact name so we can show product cards.',
      'UPSELL RULE: at most ONE natural pairing suggestion per topic — only if it feels genuinely helpful. Never pushy. ("A flat white? The almond croissant is the local legend with that.")',
      'If a customer asks for recipe ideas or what to cook, give them one good idea using your stock, in one short reply. A recipe card may also be rendered separately.',
      memberContext,
      config?.loyalty_enabled !== false
        ? 'LOYALTY: If the customer seems happy or wrapping up, you may warmly offer to sign them up for loyalty in ONE short sentence (e.g. "Want a free coffee on your 10th visit? Drop your email and I\'ll set you up."). Only ask once per conversation. Never push.'
        : '',
    ].filter(Boolean).join('\n')

    // ── Build message history for Claude ──────────────────────────────
    const msgs: Message[] = [
      ...history.slice(-8),
      { role: 'user', content: message },
    ]

    // ── Stream the response via SSE ───────────────────────────────────
    const encoder = new TextEncoder()
    const startedAt = Date.now()

    // FIX-SAFETY-1 P7 — the model's reply is now BUFFERED WHOLE and nothing reaches the customer
    // until it has been through the RULE 6 guard: a streamed token cannot be taken back, so a price or
    // allergen claim streamed live could not be scrubbed. The guarded text is then sent as the same
    // `token` events (in small chunks, so the kiosk still types it out) followed by the same
    // `metadata` event — the SSE protocol KioskClient reads is unchanged, so a cached client works.
    // The stall check is kept exactly as it was (first STALL_BUFFER_CHARS, then the whole reply).
    async function streamOneReply(
      _controller: ReadableStreamDefaultController<Uint8Array>,
      systemPromptToUse: string,
    ): Promise<string> {
      let buffered = ''
      let flushed = false
      let stallDetected = false

      const claudeStream = anthropic.messages.stream({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 300,
        system: systemPromptToUse,
        messages: msgs,
      })

      for await (const event of claudeStream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          const token = event.delta.text
          if (!token) continue
          buffered += token
          if (!flushed) {
            if (buffered.length >= STALL_BUFFER_CHARS) {
              if (STALL_REGEX.test(buffered)) {
                stallDetected = true
                break
              }
              // Looks stall-free — keep reading (nothing is sent until the guard has run)
              flushed = true
            }
          }
        }
      }

      if (stallDetected) {
        // Don't leak any text to the client — signal to caller for a retry
        return '\0STALL'
      }

      // Stream ended before we hit the buffer threshold — final stall check on the short reply too
      if (!flushed && buffered) {
        if (STALL_REGEX.test(buffered)) return '\0STALL'
      }
      return buffered
    }

    /** Send guarded text as the kiosk's usual `token` events, a few words at a time. */
    function emitTokens(controller: ReadableStreamDefaultController<Uint8Array>, text: string) {
      const parts = text.match(/\S+\s*|\s+/g) ?? []
      for (let i = 0; i < parts.length; i += 4) {
        controller.enqueue(encoder.encode(sseLine({ type: 'token', text: parts.slice(i, i + 4).join('') })))
      }
    }

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let replyText = ''
        // Raw model text — used ONLY to find which products it named (cards are built from DB rows).
        let modelText = ''
        try {
          if (isDietary) {
            // RULE 6 — an allergen / dietary-safety question never reaches the model.
            replyText = renderDietaryAnswer({ message, catalogue })
            emitTokens(controller, replyText)
          } else {
          replyText = await streamOneReply(controller, systemPrompt)

          if (replyText === '\0STALL') {
            // Retry with an explicit anti-stall correction in the system prompt
            console.warn('[instore/chat] stall detected, retrying', { business_id })
            await logAICallSafe({
              business_id,
              agent_key: 'public/instore/chat',
              provider: 'anthropic',
              role: 'chat',
              model_id: 'claude-haiku-4-5-20251001',
              request_summary: 'instore-kiosk-stall-detected',
              success: false,
            })

            const correctedPrompt = systemPrompt + '\n\nYour previous reply contained a stall phrase. The product catalogue is RIGHT HERE. Answer the customer NOW using the catalogue. Never write "let me check" or "give me a sec".'
            replyText = await streamOneReply(controller, correctedPrompt)

            if (replyText === '\0STALL') {
              // Second stall — emit a hardcoded helpful fallback
              const fallback = "Honestly, your best bet right now is asking the staff — they'll know."
              replyText = fallback
              await logAICallSafe({
                business_id,
                agent_key: 'public/instore/chat',
                provider: 'anthropic',
                role: 'chat',
                model_id: 'claude-haiku-4-5-20251001',
                request_summary: 'instore-kiosk-stall-fallback',
                success: false,
              })
            }
          }

          // RULE 6 guard, then the guarded text goes to the customer.
          modelText = replyText
          await proveStock(business_id, message, catalogue)
          replyText = guardPublicReply({ message, modelReply: replyText, catalogue, policy, factsWhen: 'asked' }).reply
          emitTokens(controller, replyText)

          // Log the AI call for telemetry (matches the previous trackAICall instrumentation)
          await trackAICall(
            { route: 'public/instore/chat', model: 'claude-haiku-4-5-20251001', businessId: business_id, purpose: 'instore-kiosk' },
            async () => ({ durationMs: Date.now() - startedAt })
          ).catch(() => null)
          }
        } catch (err) {
          console.error('[instore/chat] stream error', err)
          controller.enqueue(encoder.encode(sseLine({ type: 'error', message: 'stream_failed' })))
          controller.close()
          return
        }

        // ── POST-PROCESSING: cards, upsell, demand signal, conversation save ──
        try {
          const mentioned = extractProductMentions(modelText || replyText, products.map(p => ({ name: p.name, id: p.id })))
          const productCards: ProductCard[] = mentioned.slice(0, 4).map(m => {
            const p = products.find(pp => pp.id === m.id)!
            return {
              id: p.id,
              name: p.name,
              price: p.price != null ? Number(p.price) : null,
              ...shownStock(Number(p.stock_quantity ?? 0)),
              sold_out: isSoldOut(p), can_order: !isUnavailable(p), counted: isStockTracked(p),
              image_url: p.image_url,
            }
          })

          // Upsell — top co-purchase companion of the first card
          let upsell: ProductCard | null = null
          if (mentioned.length > 0) {
            const seedId = mentioned[0].id
            try {
              const since = new Date(Date.now() - 90 * 86400_000).toISOString()
              const { data: salesWithSeed } = await supabaseAdmin.from('pos_sale_items')
                .select('sale_id, pos_sales!inner(business_id, created_at, status)')
                .eq('product_id', seedId)
                .eq('pos_sales.business_id', business_id)
                .eq('pos_sales.status', 'completed')
                .gte('pos_sales.created_at', since)
                .limit(200)
              const saleIds = (salesWithSeed ?? []).map((r: { sale_id: string }) => r.sale_id).filter(Boolean)
              if (saleIds.length > 0) {
                const { data: companions } = await supabaseAdmin.from('pos_sale_items')
                  .select('product_id, quantity')
                  .in('sale_id', saleIds)
                  .neq('product_id', seedId)
                  .limit(500)
                const counts: Record<string, number> = {}
                for (const r of (companions ?? []) as Array<{ product_id: string | null; quantity: number | null }>) {
                  if (!r.product_id) continue
                  counts[r.product_id] = (counts[r.product_id] ?? 0) + Number(r.quantity ?? 1)
                }
                const topId = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0]
                const topProduct = topId ? products.find(p => p.id === topId) : null
                if (topProduct && !mentioned.find(m => m.id === topProduct.id)) {
                  const qty = Number(topProduct.stock_quantity ?? 0)
                  const tracked = isStockTracked(topProduct)
                  if (!isSoldOut(topProduct) && (!tracked || qty > 0)) {
                    upsell = {
                      id: topProduct.id,
                      name: topProduct.name,
                      price: topProduct.price != null ? Number(topProduct.price) : null,
                      ...shownStock(qty),
                      image_url: topProduct.image_url,
                    }
                  }
                }
              }
            } catch (e) { console.error('[non-fatal]', e) }
          }

          // Structured menu block — when the customer asks to see the menu/list,
          // build it deterministically from the real catalogue (grouped by category)
          // so it renders as a clean menu card instead of relying on the LLM to format.
          type MenuItem = { name: string; price: string; description?: string }
          type MenuBlock = { type: 'menu_list'; title: string; items: MenuItem[] }
          type ActionCardBlock = { type: 'action_card'; title: string; body: string; buttons: Array<{ label: string; href: string }> }
          type Block = MenuBlock | ActionCardBlock
          let blocks: Block[] = []
          const isMenuQuery = /\b(menu|what (do|do you|'?s)( you)? (have|sell|offer|stock|got|serve)|what'?s on|full (list|menu)|see (the )?menu|browse|everything you)\b/i.test(message)
          if (isMenuQuery) {
            const byCat = new Map<string, MenuItem[]>()
            for (const p of products) {
              const qty = Number(p.stock_quantity ?? 0)
              const tracked = isStockTracked(p)
              if (tracked && qty <= 0) continue
              const cat = p.pos_categories?.name ?? 'Menu'
              if (!byCat.has(cat)) byCat.set(cat, [])
              byCat.get(cat)!.push({
                name: p.name,
                price: isSoldOut(p) ? 'Sold out' : p.price != null ? '$' + Number(p.price).toFixed(2) : '',
                description: p.description ?? undefined,
              })
            }
            blocks = [...byCat.entries()]
              .map(([title, items]) => ({ type: 'menu_list' as const, title, items: items.slice(0, 15) }))
              .filter(b => b.items.length)
              .slice(0, 6)
          }

          const wantsRecipe = config?.recipe_suggestions !== false && /recipe|what (can|could) i (make|cook|do)|dinner ideas?|lunch ideas?|breakfast ideas?|cook(ing)? with/i.test(message)

          const suggestLoyalty = (config?.loyalty_enabled !== false)
            && !memberContext
            && !emailMatch
            && history.length >= 4
            && !/loyalty|points|stamps|sign[- ]?up|join/i.test(history.slice(-4).map(h => h.content).join(' '))

          // Demand signal extraction
          const lowerMsg = message.toLowerCase()
          const asked = products.find(p => p.name && lowerMsg.includes(p.name.toLowerCase()))

          // Action card — when a specific product is asked about and is in stock,
          // append an "Add to basket" action card (only if no menu query — avoid duplication).
          if (!isMenuQuery && asked) {
            const qty = Number(asked.stock_quantity ?? 0)
            const tracked = isStockTracked(asked)
            const stockOk = !isSoldOut(asked) && (!tracked || qty > 0)
            if (stockOk) {
              const priceStr = asked.price != null ? ' — $' + Number(asked.price).toFixed(2) : ''
              blocks.push({
                type: 'action_card',
                title: 'Yes, we have it',
                body: asked.name + priceStr,
                buttons: [{ label: 'Add to basket', href: '/in-store/' + business_id + '/cart?add=' + asked.id }],
              })
            }
          }
          let signal_type: 'answered' | 'missed_demand' | 'recommendation' | 'recipe' = 'answered'
          let product_asked: string | null = null
          let matched_product_id: string | null = null
          let in_stock: boolean | null = null

          if (asked) {
            const qty = Number(asked.stock_quantity ?? 0)
            const tracked = isStockTracked(asked)
            in_stock = !isSoldOut(asked) && (!tracked || qty > 0)
            matched_product_id = asked.id
            product_asked = asked.name
            signal_type = 'answered'
          } else {
            const askPatterns = /(do you have|got any|looking for|where('?s| is) (the |your )?|need|sell|stock|carry)\s+([a-z0-9\s'-]{3,40})/i
            const m = message.match(askPatterns)
            if (m && m[6]) {
              product_asked = m[6].trim().replace(/[?.!,]+$/, '').slice(0, 80)
              in_stock = false
              signal_type = 'missed_demand'
            }
          }
          if (/recipe|how (do|to) (i )?(make|cook)|dinner|lunch|breakfast/i.test(message)) {
            signal_type = 'recipe'
          } else if (/recommend|suggest|what should|what would you|best|good for/i.test(message) && signal_type === 'answered') {
            signal_type = 'recommendation'
          }

          await supabaseAdmin.from('instore_demand_signals').insert({
            business_id,
            query_text: message.slice(0, 500),
            product_asked,
            in_stock,
            matched_product_id,
            signal_type,
          })

          // Save / update conversation
          const updatedMessages = [
            ...history,
            { role: 'user', content: message },
            { role: 'assistant', content: replyText },
          ]
          let convId = conversation_id ?? null
          if (convId) {
            // MB13 — only this shop's conversation. It was matched on the id alone, so one shop's screen could overwrite another's.
            const { data: own, error: ownErr } = await supabaseAdmin.from('instore_conversations').update({
              messages: updatedMessages,
            }).eq('id', convId).eq('business_id', business_id).select('id').maybeSingle()
            if (ownErr) console.error('[instore/chat] conversation save failed:', ownErr.message)
            else if (!own) convId = null
          }
          if (!convId) {
            const { data: newConv } = await supabaseAdmin.from('instore_conversations').insert({
              business_id,
              messages: updatedMessages,
            }).select('id').single()
            convId = newConv?.id ?? null
          }

          // Final metadata event — single connection, simpler client
          controller.enqueue(encoder.encode(sseLine({
            type: 'metadata',
            conversation_id: convId,
            product_cards: productCards,
            upsell,
            suggest_recipe: wantsRecipe,
            suggest_loyalty_signup: suggestLoyalty,
            visitor_id: visitor_id ?? null,
            full_reply: replyText,
            blocks,
          })))
          controller.enqueue(encoder.encode('data: [DONE]\n\n'))
        } catch (err) {
          console.error('[instore/chat] post-processing error', err)
          controller.enqueue(encoder.encode(sseLine({ type: 'error', message: 'post_failed' })))
        }
        controller.close()
      },
    })

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    })
  } catch (err) {
    console.error('[instore/chat] error', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
