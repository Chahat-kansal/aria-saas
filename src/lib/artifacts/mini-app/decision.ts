// SIM-1 — a DECISION TOOL: re-read what the model wrote into a closed shape, then prove it works.
//
// WHO MAY SET A NUMBER (GROUNDING-TEETH). A tool starts from three kinds of input and only one of them
// may carry a number the model picked:
//   record      a fact about the business. Its value comes from the data ledger by key, with its source
//               shown, or from the owner's own words, or it starts BLANK for the owner to fill in. The
//               model can never type it.
//   lever       the choice being weighed ("extra opening hours"). A starting value is a proposal.
//   assumption  how the world might react. Only a PERCENTAGE may be pre-set, as a labelled what-if; any
//               other assumption starts blank.
// Formulas may not hide a number either: a constant that is not arithmetic (12 months, 7 days, 100 for
// percent) is refused, so every business figure is an input the owner can see and change.

import { ariaExpr, type ExprNode } from './expr'
import { checkFormula, fin, plainKey as key, prose, readOutputs, str, type AppField, type AppOutput, type ToolAppSpec } from './spec'
import { decisionCore, type DecisionCore, type Values } from './decision-core'
import type { BreakEven, DecisionBlock, DecisionChart, DecisionPart, Scenario, VerdictRule, VerdictTone } from './decision-types'
import type { ArtifactCheckIssue, ArtifactLedger } from '../types'

const TYPES = ['money', 'percent', 'number', 'checkbox'] as const
const TONES: readonly VerdictTone[] = ['good', 'warn', 'bad', 'neutral']

/** Arithmetic constants: identities, calendar, percent. GST is always 1/11 of an inclusive price. */
const PLAIN_NUMBERS = new Set([0, 1, 2, 7, 10, 11, 12, 1.1, 24, 26, 30, 52, 60, 100, 365, 1000])

/** Numbers written into a formula that are not plain arithmetic. Pure. */
export function hiddenNumbers(src: string): number[] {
  const out: number[] = []
  const walk = (n: ExprNode, inRound: boolean): void => {
    if (n.k === 'n') { if (!inRound && !PLAIN_NUMBERS.has(n.v)) out.push(n.v) }
    else if (n.k === 'u') walk(n.a, false)
    else if (n.k === 'b') { walk(n.a, false); walk(n.b, false) }
    else if (n.k === 'f') n.a.forEach((a, i) => walk(a, n.f === 'round' && i === 1))
  }
  walk(ariaExpr(src).ast, false)
  return out
}

