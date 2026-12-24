export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// All crons run on AEST schedule (UTC+10).
// Businesses are assumed to be in Australia.
// Phase 2: add timezone per business from businesses table.

import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { allRows, orStop } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server';
import { verifyCronAuth } from '@/lib/auth/cron';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { toAESTStart, toAESTEnd, addDaysYmd, todayAEST } from '@/lib/date-au';
import { runAgent } from '@/lib/agents/orchestrator';
import { generateInsight } from '@/lib/aria-insights';
import type { AgentType } from '@/lib/agents/types';
import { withErrorCapture } from '@/lib/api/with-error-capture'

type Params = { params: Promise<{ task: string }> };

const TASK_TO_AGENT: Record<string, AgentType | null> = {
  'reorder-daily': 'reorder',
  'pricing-daily': 'pricing',
  'schedule-weekly': 'schedule',
  'briefing-daily': null,
  'promo-cleanup': null,
};

async function _GET(req: Request, { params }: Params) {
  const { task } = await params;

  const denied = verifyCronAuth(req)
  if (denied) return denied

  if (!(task in TASK_TO_AGENT)) {
    return NextResponse.json({ error: `Unknown task: ${task}` }, { status: 400 });
  }

  const agentType = TASK_TO_AGENT[task];
  const supabase = supabaseAdmin;

  if (task === 'promo-cleanup') {
    const now = new Date().toISOString();
    const { data: expired, error } = await supabase
      .from('pos_promotions')
      .update({ active: false })
      .eq('active', true)
      .lt('ends_at', now)
      .select('id');
    const deactivated = expired?.length ?? 0;
    if (error) console.error('[promo-cleanup] update error:', error.message);
    return NextResponse.json({ task, deactivated });
  }

  if (task === 'briefing-daily') {
    const { data: bizList } = await supabase.from('businesses').select('id').eq('is_active', true).limit(1000);
    const businesses = bizList ?? [];
    let processed = 0;
    let errors = 0;

    for (const business of businesses) {
      try {
        // yesterday on the shop's own calendar
        const tz = await resolveBusinessTimezone(business.id);
        const yday = addDaysYmd(todayAEST(tz), -1);
        const from = toAESTStart(yday, tz);
        const to = toAESTEnd(yday, tz);

        const { data: sales } = await orStop(allRows(supabase
          .from('pos_sales')
          .select('total_amount, served_by, outlet_id')
          .eq('business_id', business.id)
          .eq('status', 'completed')
          .gte('created_at', from)
          .lte('created_at', to).order('id')));

        const revenue = (sales ?? []).reduce((s, r) => s + (r.total_amount ?? 0), 0);

        const { bullets } = await generateInsight({
          business_id: business.id,
          context: `daily_briefing date=${from.split('T')[0]} revenue=$${revenue.toFixed(0)} transactions=${sales?.length ?? 0}`,
          data: { revenue, transactions: sales?.length ?? 0 },
          maxBullets: 3,
          realtime: true,
        });

        try {
          await supabase.from('aria_briefings_cache').upsert({
            business_id: business.id,
            briefing_date: from.split('T')[0],
            bullets,
          }, { onConflict: 'business_id,briefing_date' });
        } catch { /* legacy table — non-fatal */ }

        processed++;
      } catch (err) {
        console.error('[briefing-daily] failed for', business.id, err);
        errors++;
      }
    }

    return NextResponse.json({ task, processed, errors });
  }

  if (!agentType) {
    return NextResponse.json({ task, skipped: true });
  }

  const { data: settings } = await supabase.from('agent_settings')
    .select('business_id')
    .eq('agent_type', agentType)
    .eq('enabled', true);

  let businessIds: string[];
  if (settings?.length) {
    businessIds = settings.map(s => s.business_id);
  } else {
    const { data: bizList } = await supabase.from('businesses').select('id').eq('is_active', true).limit(1000);
    businessIds = (bizList ?? []).map(b => b.id);
  }

  let processed = 0;
  let errors = 0;
  const results: Array<{ business_id: string; decisions: number; errors: number; timed_out?: boolean }> = [];

  for (const bid of businessIds) {
    const runStart = new Date().toISOString();
    try {
      const result = await Promise.race([
        // M13D phase 2 — a CRON, verified by verifyCronAuth above, so it passes the service-role
        // client. The orchestrator is called from both sides of the split and cannot choose for itself.
        runAgent(agentType, bid, supabaseAdmin),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Agent timeout after 55s')), 55_000)
        ),
      ]);
      results.push({ business_id: bid, decisions: result.decisions.length, errors: result.errors.length });
      processed++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const isTimeout = msg.includes('timeout');
      console.error(`[cron/${task}] ${isTimeout ? 'timed out' : 'failed'} for ${bid}:`, msg);
      await supabase.from('agent_runs').insert({
        business_id: bid,
        agent_type: agentType,
        started_at: runStart,
        completed_at: new Date().toISOString(),
        decisions_count: 0,
        errors: [{ message: msg }],
        triggered_by: 'cron',
      }).then(() => null);
      results.push({ business_id: bid, decisions: 0, errors: 1, timed_out: isTimeout });
      errors++;
    }
  }

  return NextResponse.json({ task, agent_type: agentType, processed, errors, results });
}

export const GET = withErrorCapture('cron/[task]', _GET)
