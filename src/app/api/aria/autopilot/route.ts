export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { allRows } from '@/lib/pos/read-all'
import { isStockTracked } from '@/lib/products/availability'
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { parseLLMJsonOr } from '@/lib/ai-json';
import { NextResponse } from "next/server";
import { checkRateLimit } from '@/lib/rate-limit';
import Anthropic from "@anthropic-ai/sdk";
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { trackAICall } from '@/lib/aria/ai-telemetry'
import { CANONICAL_COLS } from '@/lib/aria/schema-registry'
import { getBusinessContext, hasEnoughData } from '@/lib/aria/get-business-context'
import { getSystemPrompt } from '@/lib/aria/get-system-prompt'
import { writeAriaOutcome } from '@/lib/aria/write-outcome'
import { readOutcomeFields } from '@/lib/aria/autopilot-outcome'
import { EMAIL_REPLY_KIND, sendApprovedReply } from '@/lib/aria/proactive/email-handover'
import { executeApprovedConnectorCall } from '@/lib/connectors/broker'
import { REWARD_WINDOW_KIND, runApprovedRewardWindow } from '@/lib/loyalty/reward-calendar-store'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional(), status: z.string().optional() }).passthrough()

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from("user_active_business").select("business_id").eq("user_id", userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from("businesses").select("id,name,industry").eq("user_id", userId).eq("is_active", true).order("created_at", { ascending: true }).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ actions: [] });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const status = searchParams.get("status") ?? "pending";

  const now = new Date().toISOString()
  const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString()

  let q = supabase
    .from("aria_autopilot_actions")
    .select("*")
    .eq("business_id", bid)
    .eq("status", status)
    .order("created_at", { ascending: false })

  if (status === "pending") {
    // Only surface actions that haven't expired, newest first, at most 3
    q = q
      .or('expires_at.is.null,expires_at.gt.' + now)
      .gte('created_at', threeDaysAgo)
      .limit(3)
  } else {
    q = q.limit(50)
  }

  const { data, error } = await q
  if (error?.code === "42P01") return NextResponse.json({ actions: [] });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ actions: data ?? [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rl = await checkRateLimit('ai', user.id);
  if (!rl.ok) return NextResponse.json({ error: 'Rate limit exceeded. Try again later.' }, { status: 429 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: "No business" }, { status: 400 });

  const { data: biz } = await supabase.from("businesses").select("name,industry").eq("id", bid).maybeSingle();

  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString();
  const [{ data: sales }, { data: products }, { data: customers }] = await Promise.all([
    allRows(supabase.from("pos_sales").select("total_amount,created_at,payment_method").eq("business_id", bid).gte("created_at", thirtyDaysAgo).order("created_at", { ascending: false }).order('id')),
    supabase.from("pos_products").select("id,name,price,stock_quantity,track_stock,track_inventory").eq("business_id", bid).eq("is_active", true).limit(100),
    supabase.from("pos_customers").select(`id,name,last_visit,${CANONICAL_COLS.CUSTOMER_SPEND}`).eq("business_id", bid).order("last_visit", { ascending: true }).limit(50),
  ]);

  const totalRevenue = (sales ?? []).reduce((s: number, r: {total_amount?: number}) => s + Number(r.total_amount ?? 0), 0);
  const lowStock = (products ?? []).filter(p => isStockTracked(p) && (p.stock_quantity ?? 0) < 5);
  const winbackCustomers = (customers ?? []).filter(c => {
    if (!c.last_visit) return true;
    return (Date.now() - new Date(c.last_visit).getTime()) > 30 * 86400000;
  });

  const context = `
Business: ${biz?.name} (${biz?.industry ?? "retail"})
30-day revenue: A$${totalRevenue.toFixed(2)} from ${(sales ?? []).length} transactions
Low stock items (${lowStock.length}): ${lowStock.slice(0, 5).map(p => p.name).join(", ")}
Customers needing winback (${winbackCustomers.length}): ${winbackCustomers.slice(0, 5).map(c => c.name).join(", ")}
`;

  const systemPrompt = `You are Aria, the AI business manager. Analyse this business data and generate specific, actionable recommendations for the owner to approve.

Categories: INVENTORY, STAFFING, CUSTOMERS, PROMOTIONS, SOCIAL, FINANCE
Priorities: urgent (needs action today), important (this week), routine (anytime)

TONE RULES — MANDATORY:
- Titles must be calm and direct. Never start a title with "URGENT:", "CRITICAL:", "ACTIVATE", or "IMMEDIATELY".
- Do NOT include "ACTIVATE NOW", "do this now", "immediately", "you committed to", "remains undone", or age-based guilt language anywhere.
- Good title: "Reorder Corona Extra — 2 units left". Bad title: "URGENT: ACTIVATE reorder NOW".
- Good description: "At current velocity you will sell out in 2 days." Bad: "You committed to reordering this last week and it remains undone."

Return a JSON array of actions:
[{
  "category": "INVENTORY",
  "priority": "urgent",
  "title": "Reorder Corona Extra — only 2 left",
  "description": "Corona Extra has sold 45 units this month but only 2 remain in stock. At current velocity you will sell out in 2 days.",
  "action_data": {"product_id": "...", "reorder_qty": 24},
  "estimated_impact": "Prevent A$340 in lost sales this weekend"
}]

Generate 5-10 realistic, specific actions based on the data provided. Return ONLY the JSON array.`;

  let actions: unknown[] = [];
  try {
    const resp = await trackAICall({ route: 'aria/autopilot', model: 'claude-sonnet-4-6', businessId: undefined, purpose: 'autopilot-analysis' }, () => anthropic.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 3000,
      messages: [{ role: "user", content: `Analyse this business and generate action recommendations:\n${context}` }],
      system: systemPrompt,
    }));
    const text = ((resp.content[0] as { type: string; text: string }).text ?? "").trim();
    actions = parseLLMJsonOr<any[]>(text, [], 'autopilot', 'array');
  } catch {
    actions = [
      { category: "INVENTORY", priority: "routine", title: "Review low stock items", description: `${lowStock.length} products are running low on stock.`, action_data: {}, estimated_impact: "Prevent stockouts" },
      { category: "CUSTOMERS", priority: "important", title: "Winback campaign", description: `${winbackCustomers.length} customers haven't visited in 30+ days.`, action_data: {}, estimated_impact: "Recover lost revenue" },
    ];
  }

  if (actions.length > 0) {
    const VALID_PRIORITIES = new Set(['urgent', 'important', 'routine'])
    // AUTOPILOT-FIX-1 PART 3: every autopilot action expires in 48h so stale/false alerts cannot
    // persist as pending forever (and re-poison the council, which reads pending actions as context).
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString()
    const rows = (actions as Array<{category?: string; priority?: string; title?: string; description?: string; action_data?: unknown; estimated_impact?: string}>).map(a => {
      const rawP = a.priority ?? ''
      const priority = rawP === 'high' ? 'urgent' : rawP === 'medium' ? 'important' : VALID_PRIORITIES.has(rawP) ? rawP : 'routine'
      return {
        business_id: bid,
        category: a.category ?? "GENERAL",
        priority,
        title: a.title ?? "Action",
        description: a.description ?? "",
        action_data: a.action_data ?? {},
        estimated_impact: a.estimated_impact ?? null,
        status: "pending",
        expires_at: expiresAt,
      }
    });
    await supabase.from("aria_autopilot_actions").insert(rows);
  }

  return NextResponse.json({ actions, count: actions.length });
}

