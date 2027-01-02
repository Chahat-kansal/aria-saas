export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

import { countedOrNone, GUESS_NOTE } from '@/lib/inventory/count-baseline'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { allRowsFor, allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { waitUntil } from '@vercel/functions';
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture';
import { z } from 'zod';
import { validateBody, zNumeric } from '@/lib/api/validate';

// M21 — a draft reorder for one supplier. lead_days is coerced by the handler (default 7);
// the handler keeps its own 'supplier_id required'.
const SupplierReorderBody = z.object({
  supplier_id: z.string().nullish(),
  lead_days: zNumeric.nullish(),
}).passthrough();

interface Product { id: string; name: string; stock_quantity: number | null; low_stock_threshold: number | null; supplier_id: string | null }
interface SaleItem { product_id: string; quantity: number | null }
interface DraftLine { product_id: string; product_name: string; current_stock: number; suggested_qty: number; estimated_cost_cents: number; cost_unknown: boolean; reason: string; never_counted: boolean }

async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, SupplierReorderBody);
  if ('error' in parsed) return parsed.error;
  const { supplier_id, lead_days } = parsed.data;
  if (!supplier_id) return NextResponse.json({ error: 'supplier_id required' }, { status: 400 });

  // FIX-SWEEP-A P13 (RULE 7) — every read's error is now checked: a failed read used to look like
  // "not found" / "no products" / "no sales" and produced an empty or wrong draft order. The supplier
  // read is also scoped to this business (it was keyed on id alone).
  const { data: supplier, error: supErr } = await supabase.from('pos_suppliers').select('id, name').eq('id', supplier_id).eq('business_id', bid).maybeSingle();
  if (supErr) return NextResponse.json({ error: supErr.message }, { status: 500 });
  if (!supplier) return NextResponse.json({ error: 'supplier not found' }, { status: 404 });

  const { data: products, error: prodErr } = await allRows(supabase.from('pos_products')
    .select('id, name, stock_quantity, low_stock_threshold, supplier_id')
    .eq('business_id', bid)
    .eq('supplier_id', supplier_id)
    .eq('track_stock', true).not('track_inventory', 'is', false).order('id'));
  if (prodErr) return NextResponse.json({ error: prodErr.message }, { status: 500 });

  const prods = (products ?? []) as Product[];

  // 30-day sales velocity per product
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const { data: sales, error: salesErr } = await allRowsFor(prods.map(p => p.id), some => supabase.from('pos_sale_items')
    .select('product_id, quantity, pos_sales!inner(business_id, created_at, status)')
    .eq('pos_sales.business_id', bid)
    .gte('pos_sales.created_at', since)
    .in('product_id', some).order('id'));
  // A failed velocity read would make every product look unsold → a draft of "stock low" guesses.
  if (salesErr) return NextResponse.json({ error: salesErr.message }, { status: 500 });

  const velocity: Record<string, number> = {};
  for (const r of (sales ?? []) as unknown as SaleItem[]) {
    velocity[r.product_id] = (velocity[r.product_id] ?? 0) + Number(r.quantity ?? 0);
  }

  const costs = await resolveCostBatch(supabase, bid, null, prods.map(p => p.id));
  const lead = Number(lead_days ?? 7);
  const cover = lead + 14; // lead + 2 weeks buffer
  const checked = await countedOrNone(supabaseAdmin, bid, null, prods.map(p => p.id)); // INV-STOCK-BASELINE
  const draft: DraftLine[] = prods.map(p => {
    const sold30 = velocity[p.id] ?? 0;
    const daily = sold30 / 30;
    const need = Math.ceil(daily * cover);
    const current = Number(p.stock_quantity ?? 0);
    const suggested = Math.max(0, need - current);
    if (suggested === 0) return null;
    return {
      product_id: p.id,
      product_name: p.name,
      current_stock: current,
      suggested_qty: suggested,
      estimated_cost_cents: Math.round(suggested * (costs.get(p.id)?.cost ?? 0) * 100),
      cost_unknown: costs.get(p.id)?.cost == null,
      never_counted: !checked.has(p.id),
      reason: (daily > 0 ? `${daily.toFixed(1)}/day sold · cover ${cover}d` : 'stock low') + (checked.has(p.id) ? '' : ` · ${GUESS_NOTE}`),
    };
  }).filter((l): l is DraftLine => l !== null);

  const totalCents = draft.reduce((a, l) => a + l.estimated_cost_cents, 0);

  let aiNote = '';
  let inputTokens = 0, outputTokens = 0, success = false;
  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 });
    const res = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 200,
      temperature: 0.2,
      system: 'You are a smart reorder advisor. One short sentence summarising this draft purchase order. No preamble.',
      messages: [{ role: 'user', content: `Supplier: ${supplier.name}\nLead: ${lead} days, cover ${cover} days\nLines:\n${JSON.stringify(draft.slice(0, 10))}\nTotal: A$${(totalCents / 100).toFixed(2)}${draft.some(l => l.cost_unknown) ? `, leaving out ${draft.filter(l => l.cost_unknown).length} lines with no cost on file` : ''}` }],
    });
    aiNote = res.content.filter((b: { type: string; text?: string }) => b.type === 'text').map((b: { type: string; text?: string }) => b.text ?? '').join('').trim();
    inputTokens = res.usage.input_tokens;
    outputTokens = res.usage.output_tokens;
    success = true;
  } catch (e) { console.error('[supplier-reorder] AI failed:', (e as Error).message); }

  waitUntil((async () => {
    try {
      const { error: logErr } = await supabaseAdmin.from('aria_ai_calls').insert({
        business_id: bid, agent_key: 'supplier_reorder', provider: 'anthropic',
        model_id: 'claude-haiku-4-5-20251001', role: 'reorder',
        input_tokens: inputTokens, output_tokens: outputTokens, success,
      });
      // RULE 11 — an unlogged model call is invisible to the cost ledger; say so.
      if (logErr) console.error('[supplier-reorder] aria_ai_calls row NOT written:', logErr.message);
    } catch (e) { console.error('[non-fatal]', e) }
  })());

  return NextResponse.json({ supplier: { id: supplier.id, name: supplier.name }, draft, total_cents: totalCents, ai_note: aiNote });
}

export const POST = withBusinessContext('aria/supplier-reorder', _POST);
