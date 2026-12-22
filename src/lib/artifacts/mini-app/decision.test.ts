import { describe, it, expect } from 'vitest'
import { ariaExpr } from './expr'
import { checkDecision, contradicts, hiddenNumbers, mayPreset, normaliseDecision, ownerNumbers, settleDecision, toModelSpec } from './decision'
import { decisionCore } from './decision-core'
import { matchProducts, addDecisionFacts, type DecisionSource } from './decision-facts'
import { detectDecisionTool, lastToolId, looksLikeToolChange } from './decision-route'
import { toExcel } from './decision-xlsx'
import { answerAt, buildFixtureTool, decisionHarness } from './eval-compute'
import { toolAppHtml } from './runtime'
import { normaliseToolApp } from './spec'
import { PALETTES } from '../design/tokens'
import { NO_NETWORK_CSP } from '../preview'
import { TurnLedger } from '@/lib/aria/evidence/ledger'
import { BOTTLE_SHOP, SIM_SPECS } from '@/lib/aria/evals/ask/sim-specs'
import type { ArtifactLedger } from '../types'

const spec = (id: string) => SIM_SPECS.find(s => s.id === id)!
const LEDGER = (figures: ArtifactLedger['figures'] = {}): ArtifactLedger => ({ business_id: 'b', business_name: 'T', generated_at: '2026-12-20T03:00:00Z', figures, tables: {}, unknown: [] })
const mini = (over: Record<string, unknown> = {}) => ({
  title: 'T', fields: [{ key: 'gain_in', label: 'Extra sales', type: 'money', role: 'lever', start: 50, min: 0, max: 100 }, { key: 'spend', label: 'Extra spend', type: 'money', role: 'lever', start: 20, min: 0, max: 100 }],
  outputs: [{ key: 'net', label: 'Net gain', formula: 'gain_in - spend', unit: 'AUD' }], primary: 'net',
  verdict: [{ when: 'net > 0', answer: 'Yes', text: 'You are {{net}} ahead.', tone: 'good' }, { when: 'else', answer: 'No', text: 'You are {{abs:net}} behind.', tone: 'bad' }], ...over,
})

describe('who may set a number', () => {
  it('a business fact never takes a number from the model; it starts blank', () => {
    const r = normaliseDecision(mini({ fields: [...mini().fields, { key: 'wage', label: 'Hourly wage', type: 'money', role: 'lever', start: 31 }, { key: 'covers', label: 'Customers an hour', type: 'number', role: 'assumption', start: 12 }, { key: 'sup', label: 'Super rate', type: 'percent', role: 'assumption', start: 12 }] }), 'q', LEDGER())
    const by = Object.fromEntries(r.app.fields.map(f => [f.key, f]))
    expect([by.wage!.start, by.covers!.start, by.sup!.start]).toEqual([undefined, undefined, undefined])
    expect(by.wage!.role).toBe('record')
    expect(r.notes).toHaveLength(3); expect(r.problems).toEqual([]) // already safe: no second model call for this
  })
  it('a preset may not set a business fact either', () => {
    const r = normaliseDecision(mini({ fields: [...mini().fields, { key: 'rent', label: 'Rent a week', type: 'money', role: 'record' }], scenarios: [{ key: 'a', label: 'High', values: { rent: 900, spend: 60 } }] }), 'q', LEDGER())
    expect(r.app.decision!.scenarios[0]!.values).toEqual({ spend: 60 })
  })
  it('the owner\'s own number is used, and labelled as theirs', () => {
    const r = normaliseDecision(mini({ fields: [...mini().fields, { key: 'rent', label: 'Rent a week', type: 'money', role: 'record', start: 1200 }] }), 'q', LEDGER(), [], x => x, ownerNumbers('rent would be $1,200 a week'))
    expect(r.app.fields[2]).toMatchObject({ start: 1200, source: { key: 'owner' } })
  })
  it('a ledger value carries its source; an unknown one is blank; a wrong unit is refused', () => {
    const fig = (key: string, value: number | null, unit: 'AUD' | 'percent') => ({ [key]: { key, label: key, value, unit, source_id: 's', as_of: '2026-12-20T00:00:00Z' } })
    const l = LEDGER({ ...fig('avg', 15, 'AUD'), ...fig('cost_x', null, 'AUD'), ...fig('pc', 40, 'percent') })
    const r = normaliseDecision(mini({ fields: [{ key: 'a', label: 'Average sale', type: 'money', from: 'avg' }, { key: 'b', label: 'Unit cost', type: 'money', from: 'cost_x', start: 2 }, { key: 'c', label: 'Fee', type: 'money', from: 'pc' }] }), 'q', l)
    expect(r.app.fields.map(f => f.start)).toEqual([15, undefined, undefined])
    expect(r.app.fields[1]!.from).toBe('cost_x') // asked for again on refresh
  })
  it('mayPreset', () => {
    expect(mayPreset({ label: 'Extra opening hours', type: 'number', role: 'lever' })).toBe(true)
    expect(mayPreset({ label: 'New price', type: 'money', role: 'lever' })).toBe(true)
    expect(mayPreset({ label: 'Customers you might lose', type: 'percent', role: 'assumption' })).toBe(true)
    expect(mayPreset({ label: 'Average unit cost', type: 'money', role: 'lever' })).toBe(false)
  })
  it('a number hidden in a formula or a cut-off is refused', () => {
    expect(hiddenNumbers('hours * 32.5 * 52 / 100')).toEqual([32.5])
    expect(hiddenNumbers('round(a * 7, 4)')).toEqual([])
    const r = normaliseDecision(mini({ outputs: [...mini().outputs, { key: 'x', label: 'Wages', formula: 'spend * 28.6', unit: 'AUD' }, { key: 'y', label: 'Built on it', formula: 'x * 2', unit: 'AUD' }] }), 'q', LEDGER())
    expect(r.app.outputs.map(o => o.key)).toEqual(['net'])
    expect(r.problems.join(' ')).toMatch(/hides the number 28\.6/)
  })
})

