/** REACH-1 — everyone who agreed, once each, and never without the number being seen. */
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { choose, notConfirmed, stopsAll, textMany } from './reach'
import { smsParts, withStop } from './sms-parts'

const row = (id: string, o: Record<string, unknown> = {}) => ({ id, name: 'A', phone: '0412 000 0' + id, days_since_visit: 1, total_spent: 1, visit_count: 1, sms_consent: true, marketing_consent: true, ...o })
afterEach(() => vi.unstubAllEnvs())
describe('who is on the list', () => {
  it('only people who agreed to texts, have a mobile, and did not opt out, one text to a number', () => {
    const r = choose([row('01'), row('02', { sms_consent: false }), row('03', { sms_consent: null }), row('04', { marketing_consent: false }), row('05', { phone: null }), row('06', { phone: '03 9123 4567' }), row('07'), row('08', { phone: '+61412000001' })], new Set(['+61412000007']))
    expect(r.people.map(p => p.id)).toEqual(['01']); expect(r.people[0].phone).toBe('+61412000001')
    expect(r.left_out).toEqual({ no_consent: 3, no_mobile: 2, opted_out: 1, same_number: 1 })
  })
  it('does not stop at 200, 500 or 1,000', () => expect(choose(Array.from({ length: 2400 }, (_, i) => row(String(i), { phone: '04' + String(10_000_000 + i) })), new Set()).people).toHaveLength(2400))
})
describe('nothing goes without the number', () => {
  const on = () => { vi.stubEnv('CLICKSEND_USERNAME', 'u'); vi.stubEnv('CLICKSEND_API_KEY', 'k') }
  it('missing, old or wrong numbers are refused', async () => {
    on(); expect(notConfirmed(1250, 1250)).toBeNull()
    for (const n of [undefined, null, 1249, '']) { const r = notConfirmed(n, 1250)!; expect(r.status).toBe(409); expect(await r.json()).toMatchObject({ needs_count: true, count: 1250, sent: 0 }) }
    expect(notConfirmed(0, 0)!.status).toBe(400)
  })
  it('with no text account nobody is queued', async () => { vi.stubEnv('CLICKSEND_USERNAME', ''); expect(await notConfirmed(3, 3)!.json()).toMatchObject({ not_configured: true }) })
  it('every sender asks for it, and none caps the list', () => {
    for (const f of ['marketing/campaigns/[id]/send', 'customers/winback/launch', 'aria/nps', 'aria/marketing-campaigns']) {
      const s = readFileSync(`src/app/api/${f}/route.ts`, 'utf8')
      expect(s, f).toMatch(/notConfirmed\((body|parsed\.data)\.confirm_count, people\.length\)/); expect(s, f).toMatch(/textMany\(|runCampaign\(/); expect(s, f).not.toMatch(/\.limit\((200|500)\)\n\s+(if \(custErr|customers)/)
    }
  })
})
describe('sending', () => {
  it('takes everyone once, a few at a time', async () => {
    const seen: number[] = []; let now = 0, most = 0
    const r = await textMany(Array.from({ length: 300 }, (_, i) => i), async i => { most = Math.max(most, ++now); await Promise.resolve(); seen.push(i); now--; return i % 100 === 0 ? 'failed' : 'sent' }, Date.now() + 60_000)
    expect(r).toEqual({ sent: 297, failed: 3, reached: 300, left: 0, stopped: false }); expect(new Set(seen).size).toBe(300); expect(seen).toHaveLength(300); expect(most).toBeLessThanOrEqual(5)
  })
  it('out of time leaves the rest', async () => expect(await textMany([1, 2, 3], async () => 'sent', Date.now() - 1)).toMatchObject({ sent: 0, left: 3, reached: 0 }))
  it('out of credit stops at once and keeps those people', async () => {
    const r = await textMany(Array.from({ length: 50 }, (_, i) => i), async i => (i < 10 ? 'sent' : 'stop'), Date.now() + 60_000)
    expect(r.stopped).toBe(true); expect(r.sent).toBe(10); expect(r.sent + r.left).toBe(50)
    expect(stopsAll('ClickSend message status: INSUFFICIENT_CREDIT')).toBe(true); expect(stopsAll('ClickSend envelope error: UNAUTHORIZED')).toBe(true); expect(stopsAll('no_consent')).toBe(false); expect(stopsAll('ClickSend message status: INVALID_RECIPIENT')).toBe(false)
  })
})
it('counts the texts a message is charged as', () => {
  expect(smsParts('a'.repeat(160))).toBe(1); expect(smsParts('a'.repeat(161))).toBe(2); expect(smsParts('hi 🙏')).toBe(1); expect(smsParts('🙏' + 'a'.repeat(69))).toBe(2); expect(smsParts('€'.repeat(81))).toBe(2)
  expect(withStop('Hi. Reply STOP to end')).toBe('Hi. Reply STOP to end'); expect(withStop('Hi ')).toBe('Hi\n\nReply STOP to opt out.')
  expect(readFileSync('src/lib/clicksend.ts', 'utf8')).toContain("const STOP_NOTICE = 'Reply STOP to opt out.'")
})
