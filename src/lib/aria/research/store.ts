/**
 * PARITY-RESEARCH P3 — the research engine's live dependencies: aria_user_tasks / aria_task_outputs
 * through supabaseAdmin (every error read — RULE 7), the search layer, and the gateway.
 *
 * Schema read live 20 Dec 2026 (no DDL needed):
 *   aria_user_tasks.status  CHECK queued|running|needs_input|done|failed|cancelled; spec/steps jsonb
 *   aria_task_outputs.output_kind CHECK includes 'document'; status CHECK ready|generating|failed|
 *     partial|unable|needs_input, and a partial row MUST carry a status_note (honest_status_note CHECK).
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import type { ResearchDeps, ResearchStore, ResearchModelCall } from './engine'

export const supabaseResearchStore: ResearchStore = {
  async status(taskId) {
    const { data, error } = await supabaseAdmin.from('aria_user_tasks').select('status').eq('id', taskId).maybeSingle()
    if (error) { console.error('[research] status read failed:', error.message); return null }
    return (data?.status as string | undefined) ?? null
  },
  async update(taskId, patch) {
    if ('status' in patch) {
      // A cancel always wins: never move a cancelled task back to running/done/failed.
      const { data, error } = await supabaseAdmin.from('aria_user_tasks').update(patch).eq('id', taskId).neq('status', 'cancelled').select('id')
      if (error) throw new Error('aria_user_tasks update failed: ' + error.message)
      if ((data ?? []).length > 0) return
      // The task was cancelled meanwhile — keep its status, still record the steps and any output link.
      const rest = { ...patch }
      delete (rest as Record<string, unknown>).status
      delete (rest as Record<string, unknown>).error_message
      const { error: e2 } = await supabaseAdmin.from('aria_user_tasks').update(rest).eq('id', taskId)
      if (e2) throw new Error('aria_user_tasks update failed: ' + e2.message)
      return
    }
    const { error } = await supabaseAdmin.from('aria_user_tasks').update(patch).eq('id', taskId)
    if (error) throw new Error('aria_user_tasks update failed: ' + error.message)
  },
  async saveOutput(row) {
    const { data, error } = await supabaseAdmin.from('aria_task_outputs').insert(row).select('id').maybeSingle()
    if (error || !data?.id) throw new Error('aria_task_outputs insert failed: ' + (error?.message ?? 'no id returned'))
    return data.id as string
  },
}

export const gatewayResearchModel: ResearchModelCall = async (req) => {
  const { callModel } = await import('@/lib/ai/gateway')
  const r = await callModel({
    businessId: req.businessId,
    agentKey: req.agentKey,
    role: req.agentKey === 'research_plan' ? 'classify' : 'document',
    model: req.model,
    systemPrompt: req.systemPrompt,
    userPrompt: req.userPrompt,
    maxTokens: req.maxTokens,
    requestSummary: req.agentKey,
    timeoutMs: req.agentKey === 'research_plan' ? 30_000 : 120_000,
  })
  return { ok: r.ok && !!r.raw, raw: r.raw ?? '', cost_cents: Number(r.cost_cents) || 0 }
}

export async function liveResearchDeps(): Promise<ResearchDeps> {
  const { runWebSearch, runWebFetch } = await import('@/lib/aria/search')
  return { store: supabaseResearchStore, search: runWebSearch, fetchPage: runWebFetch, model: gatewayResearchModel }
}
