import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

/** M24 — ONE REPORT, ONE EMAIL, however many times and however closely together the daily job runs. No PDF is made and nothing is sent: both ends are stand-ins. */
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, pdf: async () => new Uint8Array([1]) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@sparticuz/chromium', () => ({ default: { args: [], executablePath: async () => '/x' } }))
vi.mock('puppeteer-core', () => ({ default: { launch: async () => ({ newPage: async () => ({ setContent: async () => {}, pdf: () => h.pdf() }), close: async () => {} }) } }))
import { runSendScheduledReports } from './send-scheduled-reports'

const mails: Array<{ key: string; to: string[] }> = []
const PDF = { id: 'p1', business_id: 'b1', label: 'Weekly', frequency: 'weekly', day_of_week: 1, day_of_month: null, send_hour_aest: 6, recipients: [{ name: 'O', email: 'o@example.com' }], page_path: '/pos', include_share_link: false, is_active: true, next_send_at: '2026-12-26T19:00:00+00:00', last_sent_at: null }
const DAILY = { id: 'a1', business_id: 'b1', name: 'Daily', report_type: 'daily_summary', frequency: 'daily', send_on_days: [1, 2, 3, 4, 5, 6, 7], recipients: ['o@example.com'], is_active: true, last_sent_at: '2026-12-25T20:00:00.000Z' }

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-26T20:00:05Z'), toFake: ['Date'] })
  mails.length = 0
  h.pdf = async () => new Uint8Array([1])
  h.db = schemaDb({ businesses: [{ id: 'b1', name: 'Sip', trading_name: 'Sip', city: 'Melbourne' }], scheduled_pdf_reports: [{ ...PDF }], aria_scheduled_reports: [{ ...DAILY }], pos_sales: [] })
  vi.stubEnv('RESEND_API_KEY', 're_stand_in')
  vi.stubGlobal('fetch', vi.fn(async (_u: string, i: { headers: Record<string, string>; body: string }) => { mails.push({ key: i.headers['Idempotency-Key'], to: JSON.parse(i.body).to }); return new Response('{}') }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const pdfRow = () => h.db.tables.scheduled_pdf_reports[0]
const dailyRow = () => h.db.tables.aria_scheduled_reports[0]

describe('M24 — the daily reports, started twice', () => {
  it('two runs at the same moment send each report once', async () => {
    const both = await Promise.all([runSendScheduledReports(), runSendScheduledReports()])
    expect(mails).toHaveLength(2)
    expect(new Set(mails.map(m => m.key))).toEqual(new Set(['scheduled-pdf/p1/2026-12-26', 'aria-scheduled/a1/2026-12-26']))
    expect(both[0].sent + both[1].sent).toBe(2)
  })
  it('and again straight afterwards: nothing more', async () => {
    await runSendScheduledReports(); await runSendScheduledReports()
    expect(mails).toHaveLength(2)
    expect(String(pdfRow().next_send_at) > '2026-12-27').toBe(true)
    expect(pdfRow().last_sent_at).toBe('2026-12-26T20:00:05.000Z')
  })
  it('killed while it makes the PDF: a second run at once sends nothing, and the report comes due again by itself', async () => {
    h.pdf = () => new Promise(() => {})
    void runSendScheduledReports()
    await new Promise(r => setTimeout(r, 20))
    h.pdf = async () => new Uint8Array([1])
    await runSendScheduledReports()
    expect(mails.filter(m => m.key.startsWith('scheduled-pdf'))).toHaveLength(0)
    vi.setSystemTime(new Date('2026-12-27T20:00:05Z'))
    await runSendScheduledReports()
    expect(mails.filter(m => m.key.startsWith('scheduled-pdf'))).toHaveLength(1)
  })
})

describe('M24 — a report that could not be made is given back, as before', () => {
  it('both rows are exactly as they were, so the next run tries again', async () => {
    h.pdf = async () => { throw new Error('no browser') }
    await runSendScheduledReports()
    expect(mails).toHaveLength(0)
    expect(pdfRow().next_send_at).toBe(PDF.next_send_at)
    expect(dailyRow().last_sent_at).toBe(DAILY.last_sent_at)
    h.pdf = async () => new Uint8Array([1])
    expect((await runSendScheduledReports()).sent).toBe(2)
  })
  it('if a report cannot be claimed it is not sent', async () => {
    h.db.fail['scheduled_pdf_reports:update'] = 'down'
    await runSendScheduledReports()
    expect(mails.map(m => m.key)).toEqual(['aria-scheduled/a1/2026-12-26'])
  })
})
