// Requires Supabase Storage bucket: receipt-ocr (private, image/jpeg|png|webp, 10MB max).
// Create via Supabase dashboard → Storage → New bucket → name "receipt-ocr", public OFF.
// If the bucket is missing, persistence is skipped with a console warning — the Claude vision
// call itself still works on the in-memory buffer.
import { resolveCostFor } from '@/lib/inventory/resolve-cost'
import { matchAndCheckBill, readBillFile } from '@/lib/inventory/read-bill'
import { noted } from '@/lib/db/saved'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { getBusinessContext, hasEnoughData } from '@/lib/aria/get-business-context'
import { requireSection } from '@/lib/billing/enforce'
import { getSystemPrompt } from '@/lib/aria/get-system-prompt'
import { writeAriaOutcome } from '@/lib/aria/write-outcome'
import { z } from 'zod'
import { validateForm, zFormFile, zFormText } from '@/lib/api/validate'

// M21 B6 — the multipart fields this route reads. Unknown fields are kept.
const RouteForm = z.object({ file: zFormFile.optional(), business_id: zFormText.optional(), update_costs: zFormText.optional() }).passthrough()

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];
const MAX_SIZE = 10 * 1024 * 1024; // 10MB

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const fp = await validateForm(req, RouteForm)
  if ('error' in fp) return fp.error
  const form = fp.form
  const file = form.get('file') as File | null;
  const business_id = form.get('business_id') as string | null;
  const updateCostsFlag = String(form.get('update_costs') ?? '') === 'true';

  if (!file) return NextResponse.json({ error: 'file required' }, { status: 400 });
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });
  if (file.size > MAX_SIZE) return NextResponse.json({ error: 'File too large (max 10MB)' }, { status: 413 });
  if (!ALLOWED_TYPES.includes(file.type)) {
    return NextResponse.json({ error: `Unsupported file type: ${file.type}` }, { status: 415 });
  }

  const { data: business } = await supabase.from('businesses').select('id, data_source')
    .eq('id', business_id).eq('user_id', user.id).single();
  if (!business) return NextResponse.json({ error: 'Business not found' }, { status: 404 });
  // SS-RECONCILE — was requireFeature(business_id, 'ai_receipt') (growth+). Receipt scan's nav
  // item lives in the 'Modules' section, universal across all tiers in the confirmed plan matrix
  // (it contains AriaPOS itself) — this loosens from growth+ to starter, never re-tightens (RULE0).
  const gate = await requireSection(business_id, 'Modules');
  if (gate) return gate;

  // Convert file to base64
  const buffer = await file.arrayBuffer();
  const base64 = Buffer.from(buffer).toString('base64');
  // MS-MONEY (V6) — reading and matching live in lib/inventory/read-bill.ts, so a bill that came by email takes this same path.
  const readOut = await readBillFile({ businessId: business_id, base64, type: file.type });
  if (!readOut.ok) return NextResponse.json(readOut.body, readOut.status ? { status: readOut.status } : undefined);
  const { extractedLines, supplierName, invoiceDate, invoiceTotal } = readOut.bill;

  // Optional: persist the uploaded file to receipt-ocr bucket for audit.
  // Non-fatal — if the bucket is missing we log and continue.
  try {
    const path = `${business_id}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
    const { error: uploadErr } = await supabase.storage
      .from('receipt-ocr')
      .upload(path, buffer, { contentType: file.type, upsert: false })
    if (uploadErr) {
      const msg = uploadErr.message ?? ''
      if (/bucket not found/i.test(msg)) {
        console.warn('[receipt-scan] receipt-ocr bucket missing — image not persisted. Create the bucket in Supabase Storage to enable audit persistence.')
      } else {
        console.warn('[receipt-scan] storage upload failed (non-fatal):', msg)
      }
    }
  } catch (e) { console.error('[non-fatal]', e) }

  if (extractedLines.length === 0) {
    return NextResponse.json({
      extracted_lines: [],
      supplier_name: supplierName,
      invoice_date: invoiceDate,
      invoice_total_aud: invoiceTotal,
      line_count: 0,
    });
  }

  const { result, scanSource, scanId, bill_check, same_bill } = await matchAndCheckBill({ businessId: business_id, dataSource: (business.data_source ?? 'aria_pos') as 'square' | 'aria_pos', bill: readOut.bill });

  // Feature 8: optionally auto-update product cost prices from matched lines
  const cost_updates: Array<{ product_id: string; product_name: string; old_cost: number; new_cost: number; margin_pct: number | null }> = []
  if (updateCostsFlag) {
    for (const line of result as Array<{ matched_item: { id: string; name: string } | null; unit_price_aud: number | null; match_confidence: string }>) {
      if (!line.matched_item || line.unit_price_aud == null || line.match_confidence === 'none') continue
      const newCost = Number(line.unit_price_aud)
      if (!(newCost > 0)) continue
      const { data: prev, error: prevErr } = await supabaseAdmin.from('pos_products').select('price').eq('id', line.matched_item.id).maybeSingle()
      if (prevErr) console.error('[receipt-scan] price not read:', prevErr.message)
      const oldCost = (await resolveCostFor(supabaseAdmin, business_id, line.matched_item.id, null)).cost ?? 0
      const sellPrice = Number(prev?.price ?? 0)
      const marginPct = sellPrice > 0 ? Math.round(((sellPrice - newCost) / sellPrice) * 1000) / 10 : null
      noted(await supabaseAdmin.from('pos_products').update({ cost_price: newCost }).eq('id', line.matched_item.id), 'pos_products update')
      cost_updates.push({ product_id: line.matched_item.id, product_name: line.matched_item.name, old_cost: oldCost, new_cost: newCost, margin_pct: marginPct })
    }
  }
  const low_margin = cost_updates.filter(u => u.margin_pct !== null && u.margin_pct < 20)

  return NextResponse.json({
    extracted_lines: result,
    ...(scanId ? { scan_id: scanId } : {}),
    bill_check,
    ...(same_bill ? { same_bill } : {}),
    supplier_name: supplierName,
    invoice_date: invoiceDate,
    invoice_total_aud: invoiceTotal,
    line_count: result.length,
    scan_source: scanSource,
    cost_updates,
    low_margin_after_update: low_margin,
  });
}

export const POST = withErrorCapture('aria/receipt-scan', _POST)
