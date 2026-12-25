export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { waitUntil } from '@vercel/functions';
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture';
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { classifySale } from '@/lib/pos/revenue'
import { hourOfDayAEST } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'

// M21 — which shift report to analyse. The handler keeps its own messages.
const ShiftAnalysisBody = z.object({
  report_id: z.string().nullish(),
}).passthrough()

interface Sale { total_amount: number | null; created_at: string; status: string | null }

async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, ShiftAnalysisBody);
  if ('error' in parsed) return parsed.error;
  const { report_id } = parsed.data;
  if (!report_id) return NextResponse.json({ error: 'report_id required' }, { status: 400 });

  // FIX-SWEEP-A P13 (RULE 7) — a failed read is a 500, not "not found".
  const { data: report, error: repErr } = await supabase.from('pos_shift_reports')
    .select('*').eq('id', report_id).eq('business_id', bid).maybeSingle();
  if (repErr) return NextResponse.json({ error: repErr.message }, { status: 500 });
  if (!report) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  // Hourly breakdown of revenue within the shift
  const { data: sales, error: salesErr } = await allRows(supabase.from('pos_sales')
    .select('total_amount, created_at, status')
    .eq('business_id', bid)
    .gte('created_at', report.shift_start)
    .lte('created_at', report.shift_end).order('id'));
  // FIX-SWEEP-A P13 — a failed read used to hand the model an empty hourly breakdown to analyse.
  if (salesErr) return NextResponse.json({ error: salesErr.message }, { status: 500 });

  // FIX-SWEEP-A P13 (RULE 6) — completed sales only, via the revenue rail (was `!== 'voided'`, which
  // counted drafts and open tabs). Hours are the VENUE's clock hours (were UTC hours, presented to the
  // model as if local — a 9 am Melbourne rush showed as "22").
  const tz = await resolveBusinessTimezone(bid);
  const validSales = ((sales ?? []) as Sale[]).filter(s => classifySale(s.status) === 'gross');
  const hourly: Record<string, number> = {};
  for (const s of validSales) {
    const h = String(hourOfDayAEST(s.created_at, tz)).padStart(2, '0');
    hourly[h] = (hourly[h] ?? 0) + Math.max(0, Number(s.total_amount ?? 0));
  }

  const staffCount = (report.staff_on_shift as Array<{ name: string; hours: number | null }> ?? []).length;
  const totalHours = (report.staff_on_shift as Array<{ name: string; hours: number | null }> ?? []).reduce((a, s) => a + Number(s.hours ?? 0), 0);

  let analysis = '';
  let inputTokens = 0, outputTokens = 0, success = false;
  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 });
    const res = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 500,
      temperature: 0.3,
      system: 'You are a labour productivity analyst for an Australian small business. Identify overstaffed/understaffed windows, peak revenue gaps, and one specific action. Plain prose, max 4 short sentences.',
      messages: [{ role: 'user', content: `Shift ${report.shift_start} → ${report.shift_end}\nStaff on shift: ${staffCount} (${totalHours.toFixed(1)} hrs)\nRevenue: A$${Number(report.total_revenue ?? 0).toFixed(2)}\nTransactions: ${report.total_transactions}\nHourly revenue breakdown: ${JSON.stringify(hourly)}\nTop products: ${JSON.stringify(report.top_products)}\n\nAnalyse this shift's labour efficiency.` }],
    });
    analysis = res.content.filter((b: { type: string; text?: string }) => b.type === 'text').map((b: { type: string; text?: string }) => b.text ?? '').join('').trim();
    inputTokens = res.usage.input_tokens;
    outputTokens = res.usage.output_tokens;
    success = true;
  } catch (e) { console.error('[shift-analysis] AI failed:', (e as Error).message); }

  waitUntil((async () => {
    try {
      const { error: logErr } = await supabaseAdmin.from('aria_ai_calls').insert({
        business_id: bid, agent_key: 'shift_analysis', provider: 'anthropic',
        model_id: 'claude-haiku-4-5-20251001', role: 'analysis',
        input_tokens: inputTokens, output_tokens: outputTokens, success,
      });
      // FIX-SWEEP-A P13 — RULE 11: an unlogged model call is invisible to the cost ledger.
      if (logErr) console.error('[shift-analysis] aria_ai_calls row NOT written:', logErr.message);
    } catch (e) { console.error('[non-fatal]', e) }
  })());

  return NextResponse.json({ analysis, hourly_revenue: hourly, staff_count: staffCount, total_hours: totalHours });
}

export const POST = withBusinessContext('aria/shift-analysis', _POST);