describe('the engine', () => {
  const app = normaliseDecision(mini(), 'q', LEDGER()).app
  it('blank is not zero: a missing input is named and no answer is given', () => {
    const a = answerAt(app, { spend: null })
    expect(a).toMatchObject({ state: 'need', answer: null, missing: ['Extra spend'] })
    expect(a.values.net).toBeNull()
  })
  it('the else rule is never reached just because something is blank', () => {
    const b = normaliseDecision(mini({ verdict: [{ when: 'net > 0 && spend > 1', answer: 'Yes', text: 'Go.', tone: 'good' }, { when: 'else', answer: 'No', text: 'Stop.', tone: 'bad' }] }), 'q', LEDGER()).app
    expect(answerAt(b, { gain_in: null }).state).toBe('need')
  })
  it('an output built with if() is unknown while its inputs are blank, not the else branch', () => {
    const t = normaliseDecision(spec('cafe-second-barista').reply, 'q', LEDGER()).app
    expect(answerAt(t).values).toMatchObject({ net: null, runway: null })
  })
  it('finds the turning point of the answer and the break-even', () => {
    const core = decisionCore(app)
    const f = core.flips(core.start())
    expect(f.find(x => x.key === 'spend')).toMatchObject({ dir: 1, at: 50, to: 1 })
    expect(answerAt(app, { spend: f.find(x => x.key === 'spend')!.at }).answer).toBe('No')
    expect(core.solve(core.start(), { field: 'spend', output: 'net', target: '0' })).toBeCloseTo(50, 6)
    expect(core.solve({ gain_in: 500, spend: 1 }, { field: 'spend', output: 'net', target: '0' })).toBeNull()
  })
  it('pow() and division by zero never give Infinity', () => {
    expect(ariaExpr('pow(0, 0 - 1)').evaluate({ values: {}, groups: {} })).toBeNull()
    expect(ariaExpr('1 / 0').evaluate({ values: {}, groups: {} })).toBeNull()
  })
})

describe('the self-check', () => {
  it('catches an answer that cannot change, a dead input and a sentence that contradicts its number', () => {
    const same = normaliseDecision(mini({ verdict: [{ when: 'net > 1000', answer: 'Yes', text: 'Go.' }, { when: 'else', answer: 'No', text: 'Stop.' }] }), 'q', LEDGER()).app
    expect(checkDecision(same).fatal.join(' ')).toMatch(/the same whatever/)
    const wrong = normaliseDecision(mini({ fields: [...mini().fields, { key: 'dead', label: 'Unused', type: 'number', role: 'lever', start: 1 }], verdict: [{ when: 'spend > 2', answer: 'Yes', text: 'You are {{net}} ahead.', tone: 'good' }, { when: 'else', answer: 'No', text: 'Leave it.', tone: 'bad' }] }), 'q', LEDGER()).app
    const c = checkDecision(wrong)
    expect(c.contradicting).toEqual([0]); expect(c.unused).toEqual(['dead'])
    const s = settleDecision(wrong)
    expect(s.app.decision!.verdict[0]).toMatchObject({ text: 'Net gain: {{net}}.', tone: 'neutral' })
    expect(s.app.fields.map(f => f.key)).not.toContain('dead')
    expect(s.app.decision!.layout.flatMap(b => (b.block === 'inputs' ? b.keys : []))).not.toContain('dead')
  })
  it('reads the direction of a sentence', () => {
    const app = normaliseDecision(mini(), 'q', LEDGER()).app
    expect(contradicts(app, 'You are {{net}} ahead.', { net: -5 })).toBe('net')
    expect(contradicts(app, 'You are {{abs:net}} behind.', { net: -5 })).toBeNull()
    expect(contradicts(app, 'You lose {{net}} a week.', { net: -5 })).toBe('net')
    expect(contradicts(app, 'You lose {{net}} a week.', { net: 5 })).toBe('net')
  })
  it('every fixture passes at every preset and extreme, with real numbers throughout', () => {
    for (const s of SIM_SPECS) {
      const r = normaliseDecision(s.reply, s.question, LEDGER())
      const c = checkDecision(r.app)
      expect(c.fatal, s.id).toEqual([]); expect(c.contradicting, s.id).toEqual([]); expect(c.probes).toBeGreaterThan(170)
    }
  })
})

