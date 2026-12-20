import { describe, it, expect, vi, afterEach, afterAll } from 'vitest'

/**
 * REPAIR-6 P6 — the context brain's "Week starting:" line. weekStart is the true UTC instant of the
 * VENUE's Monday 00:00; Date.toDateString() rendered it in the server's zone, so on Vercel (UTC) a
 * Melbourne Monday printed as the Sunday before. The process TZ is pinned to UTC here — Vercel's.
 */
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({ insert: async () => ({ error: null }) }) } }))
vi.mock('./business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))

const ORIGINAL_TZ = process.env.TZ
process.env.TZ = 'UTC'
const { formatWeekStartForVenue, runContextBrain } = await import('./context-brain')

// Monday 21 Dec 2026 00:00 in Melbourne (AEDT, UTC+11) = Sunday 20 Dec 13:00 UTC.
const MEL_MONDAY = new Date('2026-12-20T13:00:00Z')

afterEach(() => { vi.unstubAllGlobals(); delete process.env.GEMINI_API_KEY })

describe('REPAIR-6 P6 — the venue’s Monday prints as Monday on a UTC server', () => {
  it('formats in the venue zone, same shape as toDateString()', () => {
    expect(formatWeekStartForVenue(MEL_MONDAY, 'Australia/Melbourne')).toBe('Mon Dec 21 2026')
    // Perth Monday 00:00 (UTC+8) = Sunday 16:00 UTC
    expect(formatWeekStartForVenue(new Date('2026-12-20T16:00:00Z'), 'Australia/Perth')).toBe('Mon Dec 21 2026')
  })

  it('the prompt sent to the model says the week starts on the Monday', async () => {
    process.env.GEMINI_API_KEY = 'test-key'
    let sent = ''
    vi.stubGlobal('fetch', async (_u: string, init: { body: string }) => {
      sent = JSON.parse(init.body).contents[0].parts[0].text
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"external_factors":[],"risk_flags":[],"opportunities":[],"confidence":"low","sources_used":[]}' }] }, finishReason: 'STOP' }], usageMetadata: {} }), { status: 200 })
    })
    await runContextBrain({ trading_name: 'Sip', industry: 'cafe', city: 'Melbourne', state: 'VIC' }, MEL_MONDAY, 'biz-1')
    expect(sent).toContain('Week starting: Mon Dec 21 2026')
    expect(sent).not.toContain('Sun Dec 20')
  })
})

afterAll(() => { process.env.TZ = ORIGINAL_TZ })