/** Words that name a fact about the business, not a choice about it. */
const FACT_RE = /\b(current|existing|now|today'?s?|average|usual|typical|sold|sales|takings|revenue|turnover|costs?|wages?|pay|rate|rent|margin|award|super|gst|tax|loading|penalty|fees?|commission|customers|covers|transactions|on hand|balance|interest)\b/i
const CHOICE_RE = /\b(new|extra|change|increase|decrease|rise|raise|cut|add(ed|itional)?|proposed|planned|discount|off|lift|drop|how (many|much|long)|would|could|lose|lost|gain(ed)?|fewer|more|uplift|growth|drop[- ]?off|switch|stay|carry over|cannibal)\b/i
/** Percentages set by law, an award or a contract: known to the owner, never a guess. */
const FIXED_RATE_RE = /\b(super(annuation)?|gst|tax|award|penalty|loading|payroll|workcover|interest|commission|fee|margin|rebate|excise)\b/i

/** May the model choose this field's number? See the header. */
export function mayPreset(f: Pick<AppField, 'label' | 'type' | 'role' | 'source'>): boolean {
  if (f.source) return f.role === 'lever'
  if (f.type === 'checkbox') return f.role !== 'record'
  if (f.role === 'record' || (FACT_RE.test(f.label) && !CHOICE_RE.test(f.label))) return false
  if (f.type === 'percent') return !FIXED_RATE_RE.test(f.label) || CHOICE_RE.test(f.label)
  return f.role === 'lever'
}

/** Numbers the owner typed ("rent is $1,200 a week"): theirs to use, and labelled as theirs. Pure. */
export function ownerNumbers(...texts: (string | null | undefined)[]): Set<number> {
  const out = new Set<number>()
  for (const t of texts) for (const m of String(t ?? '').matchAll(/\d[\d,]*(?:\.\d+)?(\s?k\b)?/gi)) { const n = Number(m[0].replace(/[,\sk]/gi, '')) * (m[1] ? 1000 : 1); if (Number.isFinite(n)) out.add(n) }
  return out
}

/** The stored tool in the shape the model writes, for "change this" and for a refresh against today's ledger. Pure. */
export function toModelSpec(app: ToolAppSpec): Record<string, unknown> {
  const d = app.decision!
  return {
    title: app.title, purpose: app.purpose,
    fields: app.fields.map(f => ({ key: f.key, label: f.label, type: f.type, role: f.role, from: f.from, start: f.source && f.source.key !== 'owner' ? undefined : f.start, min: f.min, max: f.max, step: f.step, help: f.help, optional: f.optional })),
    outputs: app.outputs, primary: d.primary,
    verdict: d.verdict.map(r => ({ ...r, when: r.when === '1' ? 'else' : r.when })),
    scenarios: d.scenarios, charts: d.charts, breakeven: d.breakeven, layout: d.layout, gaps: app.gaps,
  }
}
/** Numbers already recorded as the owner's own in a stored tool. */
export function ownerNumbersOf(app: ToolAppSpec | null | undefined): number[] {
  return (app?.fields ?? []).filter(f => f.source?.key === 'owner' && typeof f.start === 'number').map(f => f.start as number)
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {})
const arr = (v: unknown, n: number): unknown[] => (Array.isArray(v) ? v.slice(0, n) : [])

const UNIT_OK: Record<string, string[]> = { money: ['AUD'], percent: ['percent'], number: ['count', 'hours'] }

function readField(raw: unknown, ledger: ArtifactLedger | null, issues: ArtifactCheckIssue[], seen: Set<string>, sourceName: (id: string) => string, problems: string[], notes: string[], owner: Set<number>): AppField | null {
  const f = obj(raw)
  const k = key(f.key)
  if (!k || seen.has(k)) return null
  const type = (TYPES as readonly string[]).includes(String(f.type)) ? f.type as AppField['type'] : 'number'
  const label = prose(f.label, 80, issues) || k.replace(/_/g, ' ')
  const out: AppField = { key: k, label, type, help: prose(f.help, 180, issues) || undefined }
  out.role = f.role === 'lever' || f.role === 'assumption' ? f.role : 'record'
  if (f.optional === true) out.optional = true
  seen.add(k)
  if (type === 'checkbox') { out.start = mayPreset(out) && f.start === true; return out }
  let min = fin(f.min), max = fin(f.max)
  const from = str(f.from, 80)
  const wanted = fin(f.start)
  if (from) {
    const fig = ledger?.figures[from]
    if (fig) out.from = from
    if (!fig) problems.push('"' + from + '" is not a ledger key')
    else if (!UNIT_OK[type]!.includes(fig.unit)) problems.push('"' + label + '" is ' + type + ' but "' + from + '" is ' + fig.unit)
    else if (typeof fig.value === 'number') {
      out.source = { key: from, label: fig.label, name: sourceName(fig.source_id), as_of: fig.as_of, estimated: /estimated/i.test(fig.label) || undefined }
      out.start = fig.value
    } else out.missing = 'Not in your records yet'
  }
  if (out.start === undefined && wanted !== undefined) {
    if (owner.has(wanted)) { out.start = wanted; out.source = { key: 'owner', label: 'You told Aria this', name: 'your message', as_of: null } }
    else if (mayPreset(out)) out.start = wanted
    else notes.push('"' + label + '" is a business fact, so its number was not used; it starts blank')
  }
  // A choice or an assumption that names a fact is a fact: say so on the page.
  if (out.start === undefined && !mayPreset(out) && !out.source) out.role = 'record'
  const v = typeof out.start === 'number' ? out.start : null
  if (min === undefined) min = v !== null && v < 0 ? v * 2 : 0
  if (max === undefined) max = type === 'percent' ? 100 : v ? Math.abs(v) * 3 : 1000
  if (v !== null) { min = Math.min(min, v); max = Math.max(max, v) }
  if (max <= min) max = min + (Math.abs(min) || 100)
  out.min = min; out.max = max
  const step = fin(f.step)
  out.step = step && step > 0 && step <= (max - min) ? step : type === 'money' ? (max - min <= 20 ? 0.05 : max - min <= 200 ? 0.1 : 1) : type === 'percent' ? 0.5 : 1
  return out
}

function readBlocks(raw: unknown, d: { inputs: string[]; outputs: string[]; charts: DecisionChart[]; hasScenarios: boolean; hasBreakeven: boolean }, issues: ArtifactCheckIssue[]): DecisionBlock[] {
  const out: DecisionBlock[] = []
  const once = new Set<string>()
  const left = new Set(d.inputs)
  for (const r of arr(raw, 16)) {
    const b = obj(r); const title = prose(b.title, 70, issues) || undefined
    const keys = Array.isArray(b.keys) ? b.keys.map(key).filter((k): k is string => !!k) : []
    if (b.block === 'text') { const text = prose(b.text, 400, issues); if (text) out.push({ block: 'text', title, text }) }
    else if (b.block === 'inputs') { const ks = [...new Set(keys)].filter(k => left.has(k)); ks.forEach(k => left.delete(k)); if (ks.length) out.push({ block: 'inputs', title, keys: ks }) }
    else if (b.block === 'numbers') { const ks = keys.filter(k => d.outputs.includes(k)); if (ks.length) out.push({ block: 'numbers', title, keys: ks }) }
    else if (b.block === 'chart') { const c = fin(b.chart) ?? 0; if (d.charts[c] && !once.has('chart' + c)) { once.add('chart' + c); out.push({ block: 'chart', chart: c }) } }
    else if (b.block === 'scenarios' || b.block === 'compare' || b.block === 'breakeven' || b.block === 'changes') {
      if (once.has(b.block)) continue
      if ((b.block === 'scenarios' || b.block === 'compare') && !d.hasScenarios) continue
      if (b.block === 'breakeven' && !d.hasBreakeven) continue
      once.add(b.block); out.push({ block: b.block, title })
    }
  }
  // Nothing the owner needs may be missing because a layout forgot it.
  if (d.hasScenarios && !once.has('scenarios')) out.unshift({ block: 'scenarios' })
  if (left.size) { const at = out.findIndex(b => b.block === 'inputs'); out.splice(at < 0 ? (d.hasScenarios ? 1 : 0) : at + 1, 0, { block: 'inputs', title: at < 0 ? undefined : 'Other numbers', keys: [...left] }) }
  if (!out.some(b => b.block === 'numbers')) out.push({ block: 'numbers', keys: d.outputs.slice(0, 6) })
  d.charts.forEach((_c, i) => { if (!once.has('chart' + i)) out.push({ block: 'chart', chart: i }) })
  if (d.hasBreakeven && !once.has('breakeven')) out.push({ block: 'breakeven' })
  if (!once.has('changes')) out.push({ block: 'changes' })
  return out
}

export interface DecisionRead {
  app: ToolAppSpec
  problems: string[]
  /** Numbers refused and left blank. Already safe, so not worth another model call. */
  notes: string[]
}

/** Re-read the model's reply. Never throws. `problems` go back to the model once; what is left becomes `gaps`. */
export function normaliseDecision(raw: unknown, question: string, ledger: ArtifactLedger | null, issues: ArtifactCheckIssue[] = [], sourceName: (id: string) => string = id => id, owner: Set<number> = new Set()): DecisionRead {
  const s = obj(raw)
  const problems: string[] = [], notes: string[] = []
  const gaps = arr(s.gaps, 6).map(g => prose(g, 200, issues)).filter(Boolean)
  const seen = new Set<string>()
  const fields = arr(s.fields, 20).map(f => readField(f, ledger, issues, seen, sourceName, problems, notes, owner)).filter((f): f is AppField => !!f)
  const known = new Set(fields.map(f => f.key))
  const dropped: string[] = []
  const outputs: AppOutput[] = []
  const noHidden = (src: string, what: string): boolean => {
    try {
      const h = hiddenNumbers(src)
      if (!h.length) return true
      problems.push(what + ' hides the number ' + h.join(', ') + '; make it an input')
    } catch { /* checkFormula reports the parse error */ }
    return false
  }
  // One at a time, so an output built on a refused output is refused too.
  for (const o of arr(s.outputs, 16)) {
    const label = str(obj(o).label, 60) || str(obj(o).key, 40)
    const src = str(obj(o).formula, 400)
    if (checkFormula(src, known, new Map()) === null && !noHidden(src, '"' + label + '"')) { dropped.push('"' + label + '" was left out: its formula used a number that is not in your records'); continue }
    outputs.push(...readOutputs([o], known, new Map(), issues, dropped, seen, key))
  }
  const oKeys = outputs.map(o => o.key)
  const okRef = (t: string) => [...t.matchAll(/\{\{(?:abs:)?([^{}]*)\}\}/g)].every(m => known.has(m[1]!))

  const verdict: VerdictRule[] = []
  for (const r of arr(s.verdict, 6)) {
    const o = obj(r)
    let when = str(o.when, 300)
    if (!when || /^(else|otherwise|default|true)$/i.test(when)) when = '1'
    const answer = prose(o.answer, 48, issues); const before = issues.length; const text = prose(o.text, 320, issues)
    if (!answer || !text) continue
    if (issues.length > before) problems.push('the verdict "' + answer + '" types a figure or a claim; use {{key}} for figures')
    const bad = checkFormula(when, known, new Map())
    if (bad) { dropped.push('the answer "' + answer + '" was left out: its condition ' + bad); continue }
    if (!noHidden(when, 'the condition for "' + answer + '"')) { dropped.push('the answer "' + answer + '" was left out: it depended on a cut-off that is not one of your numbers'); continue }
    if (!okRef(text)) { dropped.push('the answer "' + answer + '" was left out: it quoted a figure that does not exist'); continue }
    verdict.push({ when, answer, text, tone: TONES.includes(o.tone as VerdictTone) ? o.tone as VerdictTone : 'neutral' })
    if (when === '1') break
  }
  if (verdict.length && verdict[verdict.length - 1]!.when !== '1') verdict.push({ when: '1', answer: 'Too close to call', text: 'None of the clear cases apply with these numbers.', tone: 'neutral' })

  const byKey = new Map(fields.map(f => [f.key, f]))
  const scenarios: Scenario[] = []
  for (const r of arr(s.scenarios, 5)) {
    const o = obj(r); const k = key(o.key) ?? 's' + (scenarios.length + 1); const label = prose(o.label, 40, issues)
    if (!label || scenarios.some(x => x.key === k)) continue
    const values: Scenario['values'] = {}
    for (const [fk, fv] of Object.entries(obj(o.values))) {
      const f = byKey.get(fk)
      if (!f) continue
      if (!mayPreset(f)) { notes.push('the "' + label + '" preset sets "' + f.label + '", which is a business fact'); continue }
      if (f.type === 'checkbox') { if (typeof fv === 'boolean') values[fk] = fv; continue }
      const n = fin(fv)
      if (n !== undefined) { values[fk] = n; f.min = Math.min(f.min!, n); f.max = Math.max(f.max!, n) }
    }
    if (Object.keys(values).length) scenarios.push({ key: k, label, note: prose(o.note, 120, issues) || undefined, values })
  }

  const unit = new Map(outputs.map(o => [o.key, o.unit]))
  const charts: DecisionChart[] = []
  for (const r of arr(s.charts, 3)) {
    const o = obj(r); const type = o.type === 'bars' ? 'bars' : 'line'
    let series = (Array.isArray(o.series) ? o.series : []).map(x => key(typeof x === 'string' ? x : obj(x).key)).filter((k): k is string => !!k && oKeys.includes(k))
    // One axis, one unit: a chart never puts dollars and percentages on the same scale.
    series = [...new Set(series)].filter(k => unit.get(k) === unit.get(series[0]!)).slice(0, type === 'line' ? 3 : 6)
    const x = key(o.x)
    if (!series.length || (type === 'line' && (!x || !byKey.has(x) || byKey.get(x)!.type === 'checkbox'))) { problems.push('a chart has no usable input or series'); continue }
    charts.push({ type, title: prose(o.title, 90, issues) || 'What happens', x: type === 'line' ? x! : undefined, series })
  }

  const breakeven: BreakEven[] = []
  for (const r of arr(s.breakeven, 3)) {
    const o = obj(r); const field = key(o.field), output = key(o.output); const target = str(o.target, 200) || '0'; const label = prose(o.label, 90, issues)
    if (!label || !field || !output || !oKeys.includes(output) || !byKey.has(field) || byKey.get(field)!.type === 'checkbox') continue
    if (checkFormula(target, known, new Map()) || !noHidden(target, 'the break-even "' + label + '"')) continue
    breakeven.push({ label, field, output, target })
  }

  const primary = key(s.primary)
  const part: DecisionPart = {
    question: question.replace(/\s+/g, ' ').trim().slice(0, 300),
    primary: primary && oKeys.includes(primary) ? primary : oKeys[oKeys.length - 1] ?? '',
    verdict, scenarios, charts, breakeven,
    layout: readBlocks(s.layout, { inputs: fields.map(f => f.key), outputs: oKeys, charts, hasScenarios: scenarios.length > 0, hasBreakeven: breakeven.length > 0 }, issues),
  }
  problems.push(...dropped)
  return {
    problems: [...new Set(problems)], notes: [...new Set(notes)],
    app: {
      version: 1, title: prose(s.title, 80, issues) || 'Work it out', purpose: prose(s.purpose, 240, issues),
      fields, groups: [], outputs, rules: [], log: { enabled: false, entry_label: 'Save entry', columns: [], summaries: [] },
      gaps: [...gaps, ...dropped], decision: part,
    },
  }
}

/* ── the self-check ───────────────────────────────────────────────────────────────────────────── */

const UP_RE = /\b(ahead|better off|gain(s|ing)?|earns?|profits?|make(s|ing)?|add(s|ing)?|up by|left over|to spare|saves?|saving|clears?)\b[^.{}]{0,24}$/i
const DOWN_RE = /\b(behind|worse off|los(e|es|ing)|short( by)?|loss( of)?|down( by)?|costs? you|out of pocket|drops?( by)?|falls?( by)?)\b[^.{}]{0,24}$/i
const GOOD_LABEL_RE = /\b(profit|gain|better|surplus|left over|saving|spare|benefit|net)\b/i

/** Does the sentence say the opposite of its own number? Returns the offending key, or null. Pure. */
export function contradicts(app: ToolAppSpec, text: string, v: Record<string, unknown>): string | null {
  for (const m of text.matchAll(/\{\{(abs:)?([a-z][a-z0-9_]*)\}\}/g)) {
    const n = v[m[2]!]
    if (typeof n !== 'number' || Math.abs(n) < 0.005) continue
    const before = text.slice(0, m.index), after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 22)
    const up = UP_RE.test(before) || /^\s*[^.{}]{0,14}\b(ahead|better off|left over|to spare|more profit)\b/i.test(after)
    const down = DOWN_RE.test(before) || /^\s*[^.{}]{0,14}\b(behind|worse off|short|less profit)\b/i.test(after)
    if (up === down) continue
    if (up && n < 0) return m[2]!
    if (down && n < 0 && !m[1]) return m[2]! // "you lose -A$50" reads as a gain
    if (down && n > 0 && GOOD_LABEL_RE.test(app.outputs.find(o => o.key === m[2])?.label ?? '')) return m[2]!
  }
  return null
}