describe('facts for the question', () => {
  it('finds the product or the range the owner means', () => {
    expect(matchProducts('should I shift pale ale slabs across', BOTTLE_SHOP.products).products.map(p => p.id)).toEqual(['l3'])
    expect(matchProducts('a mixed six on wine', BOTTLE_SHOP.products)).toMatchObject({ category: 'Wine' })
    expect(matchProducts('should I buy a new van', BOTTLE_SHOP.products)).toEqual({ products: [], category: null })
  })
  it('an uncosted product makes the average cost unknown, and a short sales window makes weekly sales unknown', () => {
    const src: DecisionSource = { window: { start: '2026-12-18', end: '2026-12-20', days: 3 }, products: BOTTLE_SHOP.products.map(p => (p.id === 'l2' ? { ...p, cost: null, cost_source: 'unknown' } : p)) }
    const l = LEDGER(); addDecisionFacts(l, new TurnLedger('t'), 'wine deal', src)
    expect(l.figures.category_cost_wine!.value).toBeNull()
    expect(l.figures.category_weekly_wine!.value).toBeNull()
    expect(l.figures.average_sale!.value).toBeNull()
  })
})

describe('draft, repair, change, refresh', () => {
  it('a good first draft is one cheap call', async () => {
    const t = await buildFixtureTool(spec('cafe-drop-toastie'))
    expect(t.calls.map(c => c.model)).toEqual(['haiku']); expect(t.outcome.status).toBe('ready')
    expect(t.outcome.formats).toEqual(expect.arrayContaining(['html', 'xlsx']))
  })
  it('a faulty draft goes back once, to the stronger tier, with the faults named', async () => {
    const s = spec('cafe-drop-toastie')
    const bad = { ...s.reply, outputs: (s.reply.outputs as Record<string, unknown>[]).map(o => (o.key === 'time_saved' ? { ...o, formula: 'sold * 4.5 / 60 * wage' } : o)) }
    const t = await buildFixtureTool({ ...s, replies: [bad, s.reply] })
    expect(t.calls.map(c => c.model)).toEqual(['haiku', 'sonnet'])
    expect(t.calls[1]!.problems.join(' ')).toMatch(/hides the number 4\.5/)
    expect(t.outcome.status).toBe('ready'); expect(t.html).not.toContain('4.5 /')
  })
  it('two unusable drafts are recorded as failed, never shown', async () => {
    const t = await buildFixtureTool({ ...spec('cafe-drop-toastie'), replies: [{ title: 'x' }, { title: 'y' }] })
    expect(t.outcome.status).toBe('failed'); expect(t.html).toBeNull(); expect(t.calls).toHaveLength(2)
  })
  it('"add a weekend penalty rate" sends the current tool in the writer\'s format and makes version 2', async () => {
    const s = spec('convenience-late-trade'), h = decisionHarness(s)
    await h.create()
    const next = { ...s.reply, fields: [...(s.reply.fields as unknown[]), { key: 'penalty', label: 'Weekend penalty rate', type: 'percent', role: 'record', start: 25, min: 0, max: 150 }], outputs: (s.reply.outputs as Record<string, unknown>[]).map(o => (o.key === 'cost_week' ? { ...o, formula: 'week_hours * (people * wage * (1 + penalty / 100) + overheads)' } : o)) }
    const r = await h.edit('add a weekend penalty rate of 25%', next)
    expect(r.ok && r.outcome.versionNo).toBe(2)
    expect(h.calls[1]).toMatchObject({ prior: true, instruction: 'add a weekend penalty rate of 25%' })
    expect(h.app()!.fields.find(f => f.key === 'penalty')).toMatchObject({ start: 25, source: { key: 'owner' } })
    // and it is still the owner's after a refresh, which costs nothing
    h.state.facts = { ...s.facts, takings: { last_28d: { revenue: 72800, transaction_count: 3640 } } }
    const f = await h.refresh()
    expect(f.ok && f.outcome.status).toBe('partial') // names what the tool leaves out
    expect(h.calls).toHaveLength(2)
    expect(h.app()!.fields.find(x => x.key === 'spend')!.start).toBe(20)
    expect(h.app()!.fields.find(x => x.key === 'penalty')!.start).toBe(25)
  })
  it('a stored tool reads back to itself', () => {
    for (const s of SIM_SPECS) { const a = normaliseDecision(s.reply, s.question, LEDGER()).app; expect(normaliseDecision(toModelSpec(a), s.question, LEDGER()).app).toEqual(a) }
  })
})

