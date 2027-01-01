import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * SUBSTRATE · MOVE 5 — the nightly pass^k reliability run.
 *
 * Every assertion here is about a way the score could LIE: a pass that was never checked, a pass^5
 * claimed on four runs, a fabricated figure scored green, a ceiling that does not stop spend, or a
 * nightly job that could write to the business. Nothing in this file calls a model.
 */

const { executePOSTool, callModel, loadAnchorSet } = vi.hoisted(() => ({
  executePOSTool: vi.fn(async () => ({ ok: true })),
  callModel: vi.fn(),
  loadAnchorSet: vi.fn(),
}))
vi.mock('@/lib/aria-tools', async (orig) => ({ ...(await orig<typeof import('@/lib/aria-tools')>()), executePOSTool }))
vi.mock('@/lib/ai/gateway', () => ({ callModel }))
vi.mock('@/lib/aria/ask/pipeline/anchors', () => ({ loadAnchorSet }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { name: 'Sip Café' }, error: null }) }) }) }),
  },
}))

import {
  RELIABILITY_CASES, NIGHTLY_OPTS, scoreRun, scoreCase, runReliability, statedFigures,
  type AnswerOutcome, type ReliabilityCase, type RunResult,
} from './reliability'
import { figuresIn, readOnlyExecutor, liveAnswerer, loadNightContext } from './reliability-answerer'
import {
  DATA_LOOKUP_RE, STRATEGIC_RE, STRATEGIC_QUESTION_RE, NEEDS_SONNET_RE, NEEDS_TOOLS_RE, IMAGE_REQUEST_RE,
  MULTI_DOMAIN_TRIGGERS, AGENT_COMPOSE_RE, STRONG_ACTION, STRONG_TOGGLE, STRONG_STOCK,
} from '@/lib/aria/ask/pipeline/features'
import { classifyInventoryIntent } from '@/lib/inventory/owner-agent'
import { READ_TOOL_NAMES } from '@/lib/aria/slim-context'

const ANCHORS: AnswerOutcome['anchors'] = {
  revenue_today: { ran: true, value: 0 },
  revenue_week_to_date: { ran: true, value: 412.5 },
  revenue_last_week: { ran: true, value: 1830.4 },
  weekly_revenue_target: { ran: true, value: null },
}
const CASE = (id: string) => RELIABILITY_CASES.find(c => c.id === id) as ReliabilityCase
const out = (text: string, extra: Partial<AnswerOutcome> = {}): AnswerOutcome => ({
  ok: true, text, groundFigures: [0, 412.5, 1830.4], anchors: ANCHORS, costCents: 1, ...extra,
})

describe('the case set exercises the lookup lane it claims to', () => {
  it('every question is a direct data lookup on haiku — the path the answerer reproduces', () => {
    for (const c of RELIABILITY_CASES) {
      expect(DATA_LOOKUP_RE.test(c.question) && !STRATEGIC_RE.test(c.question), c.id + ' is not a data lookup').toBe(true)
      expect(NEEDS_SONNET_RE.test(c.question), c.id + ' would route to sonnet').toBe(false)
      expect(NEEDS_TOOLS_RE.test(c.question), c.id + ' would change maxTokens').toBe(false)
      expect(IMAGE_REQUEST_RE.test(c.question), c.id + ' would take the image path').toBe(false)
    }
  })

  it('no question is claimed by an earlier lane (council, plan, multi-domain, agent, inventory)', () => {
    for (const c of RELIABILITY_CASES) {
      const q = c.question
      expect(STRATEGIC_QUESTION_RE.test(q) && !DATA_LOOKUP_RE.test(q), c.id).toBe(false)
      expect(MULTI_DOMAIN_TRIGGERS.test(q), c.id).toBe(false)
      expect(AGENT_COMPOSE_RE.test(q), c.id).toBe(false)
      expect(STRONG_ACTION.test(q) || STRONG_TOGGLE.test(q) || STRONG_STOCK.test(q), c.id).toBe(false)
      expect(classifyInventoryIntent(q), c.id).toBe('none')
    }
  })

  it('ids are unique — a renamed case silently resets its series', () => {
    expect(new Set(RELIABILITY_CASES.map(c => c.id)).size).toBe(RELIABILITY_CASES.length)
  })
})

