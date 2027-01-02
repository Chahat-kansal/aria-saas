export const dynamic = 'force-dynamic';
export const maxDuration = 60;

import { mayWrite, releaseWrites } from '@/lib/decisions/write-claims'
import { agentCard } from '@/lib/pos/agent-executor'
import { storedWeekStops } from '@/lib/staff/roster-check-load'
import { CLOSED, orderClosed } from '@/lib/suppliers/cutoff'
import { waitUntil } from '@vercel/functions'
import { learnFromAnswer } from '@/lib/aria/feedback/settled-rules'
import { costWords } from '@/lib/pricing/cost-words';
import { resolveCostBatch } from '@/lib/inventory/resolve-cost';
import { must } from '@/lib/db/saved'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone';
import { publishStoredWeek } from '@/lib/staff/roster-store';
import { approveLinkedDraft, supplierIdForDb } from '@/lib/agents/reorder-draft'
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { mergeSwitch } from '@/lib/agents/switch';
import { runAgent } from '@/lib/agents/orchestrator';
import Anthropic from '@anthropic-ai/sdk';
import type { AgentType } from '@/lib/agents/types';
import { track } from '@/lib/analytics';
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zId, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ status: z.string().optional() }).passthrough()

// M21 — an agent action (run_now / approve / reject / snooze / edit_decision / update_settings).
// The handler keeps its own messages; settings and decision_data are stored as sent.
const AgentActionBody = z.object({
  action: z.string().nullish(),
  decision_id: zId.nullish(),
  snooze_days: zNumeric.nullish(),
  reason: z.unknown(),
  even: z.string().nullish(), // M11P2
  decision_data: z.unknown(),
  enabled: z.unknown(),
  auto_approve_below_cents: z.unknown(),
  config: z.unknown(),
}).passthrough()

type Params = { params: Promise<{ type: string }> };
type Supa = ReturnType<typeof createServerSupabaseClient>;

const VALID_TYPES: AgentType[] = ['reorder', 'pricing', 'schedule'];
const RUN_RATE_CACHE = new Map<string, number>();

