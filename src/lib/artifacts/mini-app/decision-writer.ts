// SIM-1 — the model's part of a decision tool: one spec, written by the cheap tier, checked by code, and
// sent back ONCE (to the stronger tier) with the exact faults when the self-check finds any.

import { callModel, type AriaModel } from '@/lib/ai/gateway'
import type { ArtifactCheckIssue, ArtifactLedger } from '../types'
import { checkDecision, normaliseDecision, ownerNumbers, ownerNumbersOf, settleDecision, toModelSpec, type DecisionCheck } from './decision'
import type { ToolAppSpec } from './spec'

export const DECISION_SYSTEM = `An Australian small business owner (café, restaurant, retail or liquor) has a decision to make and the answer depends on numbers. You design an interactive tool for that exact question. You return a JSON SPEC; fixed, tested code draws it on their phone and recalculates as they move each input.

First work out what really decides it: what changes if they go ahead, what stays the same, what it costs, and what would make it a bad idea. Compare going ahead with leaving things as they are, over one stated period. Then build the smallest honest model of that.

Return ONLY JSON:
{"title": "…", "purpose": "one sentence: what this works out, over what period",
 "fields": [{"key": "snake_case", "label": "…", "type": "money|percent|number|checkbox", "role": "record|lever|assumption", "from": "<ledger key>"?, "start": n?, "min": n, "max": n, "step": n, "help": "…"?, "optional": true?}],
 "outputs": [{"key": "snake_case", "label": "…", "formula": "…", "unit": "AUD|number|percent|hours", "dp": n?}],
 "primary": "<the output that answers the question>",
 "verdict": [{"when": "<formula>", "answer": "2–5 words", "text": "one or two sentences with {{key}} for figures", "tone": "good|warn|bad|neutral"}, …, {"when": "else", …}],
 "scenarios": [{"key": "…", "label": "…", "note": "…", "values": {"<field key>": n}}],
 "charts": [{"type": "line", "title": "…", "x": "<field key>", "series": ["<output key>"]}, {"type": "bars", "title": "…", "series": ["<output key>", …]}],
 "breakeven": [{"label": "…", "field": "<field key>", "output": "<output key>", "target": "0"}],
 "layout": [{"block": "text|inputs|numbers|chart|scenarios|compare|breakeven|changes", "title": "…"?, "keys": [ … ]?, "chart": 0?, "text": "…"?}],
 "gaps": ["what this cannot tell them"]}

INPUTS. 3 to 10 of them.
- record: a fact about the business. If the DATA LEDGER has it, set "from" to that key and the tool starts at their real figure with its source shown. If the ledger does not have it, or shows it as unknown, leave out "from" and "start": the box starts blank and the owner fills it in. Costs, wages, rents, fees, tax and super rates, and sales volumes are always records.
- lever: the choice being weighed. "start" is the option to look at first. A lever that begins at a recorded figure may use "from".
- assumption: how customers or staff might react. Only a percentage may have a "start"; it is shown as a what-if.
- A number the owner typed in their request is theirs: use it as "start".
- "optional": true when a blank box means "none" (an extra cost they may not have).
- percent inputs hold 5 for 5%, so divide by 100 in formulas. min and max are the widest sensible range.

FORMULAS. numbers, keys, + - * / % ( ), < <= > >= == !=, && || !, if(cond, a, b), round(x, dp), floor, ceil, abs, min(a, b), max(a, b), pow(base, exponent). An output may use fields and earlier outputs. The only constants that work are arithmetic: 0, 1, 2, 7, 10, 11, 12, 24, 26, 30, 52, 60, 100, 365, 1000. Any other number, including a cut-off in the verdict, has to be an input with a label, because the owner must be able to see and change it. Guard a division that could be by zero with if().

VERDICT. First true rule wins; the last is "else". Give at least two different answers, and make each one reachable inside the input ranges. Each rule's condition must guarantee its sentence: if the text says they come out ahead, the condition must require that output to be above zero. {{abs:key}} prints a figure without its minus sign, for sentences such as "behind by". Use a middle answer when the result is small beside the uncertainty. Figures in any text come only from {{key}}; a typed dollar amount or percentage is printed as "unknown".

SCENARIOS. 2 to 4, named in plain words, each moving only levers and percentage assumptions.
CHARTS. 1 or 2, each showing something the numbers do not: usually the primary output across the input that matters most. All series in one chart share a unit.
BREAKEVEN. The value of the least certain input at which it stops being worth it.
LAYOUT. Order the blocks for this question; group inputs under short titles. "changes" lists, worked out by code, what would flip the answer; "compare" is the scenarios side by side. The answer is always shown at the top, so do not repeat it.

Allergen and dietary suitability cannot be checked from here, so leave it out. Write plain Australian English, no jargon.`

/** The ledger as the writer sees it: keys, labels, values, and which are unknown. Pure. */
export function decisionCatalogue(ledger: ArtifactLedger, format: (f: ArtifactLedger['figures'][string]) => string, first: string[]): string {
  const keys = [...first, ...Object.keys(ledger.figures).filter(k => !first.includes(k))]
  const lines = keys.map(k => ledger.figures[k]).filter((f): f is NonNullable<typeof f> => !!f && f.unit !== 'text' && f.unit !== 'date')
    .slice(0, 70).map(f => '- ' + f.key + ' (' + f.unit + ') ' + f.label + ' = ' + (f.value === null ? 'unknown' : format(f)))
  return lines.join('\n')
}