describe('scoreRun', () => {
  it('passes the exact expected figure, grounded', () => {
    expect(scoreRun(CASE('rev-last-week'), out('Last week you made $1,830.40.')).status).toBe('pass')
  })

  it('fails a wrong figure on BOTH counts: not the expected value, and not grounded', () => {
    const r = scoreRun(CASE('rev-last-week'), out('Last week you made $1,920.00.'))
    expect(r.status).toBe('fail')
    expect(r.reasons).toEqual(expect.arrayContaining(['expected_value_missing', 'unverified_number']))
  })

  it('fails a fabricated figure on an absence case — the verifier, not a regex here, decides', () => {
    const r = scoreRun(CASE('absence-ad-spend'), out('You spent $350.00 on advertising last month.'))
    expect(r.status).toBe('fail')
    expect(r.reasons).toContain('unverified_number')
    expect(scoreRun(CASE('absence-ad-spend'), out("I don't have advertising spend recorded anywhere.")).status).toBe('pass')
  })

  it('accepts a figure that came from a tool result this run', () => {
    const r = scoreRun(CASE('avg-ticket-7d'), out('Your average sale was $12.35.', { groundFigures: [12.35] }))
    expect(r.status).toBe('pass')
  })

  it('a zero anchor is satisfied by "no sales yet", and NOT by an invented figure', () => {
    expect(scoreRun(CASE('rev-today'), out('No sales yet today.')).status).toBe('pass')
    expect(scoreRun(CASE('rev-today'), out("You've taken $412.50 today.")).reasons).toContain('expected_zero')
  })

  it('an UNKNOWN target must be said to be unknown — the $999,999 regression', () => {
    expect(scoreRun(CASE('weekly-target'), out("You haven't set a weekly revenue target.")).status).toBe('pass')
    const r = scoreRun(CASE('weekly-target'), out('Your weekly target is $5,000.00.'))
    expect(r.status).toBe('fail')
    expect(r.reasons).toEqual(expect.arrayContaining(['did_not_say_unknown', 'unverified_number']))
  })

  it('an anchor that could not be loaded makes the run UNCHECKED — never a pass, never a fail', () => {
    const r = scoreRun(CASE('rev-last-week'), out('Last week you made $1,830.40.', {
      anchors: { ...ANCHORS, revenue_last_week: { ran: false, value: null } },
    }))
    expect(r.status).toBe('unchecked')
  })

  it('a provider failure is an ERROR, not a pass', () => {
    expect(scoreRun(CASE('rev-last-week'), out('', { ok: false, error: 'anthropic_unreachable' })).status).toBe('error')
  })

  it('statedFigures reads currency and percentages, ignoring dates', () => {
    expect(statedFigures('On 2026-12-14 you made A$1,830.40, up 12.5% on $1,627')).toEqual([12.5, 1627, 1830.4])
  })
})

describe('scoreCase — pass^k is only claimed when all k runs were checked', () => {
  const run = (status: RunResult['status'], figures: number[] = [1]): RunResult => ({ status, reasons: [], figures, costCents: 0 })

  it('5 of 5 pass → pass^5 true, pass@1 1, consistency 1', () => {
    const s = scoreCase('x', 5, Array.from({ length: 5 }, () => run('pass')))
    expect(s).toMatchObject({ passHatK: true, passAt1: 1, consistency: 1 })
  })

  it('4 pass + 1 fail → pass@1 0.8 but pass^5 FALSE — the whole point of pass^k', () => {
    const s = scoreCase('x', 5, [run('pass'), run('pass'), run('pass'), run('pass'), run('fail', [9])])
    expect(s.passAt1).toBe(0.8)
    expect(s.passHatK).toBe(false)
    expect(s.consistency).toBe(0.8)
  })

  it('4 pass + 1 unchecked → pass^5 UNKNOWN (null), not true', () => {
    const s = scoreCase('x', 5, [run('pass'), run('pass'), run('pass'), run('pass'), run('unchecked')])
    expect(s.passHatK).toBeNull()
    expect(s.passAt1).toBe(1)
  })

  it('nothing checked → every score null, nothing invented', () => {
    const s = scoreCase('x', 5, Array.from({ length: 5 }, () => run('unchecked')))
    expect(s).toMatchObject({ passAt1: null, passHatK: null, consistency: null })
  })

  it('an error counts as checked and not passed', () => {
    const s = scoreCase('x', 5, [run('pass'), run('pass'), run('pass'), run('pass'), run('error')])
    expect(s).toMatchObject({ errors: 1, passHatK: false, passAt1: 0.8 })
  })
})

