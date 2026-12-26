import { createServerSupabaseClient } from '@/lib/supabase-server'
import { buildBusinessContext } from './context'
import { runAgent } from './agents'
import { judge } from './judge'
import { tryConsume } from './rate-limit'
import { upsertAriaAction } from './upsert-aria-action'
import type { AgentKey, AriaInvokeResult } from './types'
import { isCostKnown, COST_NOT_RECORDED } from './business-rules'

function agentToCategory(key: AgentKey): string {
  const map: Record<AgentKey, string> = {
    promo: 'promotions', pricing: 'pricing', inventory: 'inventory',
    compliance: 'compliance', product_lookup: 'inventory', hardware: 'sales',
    ops_narrative: 'sales', generic: 'sales',
    intent_classifier: 'sales', ask_aria: 'sales', ask_suggestions: 'sales', reliability_eval: 'sales', scam_check: 'sales', artifact_writer: 'sales', artifact_critic: 'sales', inbox_copilot: 'customers', artifact_board: 'sales', artifact_mini_app: 'sales', research_plan: 'sales', research_synthesis: 'sales', staff_translate: 'staff', hiring_summary: 'staff', roster_edit: 'staff', staff_writer: 'staff', // PARITY-RESEARCH P3 — gateway-only keys
    ask_files: 'sales', ask_troubleshoot: 'sales',
    rostering: 'staff', hypothesis_engine: 'sales',
    signal_engine_synth: 'sales', memory_extractor: 'sales',
    customer_insight: 'customers', document_vision: 'inventory',
    marketing_ai_generate: 'promotions', review_reputation: 'sales',
    long_doc_map: 'sales', long_doc_reduce: 'sales',
    conversation_summarizer: 'sales',
    ask_aria_verifier: 'sales', action_planner: 'sales',
    aria_intent_classifier: 'sales',
    heal: 'sales',
    counterfactual: 'sales',
    // The council chair coordinates every domain rather than belonging to one.
    agents_council: 'operations',
    // M13B phase 3 — the answer council's advisors are named for the LENS they apply, not a domain.
    // Growth and strategy read as sales; risk and context read as operations. The synthesis speaks
    // for all of them, so it takes the same coordinating value the chair does.
    council_growth: 'sales',
    council_risk: 'operations',
    council_strategy: 'sales',
    council_context: 'operations',
    council_synthesis: 'operations',
    cx_app_season: 'marketing',
    try_out_names: 'marketing',
  }
  return map[key] ?? 'sales'
}

export async function routeAndJudge(
  agentKey: AgentKey,
  businessId: string,
  opts: {
    productId?: string
    taskHint?: string
    includeWeather?: boolean
  } = {},
): Promise<AriaInvokeResult> {
  const t0 = Date.now()

  // Rate limit
  const rl = tryConsume(businessId, 1)
  if (!rl.allowed) {
    return { recommendation: null, reason: 'Rate limit exceeded. Try again in a minute.' }
  }

  const supabase = createServerSupabaseClient()
  const context = await buildBusinessContext(supabase, businessId, {
    productId: opts.productId,
    includeWeather: opts.includeWeather,
  })

  if (!context) {
    return { recommendation: null, reason: 'Business context not found.' }
  }

  // SUBSTRATE-1 FIX B — a promo or price suggestion for a product whose cost is not recorded can
  // only be margin-checked against $0, so it is refused BEFORE the model is paid to write one.
  // (The judge refuses it too — this is the cheap half, not the only half.)
  if ((agentKey === 'promo' || agentKey === 'pricing') && context.product && !isCostKnown(context.product.cost_price)) {
    return { recommendation: null, reason: `${COST_NOT_RECORDED} for ${context.product.name} — enter its cost before Aria suggests a ${agentKey === 'promo' ? 'promotion' : 'price change'}.` }
  }

  // Run specialist agent
  const agentResult = await runAgent(agentKey, context, opts.taskHint)
  let totalCost = agentResult.cost_cents

  const rec = agentResult.recommendation
  if (rec.type === 'none') {
    return { recommendation: null, reason: rec.rationale ?? 'No suggestion applicable.', total_cost_cents: totalCost }
  }

  // 3-pass judge
  const validation = await judge(rec, context)
  totalCost += validation.cost_cents ?? 0

  const finalRec = validation.ok
    ? (validation.rewritten ?? rec)
    : (validation.severity === 'soft' && validation.rewritten ? validation.rewritten : null)

  // Persist to aria_actions — expected_impact is TEXT
  try {
    await upsertAriaAction({
      business_id: businessId,
      title: rec.title,
      category: agentToCategory(agentKey),
      priority: (validation.primary_judge_score ?? 0) >= 80 ? 'high' : 'medium',
      recommendation: rec.description,
      reason: validation.ok ? null : (validation.rejected_reason ?? null),
      expected_impact: (Number(rec.estimated_impact_dollars) || 0).toFixed(2),
      confidence: rec.confidence,
      status: validation.ok ? 'pending' : 'auto_rejected',
      source: `aria_router:${agentKey}`,
      payload: {
        recommendation: rec,
        validation: {
          ok: validation.ok,
          primary_score: validation.primary_judge_score,
          secondary_score: validation.secondary_judge_score,
          judges_disagreed: validation.judges_disagreed,
          notes: validation.judge_notes,
          severity: validation.severity,
        },
        cost_usd_cents: totalCost,
        latency_ms: Date.now() - t0,
      },
    })
  } catch { /* aria_actions upsert failure non-fatal */ }

  return {
    recommendation: finalRec,
    reason: validation.ok ? null : (validation.rejected_reason ?? 'Rejected by judge'),
    validation,
    total_cost_cents: totalCost,
    latency_ms: Date.now() - t0,
  }
}
