import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
import { campaignStatus } from '@/lib/marketing/campaign-status'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, texted: [] as string[] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }) } }) }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_: string, f: unknown) => f }))
vi.mock('@/lib/clicksend', () => ({ CLICKSEND_RATE_AUD_CENTS: 8, sendSMS: async (to: string) => { h.texted.push(to); return { ok: true } } }))
import { GET, POST } from './route'
import { POST as SEND } from './[id]/send/route'

type Fn = (r: Request, c?: unknown) => Promise<Response>
const create = async (body: Record<string, unknown>) => {
  const r = await (POST as unknown as Fn)(new Request('http://x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Xmas', type: 'promotion', channel: 'sms', message: 'Hi {first_name}', ...body }) }))
  return { status: r.status, ...(await r.json()) }
}
// REACH-1 — a send carries the number of people the owner was shown.
const call = async (id: string, body: Record<string, unknown>) => { const r = await (SEND as unknown as Fn)(new Request('http://x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), { params: { id } }); return { status: r.status, ...(await r.json()) } }
const send = (id: string, confirm_count = 2) => call(id, { confirm_count })

beforeEach(() => {
  h.texted = []
  process.env.CLICKSEND_USERNAME = 'u'; process.env.CLICKSEND_API_KEY = 'k'
  h.db = schemaDb({
    user_active_business: [{ user_id: 'owner', business_id: 'A' }],
    businesses: [{ id: 'A', user_id: 'owner', name: 'Sip', slug: 'sip' }],
    pos_customers: [
      { id: 'c1', business_id: 'A', name: 'Mia', phone: '0412000001', marketing_consent: true, sms_consent: true },
      { id: 'c2', business_id: 'A', name: 'Leo', phone: '0412000002', marketing_consent: true, sms_consent: true },
      { id: 'c3', business_id: 'A', name: 'Kai', phone: '0412000003', marketing_consent: false, sms_consent: false },
    ],
  })
})

describe('B12 — "Send now" saves and sends', () => {
  it('saves, shows as a draft, sends to everyone who agreed, and ends completed', async () => {
    const { campaign, status } = await create({ target_type: 'all' })
    expect(status).toBe(200)
    const list = await (await (GET as unknown as Fn)(new Request('http://x/api'))).json()
    expect(list.campaigns[0].status).toBe('draft')
    expect(await send(campaign.id)).toMatchObject({ status: 200, sent: 2 })
    expect(h.texted).toEqual(['+61412000001', '+61412000002'])
    expect(h.db.tables.campaigns[0]).toMatchObject({ status: 'completed', sent_count: 2 })
  }, 15000)

  it('the number is shown first, and a send without it texts nobody', async () => {
    const { campaign } = await create({ target_type: 'all' })
    expect(await call(campaign.id, { preview: true })).toMatchObject({ status: 200, count: 2, left_out: { no_consent: 1 }, cost_cents: 16 })
    expect((await call(campaign.id, {})).status).toBe(409); expect((await send(campaign.id, 3)).status).toBe(409)
    expect(h.texted).toEqual([]); expect(h.db.tables.campaigns[0].status).toBe('scheduled')
  }, 15000)

  it('a second tap texts nobody', async () => {
    const { campaign } = await create({ target_type: 'all' })
    await send(campaign.id)
    expect((await send(campaign.id)).status).toBe(409)
    expect(h.texted).toHaveLength(2)
  }, 15000)

  it('if the campaign cannot be marked as sending, nobody is texted', async () => {
    const { campaign } = await create({ target_type: 'all' })
    h.db.fail['campaigns:update'] = 'refused'
    expect((await send(campaign.id)).status).toBe(500)
    expect(h.texted).toEqual([])
  })

  it('a hand-picked campaign goes to the people picked — and to nobody when none were', async () => {
    const { campaign } = await create({ target_type: 'manual' })
    expect((await send(campaign.id)).status).toBe(400)
    await h.db.from('campaign_recipients').insert({ campaign_id: campaign.id, customer_id: 'c2', business_id: 'A', status: 'pending' })
    await send(campaign.id, 1)
    expect(h.texted).toEqual(['+61412000002'])
  }, 15000)

  it('with no SMS account the campaign is not spent', async () => {
    delete process.env.CLICKSEND_API_KEY
    const { campaign } = await create({ target_type: 'all' })
    expect(await send(campaign.id)).toMatchObject({ status: 400, not_configured: true })
    expect(h.db.tables.campaigns[0].status).toBe('scheduled')
  })

  it('campaignStatus: queued winbacks are not drafts, failures read as failed', () => {
    expect(campaignStatus({ status: 'scheduled', recipients_count: 12 })).toBe('scheduled')
    expect(campaignStatus({ status: 'completed', failed_at: 'x', error: 'no credit' })).toBe('failed')
    expect(campaignStatus({ status: 'active', sent_at: 'x' })).toBe('sending')
  })
})
