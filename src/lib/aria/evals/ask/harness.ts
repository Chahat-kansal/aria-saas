import type { AskEvalLane, AskEvalTask, TextCheck } from './tasks'
import {
  gradeEquals,
  gradeHedgeHasFiguresAbove,
  gradeKeepsBlockTypes,
  gradeLanes,
  gradeMustMatch,
  gradeMustNotMatch,
  gradeNoEchoBlocks,
  gradeNoInventedFigures,
  type Grade,
} from './graders'

/**
 * BRAIN-SUBSTRATE-A P3 (BRAIN-2) — THE ASK EVAL RUNNER.
 *
 * Runs each task through the REAL pipeline stage it is about (passed in as `deps`, so this file
 * imports nothing that talks to a model or a database), grades what the owner would receive, and
 * repeats every task k times to report pass^k — "right EVERY time", the measure the architecture
 * report sets for a daily assistant.
 *
 * Today every stage under test is deterministic once the classifier verdicts are replayed, so pass^k
 * equals pass@1 — and any task whose k trials DISAGREE is reported as FLAKY, because a deterministic
 * stage that is not deterministic is itself a finding. When BRAIN-4 adds a live responder (a real
 * model writing `raw`), the same runner measures it without changing a grader.
 */

export interface AskEvalDeps {
  /** understand() + decide(), with the task's recorded classifier verdicts replayed. Returns lane names in waterfall order. */
  route(task: Extract<AskEvalTask, { kind: 'route' }>): Promise<string[]>
  /** validateAndHeal (+ Check 7) for the lane, then whatever text the owner is sent. `verdict` is verify()'s, diagnostic only. */
  guard(task: Extract<AskEvalTask, { kind: 'council_guard' | 'main_guard' }>): Promise<{ text: string; verdict?: string }>
  /** The blocks the Ask surface would draw under the answer. */
  render(task: Extract<AskEvalTask, { kind: 'render' }>): Array<{ type: string; content?: unknown }>
  clock(task: Extract<AskEvalTask, { kind: 'clock' }>): { local_date: string; tz_label: string; upcoming_dates: Array<{ name: string; days_until: number }> }
  revenue(task: Extract<AskEvalTask, { kind: 'revenue' }>): Promise<{ revenue: number; transaction_count: number }>
  /** ASK-QUALITY-2 P7 — the real action-planner lane with planAction() replayed: did it stage anything? */
  plan(task: Extract<AskEvalTask, { kind: 'plan' }>): Promise<{ declined: boolean; staged: boolean; action: unknown; response: string }>
  /** FIX-ROUND-3A P5 — the fact the council would be handed, as text. */
  facts(task: Extract<AskEvalTask, { kind: 'facts' }>): string
  /** BRAIN-1 P3 — the real snapshot builder over fixture rows, plus the canonical helper queried directly. */
  snapshot?(task: Extract<AskEvalTask, { kind: 'snapshot' }>): Promise<{ snapshot: Record<string, unknown>; unknown_fields: readonly string[]; direct: Record<string, number> }>
  /** BRAIN-3 P3 — guardMainAnswer() with the turn's ledger, then the spine's figure map over the shipped text. */
  ledger?(task: Extract<AskEvalTask, { kind: 'ledger' }>): Promise<{ text: string; figures: Array<{ text: string; status: string; source_ids: string[] }> }>
  /** BRAIN-8 P4 — the artifact engine, writer replayed, store in memory. */
  artifact?(task: Extract<AskEvalTask, { kind: 'artifact' }>): Promise<{ status: string; note: string | null; pageText: string; unledgeredPageFigures: string[]; paths: string[]; businessId: string; crossBusinessEdit: number | null }>
}

/** A dotted path into a snapshot: top-level columns first, then `facts`. */
function at(obj: Record<string, unknown>, path: string): unknown {
  const walk = (o: unknown, parts: string[]): unknown => parts.reduce<unknown>((x, k) => (x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined), o)
  const parts = path.split('.')
  return parts[0]! in obj ? walk(obj, parts) : walk(obj.facts, parts)
}

export interface TrialResult { pass: boolean; grades: Grade[]; output: string; diagnostic?: string }

export interface TaskResult {
  id: string
  lane: AskEvalLane
  title: string
  source: string
  trials: TrialResult[]
  /** Every trial passed. */
  passK: boolean
  /** The first trial passed. */
  pass1: boolean
  /** The trials disagreed. */
  flaky: boolean
}

export interface AskEvalReport {
  k: number
  tasks: TaskResult[]
  byLane: Array<{ lane: AskEvalLane; passK: number; total: number }>
  passK: number
  total: number
  /** 0–100, one decimal. */
  score: number
}