describe('the page and the spreadsheet', () => {
  it('is sealed, self-contained and escapes the spec; an ordinary mini-app carries none of it', async () => {
    const t = await buildFixtureTool(spec('liquor-mixed-six'))
    expect(t.html).toContain(NO_NETWORK_CSP); expect(t.html).not.toMatch(/fetch\(|XMLHttpRequest|localStorage|<script src/)
    expect(t.html!.match(/<script>/g)).toHaveLength(1)
    const src = t.html!.slice(t.html!.lastIndexOf('<script>') + 8, t.html!.lastIndexOf('</script>'))
    expect(() => new Function(src)).not.toThrow()
    const plain = toolAppHtml(normaliseToolApp({ fields: [{ key: 'a', type: 'number' }] }, 'T'), { businessName: null, palette: PALETTES.aria, products: [], productsAsOf: null })
    expect(plain).not.toContain('decisionUi'); expect(plain).toContain('function fmt(')
  })
  it('spreadsheet results are live formulas guarded against blanks', async () => {
    const t = await buildFixtureTool(spec('liquor-cool-room'))
    const { default: Excel } = await import('exceljs')
    const wb = new Excel.Workbook(); await wb.xlsx.load(t.xlsx! as unknown as ArrayBuffer)
    const ws = wb.getWorksheet('Decision')!
    const f: string[] = []; ws.eachRow(r => r.eachCell(c => { if (c.formula) f.push(c.formula) }))
    expect(f.length).toBeGreaterThanOrEqual(7)
    expect(f.some(x => x.includes('POWER('))).toBe(true); expect(f.some(x => /^IF\(COUNT\(/.test(x))).toBe(true)
    expect(ws.getCell('B4').result).toBe('Fill in the yellow cells that are blank')
    expect(wb.getWorksheet('What-ifs')).toBeTruthy()
  })
  it('translates every operator', () => {
    const x = (s: string) => toExcel(ariaExpr(s).ast, k => k.toUpperCase())
    expect(x('if(a >= 1 && !b, max(a, 2), ceil(a / 7))')).toBe('IF(AND((A>=1),NOT(B)),MAX(A,2),(-INT(-((A/7)))))')
    expect(x('a != b || a == 1')).toBe('OR((A<>B),(A=1))')
  })
})

describe('words or a tool', () => {
  it.each(SIM_SPECS.map(s => s.question))('tool: %s', q => expect(detectDecisionTool(q)).toBe('tool'))
  it.each([
    'What did I take today?', 'Should I order more milk?', 'Which products should I reorder this week?', 'How do I change a price?', 'What should I set up first?',
    'Is the brownie gluten free?', 'Should I refund this customer?', 'Just tell me, should I hire another casual?', 'Put coffee prices up 5%', 'Why are sales down this week?',
    'I got an email from the ATO, should I pay it?', 'Is it busy?', 'Who should I roster on Friday?', 'What is my margin on wine?', 'Should I be worried?',
  ])('words: %s', q => expect(detectDecisionTool(q)).toBeNull())
  it('a decision with no lever it knows is checked, not assumed', () => expect(detectDecisionTool('Should we keep going with the community sponsorship next season?')).toBe('maybe'))
  it('a change is recognised, a real action is not', () => {
    expect(looksLikeToolChange('add a weekend penalty rate', false)).toBe(true)
    expect(looksLikeToolChange('Also include the cost of packaging', false)).toBe(true)
    expect(looksLikeToolChange('change the flat white price to $6', true)).toBe(false)
    expect(looksLikeToolChange('What did I take today?', false)).toBe(false)
    expect(looksLikeToolChange('make me a menu', false)).toBe(false)
  })
  it('only the last reply counts', () => {
    const id = 'a0000000-0000-4000-8000-000000000051'
    expect(lastToolId([{ role: 'user', content: 'x' }, { role: 'assistant', content: 'Here [DELIVERABLE:' + id + ']' }])).toBe(id)
    expect(lastToolId([{ role: 'assistant', content: '[DELIVERABLE:' + id + ']' }, { role: 'user', content: 'y' }, { role: 'assistant', content: 'Sales were fine.' }])).toBeNull()
  })
})
