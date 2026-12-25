import { describe, expect, it, vi } from 'vitest'
import { callDesigner, DEFAULT_DESIGN_MODEL, designHosts, designModel } from './openrouter'

const env = { OPENROUTER_API_KEY: 'k' }
const job = { businessId: 'b', agentKey: 'artifact_writer', role: 'document' as const, system: 's', user: 'u', maxTokens: 100, timeoutMs: 1000, summary: 'artifact/design' }
const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

describe('the design model is one setting', () => {
  it('DeepSeek unless told otherwise; off without a key or when set to claude', () => {
    expect(designModel(env)).toBe(DEFAULT_DESIGN_MODEL)
    expect(designModel({ ...env, ARIA_DESIGN_MODEL: 'moonshotai/kimi-k3.1-pro' })).toBe('moonshotai/kimi-k3.1-pro')
    expect(designModel({ ...env, ARIA_DESIGN_MODEL: 'claude' })).toBeNull()
    expect(designModel({})).toBeNull()
  })
  it('DeepSeek only ever runs on US hosts, and no host may keep what it is sent', () => {
    const h = designHosts(DEFAULT_DESIGN_MODEL, env) as { only: string[]; data_collection: string }
    expect(h.data_collection).toBe('deny')
    expect(h.only.length).toBeGreaterThan(0)
    expect(h.only.every(x => x.endsWith('/us'))).toBe(true)
    expect(designHosts('google/gemini-3.8-flash', env)).toEqual({ data_collection: 'deny' })
  })
  it('sends the limits, records the real cost', async () => {
    const log = vi.fn(async () => undefined), f = reply({ choices: [{ finish_reason: 'stop', message: { content: '<html>' } }], usage: { prompt_tokens: 10, completion_tokens: 20, cost: 0.0082 } })
    const r = await callDesigner(job, { env, fetch: f, log: log as never })
    expect(r).toMatchObject({ ok: true, raw: '<html>' })
    expect(r.cost_cents).toBeCloseTo(0.82)
    const sent = JSON.parse(String((f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0][1].body))
    expect(sent.provider).toEqual(designHosts(DEFAULT_DESIGN_MODEL, env))
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ provider: 'openrouter', model_id: DEFAULT_DESIGN_MODEL, success: true, cost_usd_micros: 8200 }))
  })
  it('a refusal, an empty reply and a cut-off page are failures, so Claude takes over', async () => {
    const log = vi.fn(async () => undefined) as never
    expect((await callDesigner(job, { env, log, fetch: reply({ error: { message: 'no credit' } }, 402) })).ok).toBe(false)
    expect((await callDesigner(job, { env, log, fetch: reply({ choices: [{ message: { content: '' } }] }) })).ok).toBe(false)
    expect((await callDesigner(job, { env, log, fetch: reply({ choices: [{ finish_reason: 'length', message: { content: '<html' } }] }) })).ok).toBe(false)
  })
})