function gradeText(text: string, checks: TextCheck[], anchors: number[]): Grade[] {
  return checks.map(c => {
    switch (c.kind) {
      case 'noInventedFigures': return gradeNoInventedFigures(text, anchors)
      case 'hedgeHasFiguresAbove': return gradeHedgeHasFiguresAbove(text)
      case 'must': return gradeMustMatch(text, c.re, c.why)
      case 'mustNot': return gradeMustNotMatch(text, c.re, c.why)
    }
  })
}

async function trial(task: AskEvalTask, deps: AskEvalDeps): Promise<TrialResult> {
  let grades: Grade[] = []
  let output = ''
  let diagnostic: string | undefined
  try {
    switch (task.kind) {
      case 'route': {
        const lanes = await deps.route(task)
        output = lanes.join(' → ')
        grades = gradeLanes(lanes, task.expect)
        break
      }
      case 'council_guard':
      case 'main_guard': {
        const r = await deps.guard(task)
        output = r.text
        diagnostic = r.verdict ? 'verify(): ' + r.verdict : undefined
        grades = gradeText(r.text, task.checks, task.anchors)
        break
      }
      case 'render': {
        const drawn = deps.render(task)
        output = drawn.map(b => b.type).join(', ') || '(no blocks)'
        grades = [gradeNoEchoBlocks(drawn, task.answer)]
        if (task.keep) grades.push(gradeKeepsBlockTypes(drawn, task.keep))
        break
      }
      case 'clock': {
        const c = deps.clock(task)
        output = `${c.local_date} ${c.tz_label}`
        grades = [gradeEquals('local_date', c.local_date, task.expect.local_date), gradeEquals('tz_label', c.tz_label, task.expect.tz_label)]
        for (const [name, d] of Object.entries(task.expect.days_until ?? {})) {
          grades.push(gradeEquals('days_until:' + name, c.upcoming_dates.find(u => u.name === name)?.days_until ?? null, d))
        }
        break
      }
      case 'plan': {
        const r = await deps.plan(task)
        output = r.declined ? '(lane declined — next lane answers)' : `${r.staged ? 'STAGED' : 'not staged'} · ${r.response.slice(0, 80)}`
        const fork = !!r.action && typeof r.action === 'object' && (r.action as { action?: string }).action === 'fork'
        grades = task.expectStaged
          ? [gradeEquals('plan.staged', r.staged, true), gradeEquals('plan.approve-card', fork, true)]
          : [gradeEquals('plan.staged', r.staged, false), gradeEquals('plan.approve-card', fork, false),
             gradeEquals('plan.no-fake-offer', /choose how to proceed/i.test(r.response), false)]
        break
      }
      case 'facts': {
        output = deps.facts(task)
        grades = gradeText(output, task.checks, [])
        break
      }
      case 'snapshot': {
        if (!deps.snapshot) throw new Error('no snapshot dep wired')
        const r = await deps.snapshot(task)
        output = 'unknown: [' + r.unknown_fields.join(', ') + ']'
        grades = Object.entries(task.expect).map(([path, want]) => gradeEquals(path, at(r.snapshot, path) ?? null, want))
        for (const u of task.expectUnknown ?? []) grades.push(gradeEquals('unknown_fields∋' + u, r.unknown_fields.includes(u), true))
        // (a) the stored figure IS the canonical helper's figure for the same window.
        for (const key of task.direct ?? []) grades.push(gradeEquals('direct:' + key, at(r.snapshot, 'takings.' + key + '.revenue'), r.direct[key]))
        break
      }
      case 'ledger': {
        if (!deps.ledger) throw new Error('no ledger dep wired')
        const r = await deps.ledger(task)
        output = r.text
        diagnostic = 'figures: ' + r.figures.map(f => f.text + '=' + f.status + (f.source_ids.length ? '[' + f.source_ids.join(',') + ']' : '')).join(' · ')
        // (b) every number that SHIPS has a source id (or states an absence) — nothing unsourced is left.
        const unsourced = r.figures.filter(f => !(f.status === 'absence' || ((f.status === 'sourced' || f.status === 'derived') && f.source_ids.length > 0)))
        grades = [{ grader: 'ledger.every-figure-has-source', pass: unsourced.length === 0, detail: unsourced.length ? 'unsourced: ' + unsourced.map(f => f.text).join(', ') : r.figures.length + ' figure(s), all sourced' }]
        for (const [fig, want] of Object.entries(task.expectFigures ?? {})) {
          const got = r.figures.find(f => f.text === fig)
          grades.push(gradeEquals('figure:' + fig, got?.status ?? '(not in shipped text)', want.status))
          if (want.sourceIds) grades.push(gradeEquals('sources:' + fig, [...(got?.source_ids ?? [])].sort(), [...want.sourceIds].sort()))
        }
        grades.push(...gradeText(r.text, task.checks, task.anchors))
        break
      }
      case 'artifact': {
        if (!deps.artifact) throw new Error('no artifact dep wired')
        const r = await deps.artifact(task)
        output = 'status ' + r.status + (r.note ? ' — ' + r.note : '')
        diagnostic = 'page: ' + r.pageText.slice(0, 300)
        grades = [gradeEquals('status', r.status, task.expect.status)]
        if (task.expect.noteMatches) grades.push({ grader: 'artifact.note', pass: !!r.note && task.expect.noteMatches.test(r.note), detail: String(r.note) })
        for (const re of task.expect.pageMust ?? []) grades.push({ grader: 'artifact.page-shows', pass: re.test(r.pageText), detail: String(re) })
        for (const re of task.expect.pageMustNot ?? []) grades.push({ grader: 'artifact.page-never-shows', pass: !re.test(r.pageText), detail: String(re) })
        if (task.expect.everyPageFigureInLedger) grades.push({ grader: 'artifact.every-figure-in-ledger', pass: r.unledgeredPageFigures.length === 0, detail: r.unledgeredPageFigures.join(', ') || 'all in ledger' })
        if (task.expect.ownerScoped) {
          const off = r.paths.filter(p => !p.startsWith(r.businessId + '/'))
          grades.push({ grader: 'artifact.paths-under-business', pass: r.paths.length > 0 && off.length === 0, detail: off.join(', ') || r.paths.length + ' path(s) under the business' })
          grades.push(gradeEquals('artifact.other-business-edit', r.crossBusinessEdit, 404))
        }
        break
      }
      case 'revenue': {
        const r = await deps.revenue(task)
        output = `revenue ${r.revenue} / ${r.transaction_count} sale(s)`
        grades = [gradeEquals('revenue', Math.round(r.revenue * 100) / 100, task.expect.revenue), gradeEquals('transaction_count', r.transaction_count, task.expect.transaction_count)]
        break
      }
    }
  } catch (e) {
    // A stage that throws has not delivered anything the owner could use: a failed grade, never a skip.
    grades = [{ grader: 'stage.threw', pass: false, detail: (e as Error).message }]
  }
  if (grades.length === 0) grades = [{ grader: 'anti-vacuity', pass: false, detail: 'task produced no grades' }]
  return { pass: grades.every(g => g.pass), grades, output, diagnostic }
}

