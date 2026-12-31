export interface BarcodeProduct {
  name: string
  brand?: string
  category?: string
  image_url?: string
  source: 'go-upc' | 'upcitemdb'
}

export type AgentKey =
  | 'promo' | 'pricing' | 'inventory' | 'compliance'
  | 'product_lookup' | 'hardware' | 'ops_narrative' | 'generic'
  | 'intent_classifier' | 'ask_aria' | 'ask_suggestions' | 'ask_files' | 'ask_troubleshoot'
  | 'rostering' | 'hypothesis_engine'
  | 'signal_engine_synth' | 'memory_extractor' | 'customer_insight' | 'document_vision'
  | 'marketing_ai_generate' | 'review_reputation'
  | 'long_doc_map' | 'long_doc_reduce'
  | 'conversation_summarizer'
  | 'ask_aria_verifier' | 'action_planner' | 'aria_intent_classifier'
  | 'heal'
  | 'counterfactual'
  | 'cx_app_season' // CX-APP-2 — the owner asks for a draft of the seasonal home screen
  | 'try_out_names' // TRY-OUT — three plain names for one item, when the owner asks
  // M13 phase 5 — the nightly agent council's chair call, migrated onto the gateway. Added rather
  // than reusing 'generic': the whole point of the ledger row is being able to say later which
  // thing spent the money. `aria_ai_calls.agent_key` has no CHECK constraint (verified — the M12
  // and M13 probe keys inserted cleanly), so this is a code-side convention, not DDL.
  | 'agents_council'
  // M13B phase 3 — the ANSWER council's five calls, migrated onto the gateway. These agent_key
  // values are NOT new: they have been written to aria_ai_calls by the council's own logger since
  // COUNCIL-LOG-FIX-1, and the union is only now catching up with production. Keeping the exact
  // strings is the point — renaming them would orphan every historical row and silently reset the
  // cost history for the hero answer path. `aria_ai_calls.agent_key` has no CHECK constraint
  // (verified in M13), so this is a code-side convention, not DDL.
  | 'council_growth' | 'council_risk' | 'council_strategy' | 'council_context'
  | 'council_synthesis'
  // SUBSTRATE move 5 — the nightly pass^k reliability run (src/lib/aria/evals/reliability*.ts).
  // Its own key so eval spend is never mistaken for owner chat. No CHECK on agent_key (see above).
  | 'reliability_eval'
  // SCAM-QW1 — the "pause before you pay" checker's one cheap-model pass (owner-submitted content
  // only; never stored). Own key so its spend is attributable. No CHECK on agent_key (see above).
  | 'scam_check'
  // INBOX-1 P2 — the customer-inbox reply copilot / owner-enabled auto-reply (cheap tier). No CHECK on agent_key.
  | 'inbox_copilot'
  // BRAIN-8 — the artifact maker: the spec writer (Sonnet) and the look-and-fix critic (cheap tier,
  // vision). Own keys so artifact spend is attributable. No CHECK on agent_key (see above).
  | 'artifact_writer' | 'artifact_critic'
  // PARITY-7/8 — plan-board drafts and AI mini-app specs/reruns (cheap tier). Own keys for attribution.
  | 'artifact_board' | 'artifact_mini_app'
  // PARITY-RESEARCH P3 — the research task's two model calls (plan the searches; write the report).
  // Own keys so research spend is attributable. No CHECK on agent_key (see above).
  | 'research_plan' | 'research_synthesis'
  // PARITY-13 P4 — the staff translation helper (cheap tier). Own key so its spend is attributable.
  // No CHECK on agent_key (see above).
  | 'staff_translate'
  // TEAM-3 — reads one job application against the owner's own list, when the owner presses the button.
  | 'hiring_summary'
  | 'roster_edit'
  | 'staff_writer'

export type AgentRole = 'agent' | 'judge' | 'data' | 'narrative' | 'classify' | 'chat' | 'export' | 'analysis' | 'other' | 'document' | 'forecast'

export interface ProductContext {
  id: string
  name: string
  price: number
  /** SUBSTRATE-1 FIX B — null when the cost is not recorded (resolve-cost.ts says unknown). Never 0. */
  cost_price: number | null
  /** Where cost_price came from (resolve-cost.ts tier); 'unknown' when cost_price is null. */
  cost_source?: string
  margin_dollars: number | null
  margin_pct: number | null
  stock_quantity: number
  units_per_week: number
  weeks_of_stock: number | null
  category: string | null
  brand: string | null
  age_restricted: boolean
  alcohol_percentage: number | null
  shelf_life_days: number | null
  barcode: string | null
  additional_tax_code_ids: string[]
}

export interface WeatherSignal {
  condition: string
  temp_c: number
  rain_chance_pct: number
  business_impact: string
}

export interface BusinessContext {
  business_id: string
  business_name: string
  industry: string
  industry_subtype: string | null
  total_sales_last_28d: number
  total_revenue_last_28d: number
  avg_ticket_last_28d: number
  product?: ProductContext
  external_signals: { weather: WeatherSignal | null }
  recent_observations: Array<{
    category: string
    event_type: string
    data: Record<string, unknown>
    created_at: string
  }>
  past_dismissals: Array<{
    title: string
    reason: string
    dismissed_at: string
  }>
}

export interface Recommendation {
  agent: AgentKey
  type: string
  title: string
  description: string
  rationale: string
  confidence: string
  estimated_impact_dollars: number
  payload: Record<string, unknown>
}

export interface IsHighStakes {
  alcohol_promo: boolean
  large_price_change: boolean
  large_restock: boolean
  bas_impact: boolean
  age_restricted: boolean
}

export function classifyStakes(rec: Recommendation, ctx: BusinessContext): IsHighStakes {
  const product = ctx.product
  return {
    alcohol_promo: rec.agent === 'promo' && !!product?.age_restricted && (Number(product?.alcohol_percentage) || 0) > 0,
    large_price_change: rec.agent === 'pricing' && Math.abs(Number(rec.payload.delta_pct) || 0) > 10,
    large_restock: rec.agent === 'inventory' && Number(rec.estimated_impact_dollars) > 5000,
    bas_impact: rec.agent === 'compliance' && /tax|gst|wet|bas/i.test(rec.title + ' ' + rec.description),
    age_restricted: !!product?.age_restricted,
  }
}

export function isAnyHighStakes(s: IsHighStakes): boolean {
  return s.alcohol_promo || s.large_price_change || s.large_restock || s.bas_impact
}

export interface ValidationResult {
  ok: boolean
  rejected_reason?: string
  rewritten?: Recommendation
  severity?: 'soft' | 'hard'
  primary_judge_score?: number
  secondary_judge_score?: number
  judge_notes?: string
  judges_disagreed?: boolean
  cost_cents?: number
}

export interface AriaInvokeResult {
  recommendation: Recommendation | null
  reason: string | null
  validation?: ValidationResult
  total_cost_cents?: number
  latency_ms?: number
}