async function getBid(supabase: Supa, userId: string) {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function executeReorderApproval(supabase: Supa, bid: string, dec: Record<string, unknown>): Promise<{ success: boolean; error?: string }> {
  // Create a real pos_purchase_orders entry from the agent decision
  const poData = dec.decision_data as { draft_id?: string | null; supplier_id?: string | null; supplier_name?: string; supplier_email?: string | null; lines?: Array<{ product_id: string; product_name: string; qty: number; unit_cost: number; total: number }>; total_cost?: number };
  const poLines = Array.isArray(poData?.lines) ? poData.lines : [];
  const poTotal = Number(poData?.total_cost ?? 0);

  const { data: newPO, error: poErr } = await supabase.from('pos_purchase_orders').insert({
    business_id: bid,
    supplier_id: supplierIdForDb(poData?.supplier_id),
    status: 'draft',
    subtotal: poTotal,
    total: poTotal,
    created_by: 'Aria Agent',
    source: 'agent',
    notes: poData?.supplier_name ? `Aria reorder agent — ${poData.supplier_name}` : 'Aria reorder agent',
  }).select().single();

  // BROKEN-WRITES-1 (B2) — a purchase order that was not saved is not an approval, and must not be emailed.
  if (poErr || !newPO) {
    console.error('[reorder/approve] purchase order insert failed:', poErr?.message);
    return { success: false, error: poErr?.message ?? 'purchase order was not saved' };
  }

  if (poLines.length > 0) {
    const { error: linesErr } = await supabase.from('pos_purchase_order_items').insert(
      poLines.map(l => ({
        order_id: newPO.id,
        product_id: l.product_id,
        product_name: l.product_name,
        quantity_ordered: l.qty,
        quantity_received: 0,
        unit_cost: l.unit_cost,
        line_total: l.qty * l.unit_cost,
      }))
    );
    if (linesErr) {
      console.error('[reorder/approve] purchase order lines insert failed:', linesErr.message);
      return { success: false, error: 'The order was created but its lines were not saved: ' + linesErr.message };
    }
  }

  await approveLinkedDraft(supabase, bid, poData?.draft_id);

  const resendKey = process.env.RESEND_API_KEY;

  if (resendKey && poData?.supplier_email) {
    try {
      const lineRows = poLines.map(l => {
        const unitCost = Number(l.unit_cost ?? 0);
        const lineTotal = Number(l.total ?? 0);
        return `<tr><td style="padding:6px 12px">${l.product_name ?? '—'}</td><td style="padding:6px 12px;text-align:center">${l.qty ?? 0}</td><td style="padding:6px 12px;text-align:right">A$${unitCost.toFixed(2)}</td><td style="padding:6px 12px;text-align:right">A$${lineTotal.toFixed(2)}</td></tr>`;
      }).join('');
      const { data: biz } = await supabase.from('businesses').select('name').eq('id', bid).single();
      const html = `<h2>Purchase Order from ${biz?.name ?? 'Aria POS'}</h2><table border="1" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%"><tr><th style="padding:8px 12px">Product</th><th style="padding:8px 12px">Qty</th><th style="padding:8px 12px">Unit</th><th style="padding:8px 12px">Total</th></tr>${lineRows}<tr><td colspan="3" style="padding:8px 12px;text-align:right;font-weight:bold">Total</td><td style="padding:8px 12px;text-align:right;font-weight:bold">A$${poTotal.toFixed(2)}</td></tr></table><p>Required by: ${new Date(Date.now() + 7 * 86400000).toLocaleDateString('en-AU')}</p><p>Reply to confirm receipt of this order.</p>`;
      const mailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: 'orders@ariaos.site', to: poData.supplier_email, subject: `Purchase Order from ${biz?.name ?? 'Aria POS'}`, html }),
      }).catch(e => { console.warn('[reorder/approve] email fetch failed (non-fatal):', (e as Error).message); return null });
      if (mailRes && !mailRes.ok) console.error('[reorder/approve] supplier email refused: HTTP', mailRes.status);
      if (mailRes?.ok) try { track('po_email_sent', { supplier_name: poData.supplier_name, line_count: poLines.length, total_cents: Math.round(poTotal * 100) }); } catch { /* analytics is optional */ }
    } catch (e) {
      console.warn('[reorder/approve] email exception (non-fatal):', (e as Error).message);
    }
  } else if (!poData?.supplier_email) {
    console.info('[reorder/approve] no supplier email — skipping email');
  }

  return { success: true };
}

async function executePricingApproval(supabase: Supa, bid: string, dec: Record<string, unknown>): Promise<{ success: boolean; error?: string }> {
  const data = dec.decision_data as { product_id: string; suggested_price: number; current_price?: number };
  const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];
  const { error } = await supabase.from('pos_future_prices').insert({
    business_id: bid,
    product_id: data.product_id,
    new_price: data.suggested_price,
    effective_date: tomorrow,
    current_price: data.current_price ?? null,
    applied: false,
  });
  if (error) {
    console.error('[pricing/approve] pos_future_prices insert failed:', error.message);
    return { success: false, error: error.message };
  }
  try { track('price_change_scheduled', { product_id: data.product_id, suggested_price: data.suggested_price, effective_date: tomorrow }); } catch { /* analytics is optional */ }
  return { success: true };
}

