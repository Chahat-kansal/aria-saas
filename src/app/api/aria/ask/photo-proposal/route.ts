export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { readDocument } from '@/lib/aria/intelligence/document-vision'
import { readShelf } from '@/lib/aria/input/shelf-vision'
import { checkScannedBill, readPayment, type BillCheck } from '@/lib/inventory/bill-checks'
import { buildDeliveryProposal, buildShelfProposal, proposalReply, type PhotoProposalKind, type ProductRow } from '@/lib/aria/input/photo-proposal'
import { upsertConversation } from '@/lib/aria/ask/pipeline/turn-persistence'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { z } from 'zod'
import { parseForm, zFormFile, zFormText } from '@/lib/api/validate'

// M21 B6 — the multipart fields this route reads. Unknown fields are kept.
const RouteForm = z.object({ file: zFormFile.optional(), conversation_id: zFormText.optional(), kind: zFormText.optional(), message: zFormText.optional() }).passthrough()

/**
 * PARITY-3 P1 (E4) — PHOTO → PROPOSAL. A delivery docket becomes a PROPOSED stock receipt with the
 * supplier cost changes it implies; a shelf photo becomes a PROPOSED count. Both are staged exactly
 * like every other Ask action (aria_conversations.pending_action, 30 minutes) and both are
 * PROPOSE-ONLY: the card offers "Save as plan", and the executor refuses them (isProposeOnly).
 *
 * ⚠️ THIS ROUTE NEVER WRITES STOCK, COST OR PRICE. Its only writes are the conversation turn and the
 * pending action. Reads are scoped to the caller's business (withBusinessContext verified it).
 *
 * Response: the same `{ response, conversation_id, action }` an Ask turn returns, so the surface's
 * existing card renders it; plus `document` (the docket reader's result) so the 🧾 summary is kept.
 */
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_BYTES = 5 * 1024 * 1024
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function _POST(req: Request, _context: unknown, { supabase, userId, businessId }: BusinessContext) {
  const fp = await parseForm(req, RouteForm)
  if ('error' in fp) return fp.error
  const form = fp.form
  if (!form) return NextResponse.json({ error: 'No form data' }, { status: 400 })
  const file = form.get('file') as File | null
  if (!file || typeof file === 'string') return NextResponse.json({ error: 'No photo uploaded' }, { status: 400 })
  if (!IMAGE_TYPES.includes(file.type)) return NextResponse.json({ error: 'Only JPEG, PNG or WebP photos can be read' }, { status: 400 })
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'Photo too large (max 5MB)' }, { status: 400 })
  const kind: PhotoProposalKind = form.get('kind') === 'shelf' ? 'shelf' : 'delivery'
  const message = String(form.get('message') ?? '').trim().slice(0, 500)
  const rawConv = form.get('conversation_id')
  const conversationId = typeof rawConv === 'string' && UUID_RE.test(rawConv) ? rawConv : null

  const base64 = Buffer.from(await file.arrayBuffer()).toString('base64')

  const { data: prodRows, error: prodErr } = await allRows(supabaseAdmin.from('pos_products')
    .select('id,name,sku,barcode,supplier_sku,supplier_barcode')
    .eq('business_id', businessId).is('deleted_at', null).order('id'))
  if (prodErr) return NextResponse.json({ error: 'Could not read your products: ' + prodErr.message }, { status: 500 })
  const products = (prodRows ?? []) as ProductRow[]

  let plan = null
  let unreadable: string | null = null
  let billCheck: BillCheck | null = null
  let document: Awaited<ReturnType<typeof readDocument>> | null = null
  if (kind === 'delivery') {
    document = await readDocument(base64, file.type)
    // GAPS-1 (#20, #21) — a bill photographed in Ask gets the same two checks as the bill scan. The bank
    // details are used here and dropped: they are not stored in the chat or sent back to the page.
    if (document.type === 'invoice') {
      try {
        billCheck = await checkScannedBill(businessId, {
          supplierName: document.supplier ?? null, invoiceNumber: document.invoice_number ?? null, invoiceDate: document.date ?? null, total: document.total ?? null,
          pricesExGst: document.unit_prices_include_gst === false, payment: readPayment(document.payment_details),
          lines: (document.line_items ?? []).map(l => ({ description: String(l.name ?? ''), quantity: l.quantity ?? null, unitPrice: l.unit_price ?? null })),
        })
      } catch (e) { console.error('[ask/photo-proposal] bill check failed:', (e as Error).message) }
    }
    delete document.payment_details
    // The CURRENT cost a docket price is compared with comes from the canonical resolver (outlet →
    // last delivery → PO → catalogue, unknown as null) — never the raw cost_price column, which is a
    // price×0.4 back-calculation on most rows (canon rail direct-cost-read).
    const outletId = await resolveOutletId(supabaseAdmin, businessId, null)
    const costs = await resolveCostBatch(supabaseAdmin, businessId, outletId)
    const costed = products.map(p => ({ ...p, cost_price: costs.get(p.id)?.cost ?? null, cost_source: costs.get(p.id)?.source ?? 'unknown' }))
    plan = buildDeliveryProposal(document, costed)
    if (!plan) unreadable = document.raw_text ? null : 'the photo reader returned nothing'
  } else {
    const shelf = await readShelf(base64, file.type, products.map(p => p.name), businessId)
    if (!shelf.ok) unreadable = shelf.note
    const onHand: Record<string, number> = {}
    if (shelf.items.length > 0) {
      const { data: inv, error: invErr } = await allRows(supabaseAdmin.from('pos_outlet_inventory')
        .select('product_id,items_on_hand').eq('business_id', businessId).order('id'))
      // A failed read leaves the system figure UNKNOWN on every line — never zero (GROUNDING-TEETH).
      if (invErr) console.error('[ask/photo-proposal] on-hand read failed:', invErr.message)
      else for (const r of (inv ?? []) as Array<{ product_id: string; items_on_hand: number | null }>) {
        if (r.items_on_hand === null || r.items_on_hand === undefined) continue
        onHand[r.product_id] = (onHand[r.product_id] ?? 0) + Number(r.items_on_hand)
      }
    }
    plan = buildShelfProposal(shelf.items, products, onHand)
  }

  const response = proposalReply(kind, plan, unreadable)
    + (billCheck ? '\n\n' + billCheck.message + (billCheck.warn ? ' [Scam check](/dashboard/scam-check)' : '') : '')
  const userMsg = (message ? message + '\n\n' : '') + '📷 ' + (file.name || (kind === 'delivery' ? 'docket photo' : 'shelf photo'))
  let convId = conversationId
  try {
    convId = await upsertConversation(businessId, userId, conversationId, userMsg, response, plan ? 'action_request' : 'general')
  } catch (e) {
    console.error('[ask/photo-proposal] upsertConversation failed:', (e as Error).message)
  }
  if (plan && convId) {
    const { error: stageErr } = await supabase.from('aria_conversations').update({
      pending_action: plan,
      pending_action_expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    }).eq('id', convId).eq('business_id', businessId)
    if (stageErr) {
      console.error('[ask/photo-proposal] pending_action stage failed:', stageErr.message)
      return NextResponse.json({ response: 'I read the photo but couldn’t stage the proposal — please try again. Nothing changed.', conversation_id: convId, action: null, document })
    }
  }
  return NextResponse.json({
    response,
    conversation_id: convId,
    action: plan && convId ? { action: 'fork', planned: plan, propose_only: true } : null,
    document,
  })
}

export const POST = withBusinessContext('aria/ask/photo-proposal', _POST)
