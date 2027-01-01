import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Call, Result } from '@/lib/aria/test-fakes/recording-supabase'

/** MS-NOTICE (M30) — customers' unspent money. It is read, never changed, and a reminder never tells anyone a wrong amount. */
const h = vi.hoisted(() => ({ tables: {} as Record<string, unknown[]>, fail: '', sent: [] as Array<[string, string]> }))
const fake = await vi.hoisted(async () => {
  const { makeRecordingSupabase } = await import('@/lib/aria/test-fakes/recording-supabase')
  return makeRecordingSupabase((c: Call): Result => {
    if (h.fail === c.table) return { data: null, error: { message: 'gone' } }
    const ins = c.ops.find(o => o.name === 'in'), eq = c.ops.filter(o => o.name === 'eq'), one = c.ops.some(o => o.name === 'maybeSingle')
    if (c.ops.some(o => o.name === 'insert')) return { data: { id: 'new' }, error: null }
    if (c.ops.some(o => o.name === 'update')) return { data: one ? { id: 'old' } : [{ id: 'x' }], error: null }
    const rows = ((h.tables[c.table] ?? []) as Array<Record<string, unknown>>).filter(r => (!ins || !(String(ins.args[0]) in r) || (ins.args[1] as unknown[]).includes(r[String(ins.args[0])])) && eq.every(e => !(String(e.args[0]) in r) || r[String(e.args[0])] === e.args[1]))
    return { data: one ? rows[0] ?? null : rows, error: null, count: rows.length }
  })
})
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fake.client }))
vi.mock('@/lib/clicksend', () => ({ CLICKSEND_RATE_AUD_CENTS: 7, sendSMS: async (to: string, text: string) => { h.sent.push([to, text]); return { ok: true } } }))
import { byAge, draftReminder, oldestUnspent, spendableNow, unusedMoney, REMINDER_TEXT } from './unused-money'
import { peopleFor, runCampaign, sayFor, type Campaign } from '@/lib/marketing/campaign-send'