async function executeScheduleApproval(supabase: Supa, bid: string, dec: Record<string, unknown>): Promise<{ success: boolean; error?: string }> {
  const data = dec.decision_data as { outlet_id: string; outlet_name: string; week_start: string; total_hours: number; total_cost_cents: number };
  // ROSTER-ONE — nobody is emailed about a roster that was not published or that they could not open.
  // MB12 — the owner's own roster stops hold here too.
  const stops = await storedWeekStops(bid, data.week_start, data.outlet_id, await resolveBusinessTimezone(bid));
  if (stops.length) return { success: false, error: 'Not published, because of your own roster rules. ' + stops.join(' ') };
  const done = await publishStoredWeek(supabase, bid, data.week_start, data.outlet_id, await resolveBusinessTimezone(bid));
  if (!done.ok) return { success: false, error: done.error };

  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    try {
      const { data: staffList } = await supabase.from('pos_staff').select('name,email').eq('business_id', bid).eq('is_active', true).not('email', 'is', null);
      const { data: biz } = await supabase.from('businesses').select('name').eq('id', bid).single();
      for (const staff of (staffList ?? []) as Array<{ name: string; email: string }>) {
        if (!staff.email) continue;
        const html = `<h2>Your roster for week of ${data.week_start}</h2><p>Hi ${staff.name},</p><p>Your roster for the week starting <strong>${data.week_start}</strong> has been published for ${data.outlet_name}.</p><p>Log in to Aria to see your shifts: <a href="https://ariaos.site/pos">ariaos.site/pos</a></p><p>Contact ${biz?.name ?? 'the manager'} to swap shifts.</p>`;
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: 'roster@ariaos.site', to: staff.email, subject: `Your roster for week of ${data.week_start} — ${biz?.name ?? ''}`, html }),
        }).catch(e => console.warn('[schedule/approve] staff email failed (non-fatal):', (e as Error).message));
      }
      try { track('roster_published', { week_start: data.week_start, total_hours: data.total_hours, total_cost_cents: data.total_cost_cents }); } catch { /* analytics is optional */ }
    } catch (e) {
      console.warn('[schedule/approve] email block exception (non-fatal):', (e as Error).message);
    }
  }
  return { success: true };
}

async function _GET(req: Request, { params }: Params) {
  const reqId = Math.random().toString(36).slice(2, 10);
  try {
    const { type } = await params;
    const supabase = createServerSupabaseClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const bid = await getBid(supabase, user.id);
    if (!bid) return NextResponse.json({ decisions: [] });

    const qp = validateQuery(req, RouteQuery)
    if ('error' in qp) return qp.error
    const searchParams = qp.params
    const status = searchParams.get('status') ?? 'pending';

    let q = supabase.from('agent_decisions')
      .select('*')
      .eq('business_id', bid)
      .order('created_at', { ascending: false })
      .limit(50);

    if (type !== 'all') q = q.eq('agent_type', type);
    if (status !== 'all') q = q.eq('status', status);

    const { data: decisions } = await q;
    const { data: lastRun } = await supabase.from('agent_runs')
      .select('started_at,completed_at,decisions_count,errors')
      .eq('business_id', bid).eq('agent_type', type)
      .order('started_at', { ascending: false }).limit(1).maybeSingle();
    const { data: settings } = await supabase.from('agent_settings')
      .select('enabled,auto_approve_below_cents,config')
      .eq('business_id', bid).eq('agent_type', type).maybeSingle();

    let roster = null;
    if (type === 'schedule') {
      const { data: rosterRows } = await supabase.from('pos_rosters')
        .select('outlet_id,week_start,shifts,total_hours,total_cost_cents,published')
        .eq('business_id', bid).order('week_start', { ascending: false }).limit(5);
      roster = rosterRows;
    }

    // A price waiting for a yes says, before the press, when it is below cost or when there is no real cost to compare with.
    let listed = decisions ?? [];
    if (type === 'pricing' && listed.length) {
      const about = (x: { decision_data?: unknown }) => (x.decision_data ?? {}) as { product_id?: string; suggested_price?: number };
      const costs = await resolveCostBatch(supabase, bid, null, [...new Set(listed.map(x => about(x).product_id).filter((v): v is string => !!v))]);
      listed = listed.map(x => ({ ...x, cost_words: costWords(Number(about(x).suggested_price), costs.get(String(about(x).product_id))) }));
    }
    return NextResponse.json({ decisions: listed, last_run: lastRun, settings, roster });
  } catch (err) {
    const e = err as Error;
    console.error(`[agents/GET] ${reqId} unhandled:`, { message: e?.message, name: e?.name, stack: e?.stack });
    return NextResponse.json({ error: 'internal_error', message: e?.message ?? 'unknown', request_id: reqId }, { status: 500 });
  }
}