export interface DecisionCheck { fatal: string[]; soft: string[]; probes: number; contradicting: number[]; unused: string[] }

/** Every blank filled with the middle of its range, so formulas can be exercised. Never shown to the owner. */
function filled(app: ToolAppSpec, core: DecisionCore, v: Values): Values {
  const out: Values = { ...v }
  for (const f of app.fields) if (out[f.key] === null || out[f.key] === undefined) out[f.key] = f.type === 'checkbox' ? false : (core.range(f)[0] + core.range(f)[1]) / 2
  return out
}

/** The inputs every formula is run at: start, each preset, each input at both ends, all-low, all-high, and a fixed spread. */
export function probePoints(app: ToolAppSpec): { name: string; values: Values }[] {
  const core = decisionCore(app)
  const base = filled(app, core, core.start())
  const pts = [{ name: 'the starting values', values: base }]
  for (const s of app.decision!.scenarios) pts.push({ name: 'the "' + s.label + '" preset', values: filled(app, core, core.withScenario(core.start(), s)) })
  const ends = (i: 0 | 1): Values => Object.fromEntries(app.fields.map(f => [f.key, f.type === 'checkbox' ? i === 1 : core.range(f)[i]]))
  for (const f of app.fields) for (const i of [0, 1] as const) pts.push({ name: '"' + f.label + '" at its ' + (i ? 'highest' : 'lowest'), values: { ...base, [f.key]: ends(i)[f.key] } })
  pts.push({ name: 'everything at its lowest', values: ends(0) }, { name: 'everything at its highest', values: ends(1) })
  // Deterministic spread (LCG): the same tool always gets the same verdict from this check.
  let seed = 7
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  for (let i = 0; i < 160; i++) pts.push({ name: 'a mixed set of values', values: Object.fromEntries(app.fields.map(f => { const [a, b] = core.range(f); return [f.key, f.type === 'checkbox' ? rnd() > 0.5 : a + (b - a) * rnd()] })) })
  return pts
}

