import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, texts: [] as Array<[string, string]>, pushes: [] as unknown[], smsOk: true }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/clicksend', () => ({ smsReceipt: async () => null, sendSMS: async (to: string, body: string) => { h.texts.push([to, body]); return h.smsOk ? { ok: true, message_id: 'M' + h.texts.length } : { ok: false, error: 'ClickSend message status: INSUFFICIENT_CREDIT' } } }))
vi.mock('@/lib/push/notifyOwner', () => ({ pushToDevices: async (...a: unknown[]) => { h.pushes.push(a); return { status: 'sent', delivered: 1, pruned: 0 } } }))
vi.mock('@sparticuz/chromium', () => ({ default: { args: [], executablePath: async () => '/x' } }))
vi.mock('puppeteer-core', () => ({ default: { launch: async () => ({ newPage: async () => ({ setContent: async () => {}, pdf: async () => new Uint8Array([1]) }), close: async () => {} }) } }))
import { claimed, emailEvent, normaliseExtras, settled, stateWords, textFor, textReceipt, whyFailed, type Delivery } from './deliveries'
import { linkDay, loadDeliveries, reportLink, saveExtra, sendAgain, sendOnce } from './deliveries-store'
import { runSendScheduledReports } from './send-scheduled-reports'
import { readLink } from '@/lib/staff/private-link'

const B = '00000000-0000-4000-8000-00000000000b', R = '00000000-0000-4000-8000-0000000000a1', W = { report_id: R, label: 'Weekly', day: '2026-12-27' }
const PDF = { id: R, business_id: B, label: 'Weekly', frequency: 'weekly', day_of_week: 1, day_of_month: null, send_hour_aest: 6, recipients: [{ name: 'O', email: 'o@example.com' }], page_path: '', include_share_link: false, is_active: true, next_send_at: '2026-12-26T19:00:00.000Z', last_sent_at: null }
let mails = 0
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-26T20:00:05Z'), toFake: ['Date'] }); Object.assign(h, { texts: [], pushes: [], smsOk: true }); mails = 0
  h.db = schemaDb({ businesses: [{ id: B, name: 'Sip', trading_name: 'Sip', city: 'Melbourne', user_id: 'u1' }], scheduled_pdf_reports: [{ ...PDF }], aria_scheduled_reports: [], pos_sales: [], agent_settings: [] })
  vi.stubEnv('RESEND_API_KEY', 're_stand_in'); vi.stubEnv('MANAGER_TOKEN_SECRET', 's'.repeat(32)); vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://ariaos.site')
  vi.stubGlobal('fetch', vi.fn(async () => { mails++; return new Response('{"id":"E1"}', { status: 200 }) })); vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('M267 the ways a report goes', () => {
  it('nothing picked: an email and nothing else', async () => {
    await runSendScheduledReports(); expect([mails, h.texts.length, h.pushes.length]).toEqual([1, 0, 0]); expect(normaliseExtras({ reports: { x: { push: 'yes' } } }).reports.x).toEqual({ push: false, sms: [] })
    expect(await loadDeliveries(B)).toMatchObject([{ way: 'email', to: 'o@example.com', state: 'sent', ref: 'E1', go: 1 }])
  })
  it('picked: one text and one alert, and two runs at once are still one of each', async () => {
    expect(await saveExtra(B, R, { push: true, sms: [{ name: 'Kim', phone: '0412 345 678' }, { name: 'Kim again', phone: '+61412345678' }] })).toMatchObject({ extra: { sms: [{ phone: '+61412345678' }] } })
    await Promise.all([runSendScheduledReports(), runSendScheduledReports()]); expect([mails, h.texts.length, h.pushes.length]).toEqual([1, 1, 1])
    // The row comes due again for the same day, as after a killed run: the list still says it went.
    h.db.tables.scheduled_pdf_reports[0].next_send_at = PDF.next_send_at; await runSendScheduledReports(); expect([mails, h.texts.length, h.pushes.length]).toEqual([1, 1, 1])
  })
  it('a text is short, has no figure, and its link is signed, for that report and day, and closes', async () => {
    await saveExtra(B, R, { push: false, sms: [{ name: '', phone: '0412345678' }] }); await runSendScheduledReports()
    const body = h.texts[0][1], token = body.split('/').pop()!; expect(body.length).toBeLessThanOrEqual(190); expect(body).not.toMatch(/\$/)
    const t = readLink('report', token)!; expect(t).toMatchObject({ businessId: B, id: R }); expect(linkDay(t.version)).toBe('2026-12-27')
    expect(linkDay(t.version, Date.parse('2027-01-20'))).toBeNull(); expect(readLink('report', (token[0] === 'A' ? 'B' : 'A') + token.slice(1))).toBeNull(); expect(readLink('pay', token)).toBeNull()
  })
  it('when it cannot be written down first, no text goes', async () => {
    h.db.from = () => { throw new Error('down') }; expect(await sendOnce(B, W, 'sms', '+61412345678', async () => { h.texts.push(['x', 'x']); return { ok: true } })).toBe('not_written'); expect(h.texts).toEqual([])
  })
})
describe('M267 what became of it, and sending again', () => {
  it('a failure says why, and two taps on Send again are one send', async () => {
    h.smsOk = false; await saveExtra(B, R, { push: false, sms: [{ name: '', phone: '0412345678' }] }); await runSendScheduledReports()
    const d = (await loadDeliveries(B)).find(x => x.way === 'sms')!; expect(stateWords(d, Date.now()).words).toBe('Failed: the text account has run out of credit')
    h.smsOk = true; const go = () => sendAgain(B, d.id, 'Sip', async () => ({ ok: true })), [a, b] = await Promise.all([go(), go()])
    expect([a, b].filter(x => 'ok' in x)).toHaveLength(1); expect(h.texts).toHaveLength(2); expect(await go()).toMatchObject({ status: 409 })
  })
  const d: Delivery = { id: 'd', ...W, way: 'sms', to: '+61', state: 'sending', at: '2026-12-26T20:00:00Z', note: null, ref: null, checked_at: null, go: 1 }
  it('never says arrived unless the sender did', () => {
    const now = Date.parse(d.at); expect(stateWords({ ...d, state: 'sent' }, now).words).toMatch(/Not known yet/); expect(stateWords(d, now + 3600e3).words).toMatch(/Cut off/)
    expect(textReceipt({ status_code: '201', status_text: 'Success: Message received on handset.', error_code: null })).toEqual({ state: 'arrived', note: null }); expect(textReceipt(null)).toBeNull(); expect(textReceipt({ status_text: 'Queued' })).toBeNull(); expect(emailEvent('sent')).toBeNull(); expect(emailEvent('bounced')).toMatchObject({ state: 'failed' })
    expect(settled([{ ...d, state: 'arrived' }], 'd', { state: 'sent' })[0].state).toBe('arrived'); expect(claimed([d], { ...d, id: 'e' })).toBeNull(); expect(claimed([d], { ...d, go: 2 })).toHaveLength(2)
    expect(textFor('Sip', 'Weekly', reportLink(B, R, W.day))).toMatch(/^Sip: your report "Weekly" is ready\. /); expect(whyFailed('xyz_ERR')).toBe('the sender refused it')
  })
})
