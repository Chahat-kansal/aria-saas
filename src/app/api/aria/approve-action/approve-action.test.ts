// M23 — "approve did nothing and stayed pending": this route said ok when the database had refused the answer.
// MUTATION CHECK: take either `if (noErr)` / `if (yesErr)` line out and this goes red.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const did = vi.hoisted(() => ({ refuse: false, sent: 0, wrote: [] as Array<Record<string, unknown>> }))
const read = (data: unknown) => { const q: Record<string, unknown> = {}; for (const m of ['select', 'eq']) q[m] = () => q; q.maybeSingle = async () => ({ data, error: null }); return q }
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) }, from: () => read({ id: 'b' }) }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({ ...read({ id: 'a', business_id: 'b', agent_name: 'message_agent', action_input: { intent: 'hi' } }), update: (v: Record<string, unknown>) => { did.wrote.push(v); return { eq: async () => ({ error: did.refuse ? { message: 'refused' } : null }) } } }) } }))
vi.mock('@/lib/aria/agents/message-agent', () => ({ messageAgent: async () => { did.sent++ } }))
vi.mock('@/lib/aria/agents/automation-agent', () => ({ automationAgent: async () => undefined, writeAutomationMemory: async () => undefined }))
const { POST } = await import('./route')
const ask = (decision: string) => POST(new Request('http://x/api/aria/approve-action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action_id: 'a', decision }) }), {} as never)
beforeEach(() => { did.refuse = false; did.sent = 0; did.wrote = [] })

describe('approve-action', () => {
  it('kept: carried out, and says ok', async () => {
    const r = await ask('approve'); expect(r.status).toBe(200); expect(did.sent).toBe(1); expect(did.wrote[0].approved).toBe(true)
  })
  it('a yes that was not kept says so, and nothing is sent on the strength of it', async () => {
    did.refuse = true; const r = await ask('approve'); expect(r.status).toBe(503); expect(did.sent).toBe(0); expect((await r.json()).error).toMatch(/not saved/)
  })
  it('a no that was not kept says so', async () => { did.refuse = true; expect((await ask('dismiss')).status).toBe(503) })
})