async function _POST(req: Request, { params }: Params, { supabase, userId, businessId: bid }: BusinessContext) {
  const reqId = Math.random().toString(36).slice(2, 10);
  try {
    const { type } = await params;

    const parsed = await validateOptionalBody(req, AgentActionBody);
    if ('error' in parsed) return parsed.error;
    const body = parsed.data;
    const { action, decision_id, snooze_days } = body;

    if (action === 'health') {
      const checks: Record<string, unknown> = {};
      try {
        const { data } = await supabase.from('agent_decisions').select('id').limit(1);
        checks.supabase = Array.isArray(data);
      } catch (e) { checks.supabase = (e as Error).message; }
      try {
        checks.anthropic_client = !!new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY ?? 'test' });
      } catch (e) { checks.anthropic_client = (e as Error).message; }
      try {
        const reactEmail = await import('@react-email/components');
        checks.react_email = !!(reactEmail as Record<string, unknown>).Html;
      } catch (e) { checks.react_email = (e as Error).message; }
      checks.resend_key_set = !!process.env.RESEND_API_KEY;
      checks.anthropic_key_set = !!process.env.ANTHROPIC_API_KEY;
      checks.request_id = reqId;
      return NextResponse.json({ ok: true, checks });
    }

    if (action === 'run_now') {
      if (!VALID_TYPES.includes(type as AgentType)) {
        return NextResponse.json({ error: 'Invalid agent type' }, { status: 400 });
      }
      const rateKey = `${bid}:${type}`;
      const last = RUN_RATE_CACHE.get(rateKey) ?? 0;
      if (Date.now() - last < 60000) {
        return NextResponse.json({ error: 'Rate limited — wait 1 minute between runs' }, { status: 429 });
      }
      RUN_RATE_CACHE.set(rateKey, Date.now());

      try { track('agent_run_started', { agent_type: type, manual: true }); } catch { /* analytics is optional */ }
      try {
        const result = await Promise.race([
          // M13D phase 2 — a USER-FACING route. It passes its OWN session client, so RLS applies
          // exactly as it did before this sprint and the owner sees only their own business.
          runAgent(type as AgentType, bid, supabase),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 55_000)),
        ]);
        try { track('agent_run_completed', { agent_type: type, decisions: result.decisions.length, duration_ms: result.duration_ms, errors_count: result.errors.length }); } catch { /* analytics is optional */ }
        return NextResponse.json({ decisions: result.decisions, errors: result.errors.map(e => e.message), duration_ms: result.duration_ms });
      } catch (runErr) {
        const e = runErr as Error;
        console.error(`[agents/${type}/run_now] ${reqId} agent failed:`, { message: e?.message, name: e?.name, stack: e?.stack });
        return NextResponse.json({
          error: e?.message ?? 'agent_failed',
          error_name: e?.name,
          error_stack: e?.stack?.split('\n').slice(0, 6).join(' | '),
          request_id: reqId,
        }, { status: 500 });
      }
    }

    if (action === 'approve') {
      const decisionId = decision_id as string;
      if (!decisionId) return NextResponse.json({ error: 'missing_decision_id' }, { status: 400 });

      const { data: dec, error: fetchErr } = await supabase
        .from('agent_decisions')
        .select('*')
        .eq('id', decisionId)
        .eq('business_id', bid)
        .single();
      if (fetchErr || !dec) {
        console.error(`[agents/approve] ${reqId} decision not found:`, fetchErr?.message);
        return NextResponse.json({ error: 'decision_not_found' }, { status: 404 });
      }

      // C-D7 — a yes after the supplier's order day would be an order nobody takes.
      if (orderClosed(dec)) return NextResponse.json({ success: false, error: CLOSED }, { status: 409 });

      if (dec.status === 'approved' && dec.executed_at) return NextResponse.json({ success: false, error: 'This was already approved and done.' }, { status: 409 });
      // M11P2 — another card changed the same price, order or roster week first: say so, and ask.
      const card = agentCard(dec, (dec.decision_data ?? {}) as Record<string, unknown>), may = await mayWrite(bid, card, dec.decision_data, body.even as string | null | undefined);
      if (!may.ok) return NextResponse.json({ success: false, already: true, error: may.says, even: may.even }, { status: 409 });

      let executionResult: { success: boolean; error?: string } = { success: false, error: 'unknown_agent_type' };
      try {
        if (dec.agent_type === 'reorder') {
          executionResult = await executeReorderApproval(supabase, bid, dec as Record<string, unknown>);
        } else if (dec.agent_type === 'pricing') {
          executionResult = await executePricingApproval(supabase, bid, dec as Record<string, unknown>);
        } else if (dec.agent_type === 'schedule') {
          executionResult = await executeScheduleApproval(supabase, bid, dec as Record<string, unknown>);
        }
      } catch (execErr) {
        const e = execErr as Error;
        console.error(`[agents/approve] ${reqId} execution threw:`, { message: e?.message, name: e?.name, stack: e?.stack });
        executionResult = { success: false, error: e?.message ?? 'execution_failed' };
      }

      if (!executionResult.success) await releaseWrites(bid, card.ref);
      await supabase.from('agent_decisions').update({
        status: executionResult.success ? 'approved' : 'failed',
        reviewed_by: userId,
        reviewed_at: new Date().toISOString(),
        executed_at: executionResult.success ? new Date().toISOString() : null,
      }).eq('id', decisionId);

      waitUntil(learnFromAnswer(bid)) // M87
      try { track('agent_decision_approved', { agent_type: dec.agent_type, projected_impact_cents: (dec as Record<string, unknown>).projected_impact_cents }); } catch { /* analytics is optional */ }
      return NextResponse.json({ success: executionResult.success, message: executionResult.success ? `${dec.agent_type} decision approved` : undefined, error: executionResult.error });
    }

    if (action === 'reject') {
      await supabase.from('agent_decisions').update({ status: 'rejected', reviewed_by: userId, reviewed_at: new Date().toISOString() }).eq('id', decision_id as string).eq('business_id', bid);
      const { data: dec } = await supabase.from('agent_decisions').select('agent_type').eq('id', decision_id as string).single();
      waitUntil(learnFromAnswer(bid)) // M87
      try { track('agent_decision_rejected', { agent_type: dec?.agent_type, reason: body.reason }); } catch { /* analytics is optional */ }
      return NextResponse.json({ ok: true });
    }

    if (action === 'snooze') {
      const days = (snooze_days as number) ?? 7;
      const newExpiry = new Date(Date.now() + days * 86400000).toISOString();
      await supabase.from('agent_decisions').update({ status: 'snoozed', expires_at: newExpiry }).eq('id', decision_id as string).eq('business_id', bid);
      const { data: dec } = await supabase.from('agent_decisions').select('agent_type').eq('id', decision_id as string).single();
      try { track('agent_decision_snoozed', { agent_type: dec?.agent_type, days }); } catch { /* analytics is optional */ }
      return NextResponse.json({ ok: true });
    }

    if (action === 'edit_decision') {
      const decisionId = decision_id as string;
      if (!decisionId || !body.decision_data) return NextResponse.json({ error: 'missing_params' }, { status: 400 });
      must(await supabase.from('agent_decisions')
        .update({ decision_data: body.decision_data })
        .eq('id', decisionId)
        .eq('business_id', bid), 'agent_decisions update');
      return NextResponse.json({ ok: true });
    }

    if (action === 'update_settings') {
      const { enabled, auto_approve_below_cents, config } = body;
      const { data: existing, error: readErr } = await supabase.from('agent_settings').select('config').eq('business_id', bid).eq('agent_type', type).limit(1).maybeSingle();
      if (readErr) return NextResponse.json({ error: 'Your settings could not be read, so nothing was saved. Try again.' }, { status: 500 });
      // MS-OFF-SWITCH — on or off goes in both places (lib/agents/switch.ts), and what is not sent is kept.
      const { error: saveErr } = await supabase.from('agent_settings').upsert({
        business_id: bid, agent_type: type,
        ...mergeSwitch(existing, { enabled, config }), auto_approve_below_cents,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'business_id,agent_type' });
      if (saveErr) return NextResponse.json({ error: saveErr.message }, { status: 500 });
      try { track('agent_settings_changed', { agent_type: type, setting: 'bulk', value: enabled }); } catch { /* analytics is optional */ }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    const e = err as Error;
    console.error(`[agents/POST] ${reqId} unhandled:`, e);
    return NextResponse.json({
      error: 'internal_error',
      message: e?.message ?? 'unknown',
      error_name: e?.name,
      error_stack: e?.stack?.split('\n').slice(0, 8).join(' | '),
      request_id: reqId,
    }, { status: 500 });
  }
}

export const GET = withErrorCapture('pos/agents/[type]', _GET)
export const POST = withBusinessContext('pos/agents/[type]', _POST)
