import { beforeEach, describe, expect, it, vi } from 'vitest'
/** MS-OFF-SWITCH — replies Aria sends by itself: on and then off through the real settings route, with the real settings store and the real job. */
const h = vi.hoisted(() => ({ sent: [] as string[] }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/lib/staff/team3-fake-db')).fakeDb }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
vi.mock('./store', async o => ({ ...(await o<object>()), getThread: async () => ({ id: 't1', visitor_id: 'sms:+61412345678', messages: [{ role: 'user', content: 'are you open?', timestamp: '2026-12-21T00:00:00Z' }] }), appendMessages: async () => ({}), patchThreadState: async (_b: string, _t: string, f: (s: object) => object) => f({ auto_count: 0 }) }))
vi.mock('./channels', async o => ({ ...(await o<object>()), sendOnChannel: async (a: { text: string }) => { h.sent.push(a.text); return { status: 'sent', error: null } }, pingInbox: async () => {} }))
vi.mock('./copilot', () => ({ draftReply: async () => ({ ok: true, text: 'We are open.', dietary: false, facts: '' }) }))
vi.mock('./flow-runner', () => ({ runConversationFlows: async () => ({ claimed: false }) }))
vi.mock('./service', async () => { const { newThreadState } = await import('./pure'); return { businessName: async () => 'Shop', threadStateOf: async () => newThreadState(new Date()), activeStaff: async () => [] } })
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: true }) }))
import { reset, state } from '@/lib/staff/team3-fake-db'
import { newThreadState } from './pure'
import * as job from './after-ingest'
import { PUT } from '@/app/api/inbox/settings/route'

const put = async (sms: boolean) => expect((await (PUT as unknown as (r: Request, c: unknown, x: object) => Promise<Response>)(new Request('http://t', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ auto_reply: { sms } }) }), {}, { businessId: 'b1' })).status).toBe(200)
const arrives = () => job.afterCustomerMessage({ threadId: 't1', created: false, duplicate: false, row: null, state: newThreadState(new Date()) } as never, { businessId: 'b1', channel: 'sms', address: '+61412345678', text: 'are you open?' } as never)
beforeEach(() => { h.sent = []; reset({ agent_settings: [] }) })
describe('a message comes in', () => {
  it('answered while on, left alone while off, and left alone when the setting cannot be read', async () => {
    await put(true); await arrives(); expect(h.sent).toEqual(['We are open.']); h.sent = []; await put(false); await arrives(); expect(h.sent).toEqual([])
    await put(true); state.fail = t => (t === 'agent_settings' ? 'down' : null); await arrives().catch(() => null); expect(h.sent).toEqual([])
  })
})