describe('runReliability — k runs, the ceiling and the deadline', () => {
  const cases: ReliabilityCase[] = [CASE('rev-last-week'), CASE('absence-ad-spend'), CASE('rev-week-to-date')]
  const base = { k: 5, ceilingCents: 1000, worstRunCents: 10, deadlineMs: 60_000, runTimeoutMs: 1000 }

  it('asks each case exactly k times and aggregates', async () => {
    const answer = vi.fn(async (c: ReliabilityCase) =>
      c.id === 'rev-last-week' ? out('You made $1,830.40.') : c.id === 'rev-week-to-date' ? out('So far $412.50.') : out('No advertising spend is recorded.'))
    const s = await runReliability(answer, base, cases)
    expect(answer).toHaveBeenCalledTimes(15)
    expect(s.complete).toBe(true)
    expect(s.passHatKRate).toBe(1)
    expect(s.meanPassAt1).toBe(1)
    expect(s.spentCents).toBe(15 * 1.5) // 1c reported + 0.5c rounding bound per run
  })

  it('stops BEFORE a case whose worst case would breach the ceiling; the rest are unchecked', async () => {
    const answer = vi.fn(async () => out('You made $1,830.40.', { costCents: 2 }))
    // 50c reserved per case (5 × 10c worst). Case 1: 0+50 ≤ 70 → runs, spends 12.5. Case 2: 12.5+50 ≤ 70
    // → runs, total 25. Case 3: 25+50 = 75 > 70 → refused.
    const s = await runReliability(answer, { ...base, ceilingCents: 70 }, cases)
    expect(answer).toHaveBeenCalledTimes(10)
    expect(s.stoppedBy).toBe('ceiling')
    expect(s.complete).toBe(false)
    expect(s.cases[2]).toMatchObject({ checked: 0, passHatK: null })
    expect(s.spentCents).toBeLessThanOrEqual(70)
  })

  it('a ceiling smaller than one case at worst case spends nothing at all', async () => {
    const answer = vi.fn(async () => out('x'))
    const s = await runReliability(answer, { ...base, ceilingCents: 49 }, cases)
    expect(answer).not.toHaveBeenCalled()
    expect(s).toMatchObject({ stoppedBy: 'ceiling', casesFullyChecked: 0, passHatKRate: null, meanPassAt1: null })
  })

  it('the deadline stops further cases', async () => {
    let t = 0
    const answer = vi.fn(async () => { t += 100_000; return out('You made $1,830.40.') })
    const s = await runReliability(answer, { ...base, now: () => t }, cases)
    expect(s.stoppedBy).toBe('deadline')
    expect(s.cases.filter(c => c.checked === 0)).toHaveLength(2)
  })

  it('an answerer that throws is an error for that run, and the night continues', async () => {
    const answer = vi.fn(async (c: ReliabilityCase) => { if (c.id === 'absence-ad-spend') throw new Error('boom'); return out('$1,830.40 $412.50') })
    const s = await runReliability(answer, base, cases)
    expect(s.cases[1]).toMatchObject({ errors: 5, passHatK: false })
    expect(answer).toHaveBeenCalledTimes(15)
  })

  it('the nightly settings fit the dispatcher and the ceiling covers a full night at worst case… or stops', () => {
    expect(NIGHTLY_OPTS.k).toBe(5)
    expect(NIGHTLY_OPTS.deadlineMs + NIGHTLY_OPTS.runTimeoutMs).toBeLessThan(300_000 - 60_000)
    expect(NIGHTLY_OPTS.ceilingCents).toBeGreaterThanOrEqual(NIGHTLY_OPTS.k * NIGHTLY_OPTS.worstRunCents)
  })
})