const TODAY = '2026-12-20', person = (id: string, phone: string, o = {}) => ({ id, name: id + ' Lee', phone, sms_consent: true, marketing_consent: true, business_id: 'b', ...o })
beforeEach(() => {
  fake.calls.length = 0; h.fail = ''; h.sent.length = 0
  h.tables = {
    loyalty_preload_accounts: [{ id: 'a1', customer_id: 'ann', balance: 30 }, { id: 'a2', customer_id: 'bob', balance: '12.50' }],
    loyalty_preload_ledger: [{ id: 'l1', customer_id: 'ann', entry_type: 'load', amount: 50, created_at: '2025-01-01T00:00:00Z' }, { id: 'l2', customer_id: 'ann', entry_type: 'load', amount: 20, created_at: '2026-11-01T00:00:00Z' }, { id: 'l3', customer_id: 'ann', entry_type: 'spend', amount: -40, created_at: '2026-11-20T00:00:00Z' }],
    pos_gift_cards: [{ id: 'g1', code: 'GC-ABCD-WXYZ', balance: 25, recipient_name: 'Nan', customer_id: null, issued_at: '2026-10-01T00:00:00Z', expires_at: '2026-12-01', voided_at: null, is_active: true }, { id: 'g2', code: 'X', balance: 99, is_active: false }, { id: 'g3', code: 'Y', balance: 99, is_active: true, voided_at: '2026-01-01' }],
    pos_customers: [person('ann', '0412345678'), person('bob', '0412345679'), person('cat', '0412345670')],
  }
})
describe('unspent money', () => {
  it('oldest is spent first, so what is left is the newest paid in', () => {
    const ins = [{ at: '2025-01-01', cents: 5000 }, { at: '2026-11-01', cents: 2000 }]
    expect(oldestUnspent(2000, ins)).toBe('2026-11-01'); expect(oldestUnspent(3000, ins)).toBe('2025-01-01'); expect(oldestUnspent(9000, ins)).toBeNull()
  })
  it('how much, how old, whose; cancelled cards are not in it; a card past its date still is', async () => {
    const all = await unusedMoney('b', TODAY)
    expect(all.map(x => [x.kind, x.name, x.cents, x.since, x.past_date])).toEqual([['prepaid', 'ann Lee', 3000, '2025-01-01T00:00:00Z', false], ['gift_card', 'Nan', 2500, '2026-10-01T00:00:00Z', true], ['prepaid', 'bob Lee', 1250, null, false]])
    expect(byAge(all, Date.parse('2026-12-20T00:00:00Z'))).toEqual([{ label: 'Under 3 months', cents: 2500, count: 1 }, { label: 'Over a year', cents: 3000, count: 1 }, { label: 'Date not recorded', cents: 1250, count: 1 }])
    expect(fake.calls.every(c => c.ops.some(o => o.name === 'eq' && o.args[0] === 'business_id' && o.args[1] === 'b'))).toBe(true)
  })
  it('only the last four characters are shown: the whole code never leaves', async () => expect(JSON.stringify(await unusedMoney('b', TODAY))).not.toContain('ABCD'))
  it('part of it not readable is an error, never a smaller total', async () => { h.fail = 'pos_gift_cards'; await expect(unusedMoney('b', TODAY)).rejects.toThrow(/gift cards/) })
  it('reading it changes no balance', async () => { await draftReminder('b', REMINDER_TEXT, TODAY); expect(fake.calls.filter(c => c.ops.some(o => ['insert', 'update', 'delete', 'upsert'].includes(o.name))).map(c => c.table).sort()).toEqual(['campaign_recipients', 'campaigns']) })
})
describe('the reminder', () => {
  const camp = { id: 'c1', business_id: 'b', message: REMINDER_TEXT, target_type: 'manual', channel: 'sms' } as unknown as Campaign
  it('the draft is waiting, for the people with money on file, and nothing is sent', async () => {
    expect(await draftReminder('b', REMINDER_TEXT, TODAY)).toEqual({ id: 'new', people: 2 })
    const row = fake.calls.find(c => c.table === 'campaigns' && c.ops.some(o => o.name === 'insert'))!.ops.find(o => o.name === 'insert')!.args[0]
    expect(row).toMatchObject({ status: 'scheduled', target_type: 'manual' }); expect(row).not.toHaveProperty('scheduled_at'); expect(h.sent).toEqual([])
  })
  it('each person reads their own amount as it is now; consent still decides; nobody without a balance', async () => {
    h.tables.campaign_recipients = ['ann', 'bob', 'cat'].map((id, i) => ({ id: 'r' + i, campaign_id: 'c1', customer_id: id, status: 'pending' }))
    h.tables.pos_customers[1] = person('bob', '0412345679', { sms_consent: false })
    const a = await peopleFor(camp)
    expect(a.people.map(p => sayFor(camp, { name: 'Sip' })(p))).toEqual(['Sip: you still have A$30.00 to spend with us. It is your money, and it is here whenever you want to use it.'])
    expect(a.left_out).toMatchObject({ no_consent: 1, no_balance: 1 })
    h.tables.loyalty_preload_accounts = [{ id: 'a1', customer_id: 'ann', balance: 4 }]
    await runCampaign(camp, { name: 'Sip' }, Date.now() + 60_000)
    expect(h.sent.map(s => s[1])).toEqual([expect.stringContaining('A$4.00')])
  })
  it('the amounts cannot be read: nobody is texted', async () => { h.tables.campaign_recipients = [{ id: 'r', campaign_id: 'c1', customer_id: 'ann', status: 'pending' }]; h.fail = 'loyalty_preload_accounts'; await expect(runCampaign(camp, {}, Date.now() + 60_000)).rejects.toThrow(); expect(h.sent).toEqual([]) })
  it('a card past its date is not promised', async () => { h.tables.pos_gift_cards[0] = { ...(h.tables.pos_gift_cards[0] as object), customer_id: 'cat' }; expect((await spendableNow('b', ['cat'], TODAY)).size).toBe(0) })
  it('an ordinary campaign is untouched', async () => { h.tables.campaign_recipients = [{ id: 'r', campaign_id: 'c1', customer_id: 'cat' }]; const a = await peopleFor({ ...camp, message: 'Hi {first_name}' } as Campaign); expect(a.people.map(p => p.id)).toEqual(['cat']); expect(a.left_out).not.toHaveProperty('no_balance') })
})
