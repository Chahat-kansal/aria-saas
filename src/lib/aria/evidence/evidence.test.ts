import { describe, it, expect, vi } from 'vitest'
import { makeFakeDb } from '../snapshot/snapshot-fake-db'

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: makeFakeDb() }))

const matcher = await import('./number-matcher')
const { TurnLedger, ledgerRows, persistTurnLedger, sanitiseSourceId, MAX_RESULT_BYTES } = await import('./ledger')
const { buildTurnEvidence, withEvidence } = await import('./turn-evidence')
const { makeTurnResult } = await import('../ask/pipeline/types')
const { segmentFigures } = await import('../figure-provenance')

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3'
const TURN = '11111111-2222-4333-8444-555555555555'
const CONV = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

describe('the one number-matcher keeps BOTH legacy rules exactly', () => {
  it('relative_2pct: positive candidates only, 2% of the candidate', () => {
    expect(matcher.matchesAny(102, [100], 'relative_2pct')).toBe(true)
    expect(matcher.matchesAny(102.1, [100], 'relative_2pct')).toBe(false)
    expect(matcher.matchesAny(-100, [-100], 'relative_2pct')).toBe(true)   // exact
    expect(matcher.matchesAny(-101, [-100], 'relative_2pct')).toBe(false)  // n > 0 guard
  })
  it('symmetric_half_pct: 0.5% of the larger magnitude (floor 1)', () => {
    expect(matcher.matchFigure(100.5, [100], 'symmetric_half_pct')).toBe(100)
    expect(matcher.matchFigure(100.6, [100], 'symmetric_half_pct')).toBeNull()
    expect(matcher.matchFigure(0.004, [0], 'symmetric_half_pct')).toBe(0)  // scale floor of 1
  })
  it('isDerivedFigure is the same search (verifier.ts re-exports it)', async () => {
    const { isDerivedFigure } = await import('../verifier')
    expect(isDerivedFigure).toBe(matcher.isDerivedFigure)
    expect(isDerivedFigure(1000, [200, 5], { percent: false, decimals: 2 })).toBe(true)
    expect(isDerivedFigure(10.5, [1105, 1000], { percent: true, decimals: 1 })).toBe(true)
    expect(isDerivedFigure(37, [954, 900], { percent: true, decimals: 0 })).toBe(false)
    expect(matcher.findDerivation(1000, [200, 5], { percent: false, decimals: 2 })).toEqual({ op: 'a*b', operands: [200, 5] })
  })
})

describe('matchFiguresToLedger — every figure gets a source id or is unknown', () => {
  const ledger = [
    { sourceId: 'anchor:revenue_today', numbers: [954] },
    { sourceId: 'tool:top_products:1', numbers: [212, 106000] },
    { sourceId: 'shown_prose', numbers: [2026, 12, 20], asOperand: false },
  ]
  it('sourced, derived (with the rows of its operands), absence and unknown', () => {
    const f = matcher.matchFiguresToLedger('Today $954.00; flat whites $1,060.00 (212 sales). Total $2,014.00, nothing refunded ($0). Profit $480.', ledger)
    const by = (raw: string) => f.find(x => x.raw === raw)
    expect(by('$954.00')).toMatchObject({ status: 'sourced', sourceIds: ['anchor:revenue_today'] })
    expect(by('$1,060.00')).toMatchObject({ status: 'sourced', sourceIds: ['tool:top_products:1'] })  // cents → dollars
    expect(by('212')).toMatchObject({ status: 'sourced', kind: 'count' })
    expect(by('$2,014.00')).toMatchObject({ status: 'derived', derivation: 'a+b' })
    expect([...by('$2,014.00')!.sourceIds].sort()).toEqual(['anchor:revenue_today', 'tool:top_products:1'])
    expect(by('$0')).toMatchObject({ status: 'absence' })
    expect(by('$480')).toMatchObject({ status: 'unknown', sourceIds: [] })
  })
  it('prose numbers ground a figure but are never operands', () => {
    // 2026 + 12 = 2038 would be "derivable" if prose were an operand.
    expect(matcher.matchFiguresToLedger('$2,038', ledger)[0]!.status).toBe('unknown')
    expect(matcher.matchFiguresToLedger('$2,026', ledger)[0]!.status).toBe('sourced')
  })
  it('redactUnknownFigures replaces only the unknown figure, in place', () => {
    const text = 'You took $954.00 today and made $480 profit, up 37% on last week.'
    const { text: out, redacted } = matcher.redactUnknownFigures(text, matcher.matchFiguresToLedger(text, ledger))
    expect(out).toBe('You took $954.00 today and made unknown profit, up an unknown % on last week.')
    expect(redacted).toEqual(['$480', '37%'])
  })
})