export type DraftDecision = (p: { businessId: string; request: string; catalogue: string; prior?: Record<string, unknown> | null; instruction?: string | null; faults?: { spec: Record<string, unknown>; problems: string[] } | null; model: AriaModel }) => Promise<{ data: Record<string, unknown> | null; error: string | null; cost_cents?: number }>

export const draftDecisionWithModel: DraftDecision = async p => {
  const parts = ['OWNER\'S QUESTION: ' + p.request, '', 'DATA LEDGER', p.catalogue]
  if (p.prior) parts.push('', 'CURRENT TOOL (keep everything the owner did not ask to change, including keys):', JSON.stringify(p.prior).slice(0, 16000))
  if (p.instruction) parts.push('', 'OWNER\'S CHANGE REQUEST: ' + p.instruction)
  if (p.faults) parts.push('', 'YOUR LAST SPEC', JSON.stringify(p.faults.spec).slice(0, 16000), '', 'A test run of that spec found these faults. Return the whole spec again with them fixed:', ...p.faults.problems.slice(0, 14).map(x => '- ' + x))
  const res = await callModel<Record<string, unknown>>({
    businessId: p.businessId, agentKey: 'artifact_mini_app', role: 'document', model: p.model,
    systemPrompt: DECISION_SYSTEM, userPrompt: parts.join('\n'), maxTokens: 6000, timeoutMs: 90_000,
    requestSummary: 'artifact/decision' + (p.faults ? '/fix' : p.instruction ? '/edit' : ''),
  }, {})
  if (!res.ok) return { data: null, error: res.error_message ?? 'the model did not answer', cost_cents: res.cost_cents }
  if (res.outcome === 'truncated_mid_structure') return { data: null, error: 'the model ran out of room before finishing', cost_cents: res.cost_cents }
  const d = res.data
  return d && typeof d === 'object' && Object.keys(d).length ? { data: d, error: null, cost_cents: res.cost_cents } : { data: null, error: 'the model returned nothing usable', cost_cents: res.cost_cents }
}

export interface DecisionBuild { app: ToolAppSpec | null; error: string | null; issues: ArtifactCheckIssue[]; check: DecisionCheck | null; calls: number; cost_cents: number; rounds: string[][] }

/** Draft → re-read → self-check → at most one repair on the stronger tier → code settles what is left. */
export async function buildDecision(p: { businessId: string; request: string; catalogue: string; ledger: ArtifactLedger; sourceName: (id: string) => string; prior?: ToolAppSpec | null; instruction?: string | null; keep?: boolean }, draft: DraftDecision = draftDecisionWithModel): Promise<DecisionBuild> {
  const owner = ownerNumbers(p.request, p.instruction)
  for (const n of ownerNumbersOf(p.prior)) owner.add(n)
  const prior = p.prior ? toModelSpec(p.prior) : null
  const out: DecisionBuild = { app: null, error: null, issues: [], check: null, calls: 0, cost_cents: 0, rounds: [] }
  const read = (data: unknown) => {
    const issues: ArtifactCheckIssue[] = []
    const r = normaliseDecision(data, p.prior?.decision?.question ?? p.request, p.ledger, issues, p.sourceName, owner)
    const check = checkDecision(r.app)
    return { ...r, issues, check, score: check.fatal.length * 100 + check.soft.length + r.problems.length }
  }
  // Refresh / restore: the same tool against today's ledger. No model call.
  if (p.keep && prior) {
    const r = read(prior); const s = settleDecision(r.app)
    return { ...out, app: s.check.fatal.length ? null : s.app, error: s.check.fatal.length ? s.check.fatal[0]! : null, check: s.check }
  }
  const call = async (faults: { spec: Record<string, unknown>; problems: string[] } | null, model: AriaModel) => {
    const d = await draft({ businessId: p.businessId, request: p.request, catalogue: p.catalogue, prior, instruction: p.instruction ?? null, faults, model })
    out.calls++; out.cost_cents += d.cost_cents ?? 0
    return d
  }
  const first = await call(null, 'haiku')
  let best = first.data ? { raw: first.data, ...read(first.data) } : null
  const faults = best ? [...best.check.fatal, ...best.check.soft, ...best.problems] : []
  out.rounds.push(best ? faults : [first.error ?? 'no reply'])
  if (!best || faults.length) {
    const again = await call(best ? { spec: best.raw, problems: faults } : null, 'sonnet')
    if (again.data) {
      const r = { raw: again.data, ...read(again.data) }
      out.rounds.push([...r.check.fatal, ...r.check.soft, ...r.problems])
      if (!best || r.score <= best.score) best = r
    } else out.rounds.push([again.error ?? 'no reply'])
    if (!best) return { ...out, error: again.error ?? first.error }
  }
  const settled = settleDecision(best.app)
  out.check = settled.check
  out.issues = best.issues
  if (settled.check.fatal.length) return { ...out, error: 'the working did not hold up when tested (' + settled.check.fatal.slice(0, 2).join('; ') + ')' }
  return { ...out, app: settled.app }
}
