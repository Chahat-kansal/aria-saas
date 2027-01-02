/**
 * DESIGN-ROUTER-1 — the AI that draws documents, chosen by one setting.
 *
 *   ARIA_DESIGN_MODEL   any OpenRouter model id (e.g. moonshotai/kimi-k3.1-pro, google/gemini-3.8-flash), or `claude`
 *                       to skip it. Default: DeepSeek V4.1 Flash 1214.
 *   ARIA_DESIGN_HOSTS   comma-separated OpenRouter host tags allowed to run it. Default (DeepSeek only): US-region hosts,
 *                       with no falling back to others. Hosts that keep or train on what they are sent are always refused.
 *
 * Read 26 Dec 2026: openrouter.ai/docs/guides/routing/provider-selection and the model's endpoints list.
 */
import { agentMaySpend } from '@/lib/aria/agents/job-scope'
import { logAICallSafe, type AiCallRole } from '@/lib/aria/log-ai-call'

export const DEFAULT_DESIGN_MODEL = 'deepseek/deepseek-v4.1-flash-1214'
/** US-region endpoints that both keep nothing and train on nothing (checked 26 Dec 2026). */
const US_HOSTS = ['fireworks/us', 'baseten/us', 'together/us', 'particle-ai/us']
/** Highest listed US price for the default, US$ per million tokens. Only used when the reply carries no cost of its own. */
const DEFAULT_PRICE = { in: 0.3, out: 1.2 }

type Env = Record<string, string | undefined>
export const designModel = (env: Env = process.env): string | null => {
  const m = (env.ARIA_DESIGN_MODEL ?? '').trim()
  if (/^claude$/i.test(m) || !(env.OPENROUTER_API_KEY ?? '').trim()) return null
  return /^[a-z0-9-]+\/[a-z0-9._:-]+$/i.test(m) ? m : DEFAULT_DESIGN_MODEL
}
export function designHosts(model: string, env: Env = process.env): Record<string, unknown> {
  const set = (env.ARIA_DESIGN_HOSTS ?? '').split(',').map(s => s.trim()).filter(Boolean)
  const only = set.length ? set : model === DEFAULT_DESIGN_MODEL ? US_HOSTS : null
  return { data_collection: 'deny', ...(only ? { only } : {}) }
}

export interface DrawResult { ok: boolean; raw: string; cost_cents: number; error: string | null; model: string | null }

export async function callDesigner(p: { businessId: string; agentKey: string; role: AiCallRole; system: string; user: string; maxTokens: number; timeoutMs: number; summary: string; json?: boolean }, deps: { fetch?: typeof fetch; env?: Env; log?: typeof logAICallSafe } = {}): Promise<DrawResult> {
  const env = deps.env ?? process.env, model = designModel(env)
  if (!model) return { ok: false, raw: '', cost_cents: 0, error: 'no design model is connected', model: null }
  await agentMaySpend()
  const t0 = Date.now()
  let raw = '', error: string | null = null, tokensIn = 0, tokensOut = 0, usd: number | null = null
  try {
    const r = await (deps.fetch ?? fetch)('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(p.timeoutMs),
      headers: { Authorization: 'Bearer ' + env.OPENROUTER_API_KEY, 'Content-Type': 'application/json', ...(env.OPENROUTER_SITE_URL ? { 'HTTP-Referer': env.OPENROUTER_SITE_URL } : {}), ...(env.OPENROUTER_APP_NAME ? { 'X-Title': env.OPENROUTER_APP_NAME } : {}) },
      body: JSON.stringify({ model, max_tokens: p.maxTokens, provider: designHosts(model, env), reasoning: { effort: 'low' }, ...(p.json ? { response_format: { type: 'json_object' } } : {}), messages: [{ role: 'system', content: p.system }, { role: 'user', content: p.user }] }),
    })
    const j = await r.json().catch(() => null) as { error?: { message?: string }; choices?: { finish_reason?: string; message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number } } | null
    if (!r.ok || j?.error) throw new Error('OpenRouter ' + r.status + ': ' + (j?.error?.message ?? 'no detail').slice(0, 200))
    raw = j?.choices?.[0]?.message?.content ?? ''
    tokensIn = j?.usage?.prompt_tokens ?? 0; tokensOut = j?.usage?.completion_tokens ?? 0
    usd = typeof j?.usage?.cost === 'number' ? j.usage.cost : model === DEFAULT_DESIGN_MODEL ? (tokensIn * DEFAULT_PRICE.in + tokensOut * DEFAULT_PRICE.out) / 1e6 : null
    if (!raw.trim()) error = 'the design model sent nothing back'
    else if (j?.choices?.[0]?.finish_reason === 'length') error = 'the design model ran out of room'
  } catch (e) { error = (e as Error).message }
  await (deps.log ?? logAICallSafe)({
    business_id: p.businessId, agent_key: p.agentKey, role: p.role, provider: 'openrouter', model_id: model, input_tokens: tokensIn, output_tokens: tokensOut, latency_ms: Date.now() - t0,
    cost_usd_cents: usd === null ? null : Math.round(usd * 100), cost_usd_micros: usd === null ? null : Math.round(usd * 1e6), success: !error, ...(error ? { error_message: error.slice(0, 300) } : {}), request_summary: p.summary,
  } as Parameters<typeof logAICallSafe>[0])
  return { ok: !error, raw, cost_cents: (usd ?? 0) * 100, error, model }
}