/** Run every formula at the presets and the extremes. Pure. */
export function checkDecision(app: ToolAppSpec): DecisionCheck {
  const d = app.decision!
  const fatal: string[] = [], soft: string[] = []
  if (!app.fields.length) fatal.push('there are no inputs')
  if (!app.outputs.length) fatal.push('there are no results')
  if (new Set(d.verdict.map(r => r.answer)).size < 2) fatal.push('the verdict needs at least two different answers')
  if (fatal.length) return { fatal, soft, probes: 0, contradicting: [], unused: [] }
  const core = decisionCore(app)
  const pts = probePoints(app)
  const hits = new Set<string>(), hitRules = new Set<number>(), contradicting = new Set<number>()
  const worked = new Set<string>()
  for (const p of pts) {
    const v = core.run(p.values)
    for (const o of app.outputs) {
      const x = v[o.key]
      if (typeof x === 'number' && !Number.isFinite(x)) fatal.push('"' + o.label + '" is not a real number at ' + p.name)
      if (x !== null) worked.add(o.key)
    }
    const r = core.verdict(v)
    if (r.state !== 'ok') { if (p.name !== 'a mixed set of values') soft.push('there is no answer at ' + p.name); continue }
    const rule = d.verdict[r.index]!
    hits.add(rule.answer); hitRules.add(r.index)
    if (/\{\{|undefined|NaN|Infinity|null/.test(core.fill(rule.text, v))) fatal.push('the answer "' + rule.answer + '" prints a raw value')
    if (contradicts(app, rule.text, v)) contradicting.add(r.index)
  }
  for (const o of app.outputs) if (!worked.has(o.key)) fatal.push('"' + o.label + '" can never be worked out')
  if (hits.size < 2) fatal.push('the answer is the same whatever the inputs are')
  d.verdict.forEach((r, i) => { if (!hitRules.has(i) && r.when !== '1') soft.push('the answer "' + r.answer + '" can never be reached') })
  for (const i of contradicting) soft.push('the answer "' + d.verdict[i]!.answer + '" can say the opposite of its own number')
  const used = new Set<string>([...app.outputs.flatMap(o => core.deps(o.formula)), ...d.verdict.flatMap(r => core.deps(r.when)), ...d.breakeven.map(b => b.field)])
  const unused = app.fields.filter(f => !used.has(f.key)).map(f => f.key)
  for (const k of unused) soft.push('"' + app.fields.find(f => f.key === k)!.label + '" changes nothing')
  return { fatal: [...new Set(fatal)], soft: [...new Set(soft)], probes: pts.length, contradicting: [...contradicting], unused }
}

/** After the last model round: code repairs what it safely can. A sentence that can contradict its number becomes the number itself. */
export function settleDecision(app: ToolAppSpec): { app: ToolAppSpec; check: DecisionCheck } {
  const check = checkDecision(app)
  if (check.fatal.length || (!check.contradicting.length && !check.unused.length)) return { app, check }
  const d = app.decision!
  const label = app.outputs.find(o => o.key === d.primary)?.label ?? 'Result'
  const drop = new Set(check.unused)
  const gone = (c: DecisionChart | undefined) => !!c?.x && drop.has(c.x)
  // Chart indexes in the layout follow the charts that are left.
  const at = new Map<number, number>(); d.charts.forEach((c, i) => { if (!gone(c)) at.set(i, at.size) })
  const next: ToolAppSpec = {
    ...app,
    fields: app.fields.filter(f => !drop.has(f.key)),
    decision: {
      ...d,
      verdict: d.verdict.map((r, i) => (check.contradicting.includes(i) ? { ...r, text: label + ': {{' + d.primary + '}}.', tone: 'neutral' as const } : r)),
      charts: d.charts.filter(c => !gone(c)),
      layout: d.layout.flatMap((b): DecisionBlock[] => {
        if (b.block === 'chart') return at.has(b.chart) ? [{ ...b, chart: at.get(b.chart)! }] : []
        if (b.block !== 'inputs') return [b]
        const keys = b.keys.filter(k => !drop.has(k))
        return keys.length ? [{ ...b, keys }] : []
      }),
      scenarios: d.scenarios.map(s => ({ ...s, values: Object.fromEntries(Object.entries(s.values).filter(([k]) => !drop.has(k))) })),
    },
  }
  return { app: next, check: checkDecision(next) }
}

/** The answer at the starting values, recorded with the version. */
export function startingAnswer(app: ToolAppSpec): { state: string; answer: string | null; text: string; missing: string[] } {
  const core = decisionCore(app)
  const v = core.run(core.start())
  const r = core.verdict(v)
  if (r.state !== 'ok') return { state: r.state, answer: null, text: '', missing: r.missing.map(k => app.fields.find(f => f.key === k)?.label ?? app.outputs.find(o => o.key === k)?.label ?? k) }
  const rule = app.decision!.verdict[r.index]!
  return { state: 'ok', answer: rule.answer, text: core.fill(rule.text, v), missing: [] }
}