describe('TurnLedger rows stay inside the table CHECKs', () => {
  it('source ids are sanitised and unique within the turn', () => {
    const l = new TurnLedger(TURN)
    expect(l.record({ sourceId: 'tool:get sales/today', toolName: 't', result: { a: 1 } })).toBe('tool:get_sales_today')
    expect(l.record({ sourceId: 'tool:get sales/today', toolName: 't', result: { a: 2 } })).toBe('tool:get_sales_today:2')
    expect(sanitiseSourceId('x'.repeat(100))).toHaveLength(64)
    expect(sanitiseSourceId('!!!')).toBe('source')
  })
  it('an oversized result keeps its numbers and the hash of the full original', () => {
    const l = new TurnLedger(TURN)
    const big = { rows: Array.from({ length: 30000 }, (_, i) => ({ id: 'row-' + i, v: i + 0.5 })) }
    l.record({ sourceId: 'tool:big', toolName: 'big', result: big, rowCount: 30000 })
    const [row] = ledgerRows(l, BID, null)
    expect(JSON.stringify(row!.result).length).toBeLessThanOrEqual(MAX_RESULT_BYTES)
    expect((row!.result as { _truncated: boolean })._truncated).toBe(true)
    // Numbers are capped in the STORED row (the in-memory ledger keeps all of them for matching).
    expect((row!.result as { numbers: number[] }).numbers).toContain(0.5)
    expect((row!.result as { numbers: number[] }).numbers.length).toBeLessThanOrEqual(20000)
    expect(row!.result_sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(row!.row_count).toBe(30000)
  })
  it('persist: writes rows; a foreign conversation id is stored as null; failures never throw', async () => {
    const db = makeFakeDb({ aria_conversations: [{ id: CONV, business_id: 'someone-else' }] })
    const l = new TurnLedger(TURN)
    l.record({ sourceId: 'anchor:revenue_today', toolName: 'anchor_query', result: { figures: [{ value: 954 }] } })
    expect(await persistTurnLedger(l, BID, CONV, db as never)).toBe('stored')
    const w = db.writes.find(x => x.table === 'aria_evidence_ledger')!.row as Array<{ conversation_id: string | null; turn_id: string }>
    expect(w[0]!.conversation_id).toBeNull()
    expect(w[0]!.turn_id).toBe(TURN)

    const own = makeFakeDb({ aria_conversations: [{ id: CONV, business_id: BID }] })
    await persistTurnLedger(l, BID, CONV, own as never)
    expect((own.writes[0]!.row as Array<{ conversation_id: string | null }>)[0]!.conversation_id).toBe(CONV)

    const broken = makeFakeDb({}, { fail: ['aria_evidence_ledger'] })
    const brokenInsert = { from: (t: string) => t === 'aria_evidence_ledger' ? { insert: async () => ({ error: { message: 'boom' } }) } : broken.from(t) }
    expect(await persistTurnLedger(l, BID, null, brokenInsert as never)).toBe('failed')
    expect(await persistTurnLedger(new TurnLedger(TURN), BID, null, own as never)).toBe('empty')
  })
})

describe('turn evidence → response → receipt', () => {
  it('maps the answer, adds provenance.evidence without touching other keys, and the renderer verifies from it', () => {
    const l = new TurnLedger(TURN)
    l.record({ sourceId: 'tool:sales_by_product:1', toolName: 'sales_by_product', result: { rows: [{ units: 212, revenue_cents: 106000 }] }, rowCount: 1, computedAt: '2026-12-20T03:00:00Z' })
    const r = makeTurnResult('main', { response: 'You made 212 sales of flat white for $1,060.00, and $99 of muffins.', conversation_id: CONV })
    const ev = buildTurnEvidence(l, r.text, 'how many flat whites')!
    expect(ev.turn_id).toBe(TURN)
    expect(ev.figures.map(f => [f.text, f.status])).toEqual([['212', 'sourced'], ['$1,060.00', 'sourced'], ['$99', 'unknown']])
    expect(ev.sources).toEqual([{ source_id: 'tool:sales_by_product:1', tool_name: 'sales_by_product', computed_at: '2026-12-20T03:00:00Z', row_count: 1 }])

    const out = withEvidence(r, ev)
    expect(Object.keys(out.body)).toEqual(['response', 'conversation_id', 'provenance'])
    expect(out.body.response).toBe(r.body.response)
    expect((out.body.provenance as { anchors: unknown[] }).anchors).toEqual([])

    // The answer renderer (TRUST-1 surface input) with NO anchors: before the ledger every $ figure
    // here was "untraced". Now the backed one is verified from the ledger; the unbacked one is not.
    const segs = segmentFigures(String(out.body.response), { ...(out.body.provenance as object), markUntraced: true, matchCounts: true })
    const fig = (t: string) => segs.find(s => s.kind === 'figure' && s.text === t)!
    expect(fig('$1,060.00')).toMatchObject({ tier: 'verified', evidence: { turnId: TURN, sourceIds: ['tool:sales_by_product:1'] } })
    expect(fig('$1,060.00').source).toMatch(/sales by product/)
    expect(fig('$1,060.00').receipt?.computedAt).toBe('2026-12-20T03:00:00Z')
    expect(fig('$99')).toMatchObject({ tier: 'untraced' })
  })

  it('evidence never downgrades: an anchor match keeps its label and receipt', () => {
    const segs = segmentFigures('$954.00', {
      anchors: [954], anchorLabels: { '954': 'Completed sales, today.' },
      evidence: { turn_id: TURN, figures: [{ text: '$954.00', value: 954, status: 'sourced', source_ids: ['anchor:revenue_today'] }], sources: [{ source_id: 'anchor:revenue_today', tool_name: 'anchor_query', computed_at: '2026-12-20T03:00:00Z', row_count: 3 }] },
    })
    expect(segs[0]).toMatchObject({ tier: 'verified', source: 'Completed sales, today.', evidence: { sourceIds: ['anchor:revenue_today'] } })
  })

  it('no ledger rows or no prose → no evidence (absent, not empty)', () => {
    expect(buildTurnEvidence(new TurnLedger(TURN), 'You took $5.')).toBeNull()
    const l = new TurnLedger(TURN); l.record({ sourceId: 'a', toolName: 'a', result: 1 })
    expect(buildTurnEvidence(l, '')).toBeNull()
  })
})