async function _PATCH(req: Request, _context: unknown, { supabase, businessId: bid, userId }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const patchBody = await req.json().catch(() => ({ status: "approved" }));
  const { status } = patchBody;
  const update: Record<string, unknown> = { status };
  // LIVE-REPAIR-2 — the "Save outcome" form sends outcome_note / outcome_revenue_cents. They were
  // never read here, so nothing was saved. Absent fields are left untouched; see the helper.
  const outcome = readOutcomeFields(patchBody);
  if (!outcome.ok) return NextResponse.json({ error: outcome.error }, { status: 400 });
  Object.assign(update, outcome.fields);
  if (status === "approved") update.approved_at = new Date().toISOString();
  if (status === "executed") update.executed_at = new Date().toISOString();

  // PARITY-11 P2 — a CONNECTOR proposal (send an email, add an event, draft an invoice…) approved from
  // this list is carried out by the connector broker, exactly as from the owner app's Decisions. It can
  // only be approved while pending (no double-send), and it can never be marked 'executed' by hand —
  // that would record something as done that Aria never did. Every other kind: unchanged.
  if (status === "approved" || status === "executed") {
    const { data: target, error: tErr } = await supabase.from("aria_autopilot_actions").select("kind, status").eq("id", id).eq("business_id", bid).maybeSingle();
    if (tErr) return NextResponse.json({ error: tErr.message }, { status: 500 });
    const kind = (target as { kind?: string } | null)?.kind;
    if (kind === "connector_write" || kind === "connector_read") {
      if (status === "executed") return NextResponse.json({ error: "Approve it instead — Aria carries it out and records the result." }, { status: 409 });
      const { data: flipped, error: fErr } = await supabase.from("aria_autopilot_actions").update(update).eq("id", id).eq("business_id", bid).eq("status", "pending").select().maybeSingle();
      if (fErr) return NextResponse.json({ error: fErr.message }, { status: 500 });
      if (!flipped) return NextResponse.json({ error: "not_waiting" }, { status: 409 });
      const r = await executeApprovedConnectorCall(bid, id, userId ?? null).catch((e: Error) => { console.error('[autopilot] connector execute failed:', e.message); return null });
      const connector_result = r ? (r.status === "ok" ? { status: "done", data: r.data } : { status: r.status, message: r.message }) : { status: "error", message: "Approved, but Aria could not reach the service. Nothing was sent." };
      return NextResponse.json({ action: flipped, connector_result });
    }
    // ARIA-PHONE-9 — so does an email reply she wrote: approved once while pending, then sent.
    if (kind === EMAIL_REPLY_KIND) {
      if (status === "executed") return NextResponse.json({ error: "Approve it instead — Aria carries it out and records the result." }, { status: 409 });
      const { data: flipped, error: fErr } = await supabase.from("aria_autopilot_actions").update(update).eq("id", id).eq("business_id", bid).eq("status", "pending").select().maybeSingle();
      if (fErr) return NextResponse.json({ error: fErr.message }, { status: 500 });
      if (!flipped) return NextResponse.json({ error: "not_waiting" }, { status: 409 });
      const r = await sendApprovedReply(bid, id);
      return NextResponse.json({ action: flipped, connector_result: { status: r?.sent ? "done" : "error", message: r?.message ?? "Approved, but nothing was sent." } });
    }
    // STEAL-1 P2 — a reward window follows the same rule: approve once while pending, then it runs.
    if (kind === REWARD_WINDOW_KIND) {
      if (status === "executed") return NextResponse.json({ error: "Approve it instead — Aria carries it out and records the result." }, { status: 409 });
      const { data: flipped, error: fErr } = await supabase.from("aria_autopilot_actions").update(update).eq("id", id).eq("business_id", bid).eq("status", "pending").gt("expires_at", new Date().toISOString()).select().maybeSingle();
      if (fErr) return NextResponse.json({ error: fErr.message }, { status: 500 });
      if (!flipped) return NextResponse.json({ error: "not_waiting" }, { status: 409 });
      return NextResponse.json({ action: flipped, reward_window_result: await runApprovedRewardWindow(bid, id) });
    }
  }

  const { data, error } = await supabase.from("aria_autopilot_actions").update(update).eq("id", id).eq("business_id", bid).select().maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Action not found' }, { status: 404 });
  return NextResponse.json({ action: data });
}

export const GET = withErrorCapture('aria/autopilot', _GET)
export const POST = withErrorCapture('aria/autopilot', _POST)
export const PATCH = withBusinessContext('aria/autopilot', _PATCH)