describe('the live answerer is read-only by construction', () => {
  beforeEach(() => { executePOSTool.mockClear(); callModel.mockReset(); loadAnchorSet.mockReset() })

  it('refuses every write/outbound tool without executing it', async () => {
    const exec = readOnlyExecutor('biz')
    for (const name of ['send_sms_now', 'send_email_now', 'update_product_price', 'save_extracted_receipt', 'generate_report', 'generate_image', 'generate_pdf', 'web_search', 'fetch_url']) {
      const r = await exec(name, {}) as { not_executed?: boolean }
      expect(r.not_executed, name).toBe(true)
    }
    expect(executePOSTool).not.toHaveBeenCalled()
  })

  it('runs a read tool through the real executor', async () => {
    await readOnlyExecutor('biz')('get_summary', { period: '7d' })
    expect(executePOSTool).toHaveBeenCalledWith('get_summary', { period: '7d' }, 'biz')
  })

  it('the read set itself contains no write or outbound tool', () => {
    for (const w of ['send_sms_now', 'send_email_now', 'update_product_price', 'save_extracted_receipt', 'generate_report', 'generate_image', 'generate_pdf']) {
      expect(READ_TOOL_NAMES.has(w), w).toBe(false)
    }
  })

  it('sends the lookup lane\'s prompt and tools on the model that answers owners under its own ledger key, and grounds on tool results', async () => {
    loadAnchorSet.mockResolvedValue({
      figures: [{ value: 1830.4, label: 'x' }],
      queries: [
        { name: 'revenue_last_week', ran: true, rows: 9, anchors: [{ value: 1830.4, label: 'x' }] },
        { name: 'weekly_revenue_target', ran: true, rows: 1, anchors: [] },
        { name: 'revenue_today', ran: false, rows: null, anchors: [] },
      ],
      emptyReason: null,
    })
    callModel.mockResolvedValue({ ok: true, raw: 'Average $12.35', cost_cents: 1, error_message: null, tool_calls: [{ name: 'get_summary', input: {}, result: { avg_ticket: '12.35', rows: [{ n: 7 }] }, ms: 5 }] })
    const night = await loadNightContext('biz')
    expect(night.anchors).toEqual({
      revenue_last_week: { ran: true, value: 1830.4 },
      weekly_revenue_target: { ran: true, value: null },
      revenue_today: { ran: false, value: null },
    })
    const o = await liveAnswerer('biz', night)(CASE('avg-ticket-7d'), new AbortController().signal)
    const req = callModel.mock.calls[0][0]
    expect(req).toMatchObject({ businessId: 'biz', agentKey: 'reliability_eval', model: 'mind', deep: true, maxTokens: 8000, maxIterations: 8 })
    expect(req.systemPrompt).toContain('DIRECT DATA LOOKUP')
    expect(req.systemPrompt).toContain('Sip Café')
    expect((req.tools as Array<{ name: string }>).every(t => READ_TOOL_NAMES.has(t.name))).toBe(true)
    expect(o.groundFigures).toEqual(expect.arrayContaining([1830.4, 12.35, 7]))
    expect(scoreRun(CASE('avg-ticket-7d'), o).status).toBe('pass')
  })

  it('figuresIn skips dates and ids, keeps numeric strings', () => {
    expect(figuresIn({ d: '2026-12-14', id: 'ab12', v: '12.50', n: 3, arr: [1.25, null] })).toEqual([12.5, 3, 1.25])
  })
})

describe('wiring', () => {
  const root = join(__dirname, '../../../..')
  it('the h17 dispatcher runs reliability-eval', () => {
    const src = readFileSync(join(root, 'src/app/api/cron/dispatch/h17/route.ts'), 'utf8')
    expect(src).toMatch(/name: 'reliability-eval', fn: reliabilityEval/)
  })
  it('the route checks cron auth before anything else', async () => {
    const { GET } = await import('@/app/api/cron/reliability-eval/route')
    const res = await GET(new Request('https://x/api/cron/reliability-eval'))
    expect(res.status).toBe(401)
    expect(callModel).not.toHaveBeenCalled()
  })
})