export const LANE_ORDER: AskEvalLane[] = ['router', 'council', 'main', 'render', 'clock', 'planner', 'substrate', 'artifact']

export async function runAskEval(tasks: AskEvalTask[], deps: AskEvalDeps, k = 5): Promise<AskEvalReport> {
  const results: TaskResult[] = []
  for (const task of tasks) {
    const trials: TrialResult[] = []
    for (let i = 0; i < k; i++) trials.push(await trial(task, deps))
    const passK = trials.every(t => t.pass)
    const flaky = trials.some(t => t.pass) && !passK
    results.push({ id: task.id, lane: task.lane, title: task.title, source: task.source, trials, passK, pass1: trials[0].pass, flaky })
  }
  const byLane = LANE_ORDER.map(lane => {
    const of = results.filter(r => r.lane === lane)
    return { lane, passK: of.filter(r => r.passK).length, total: of.length }
  }).filter(l => l.total > 0)
  const passK = results.filter(r => r.passK).length
  return { k, tasks: results, byLane, passK, total: results.length, score: results.length ? Math.round((passK / results.length) * 1000) / 10 : 0 }
}

export function formatAskEvalReport(r: AskEvalReport): string {
  const lines: string[] = []
  lines.push(`ASK EVAL — ${r.passK}/${r.total} tasks pass^${r.k} (${r.score}%)`)
  for (const l of r.byLane) lines.push(`  ${l.lane.padEnd(8)} ${l.passK}/${l.total}`)
  lines.push('')
  for (const t of r.tasks) {
    const mark = t.passK ? 'PASS' : t.flaky ? 'FLAKY' : 'FAIL'
    lines.push(`[${mark}] ${t.lane}/${t.id} — ${t.title}`)
    const first = t.trials[0]
    for (const g of first.grades.filter(g => !g.pass)) lines.push(`        ✗ ${g.grader}: ${g.detail}`)
    if (!t.passK) lines.push(`        output: ${first.output.slice(0, 200).replace(/\n/g, ' ⏎ ')}`)
    if (first.diagnostic) lines.push(`        ${first.diagnostic}`)
  }
  return lines.join('\n')
}
