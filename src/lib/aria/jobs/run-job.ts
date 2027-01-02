import { supabaseAdmin } from '@/lib/supabase-admin'
import { findJobSkill } from '@/lib/aria/skills/registry'
import { detectArtifactRequest, provisionalTitle, type ArtifactAsk } from '@/lib/artifacts/kinds'
import { detectWorkshop, workshopTitle } from '@/lib/artifacts/workshop/intent'
import { classifyDeliverableKind, generateDeliverable, DeliverableFailedError, type DeliverableKind } from '@/lib/aria/deliverables'
import { filterUngrounded } from '@/lib/aria/validate-summary'

/**
 * GAPS-1 (K3 / K9 / G3) — EACH BACKGROUND JOB GOES TO THE MAKER THAT CAN DO IT.
 *
 * Every job was handed to generateDeliverable(…, 'dashboard'), which reads sales and nothing else: "draft next
 * week's roster and order", "compare my suppliers" and "BAS pack" all failed as "not a report view", with a raw
 * provider error shown to the owner. Now, decided in code:
 *   skills    a built-in job (BAS, order, roster, menu costing, close, reviews). Two asked → two real steps.
 *   document  something the artifact maker makes (a letter, a menu, a report, slides)
 *   view      a sales dashboard, ranking or scorecard — the old maker, for what it is good at
 *   written   anything else: Aria reads the records with read-only tools and writes it up; every figure is
 *             checked against what was read, and a line with a figure nobody read is taken out and counted
 * Nothing here sends, spends or changes a record. Skills still only draft.
 */
export type JobPlan =
  | { maker: 'skills'; slugs: string[] }
  | { maker: 'document'; ask: ArtifactAsk }
  | { maker: 'workshop'; ext: string | null }
  | { maker: 'view'; kind: DeliverableKind }
  | { maker: 'written' }

const SKILL_ASKS: Array<[RegExp, string]> = [
  [/\b(bas|gst return)\b/i, 'bas'],
  [/\b(draft|prepare|make|do|write|raise|put together|build|plan)\b[^.]{0,60}\b(purchase|supplier|stock|weekly)? ?orders?\b/i, 'order'],
  [/\b(draft|prepare|make|do|write|build|plan)\b[^.]{0,60}\b(roster|rota)\b/i, 'roster'],
  [/\b(menu cost(ing)?|cost(ing)? (review )?(of )?(my |the )?menu|menu margins?)\b/i, 'menu'],
  [/\b(end[- ]of[- ]day|close[- ]?(out|up)?|cash[- ]?up) (report|summary|check|close)\b/i, 'close'],
  [/\b(repl(y|ies)|respond|responses?)\b[^.]{0,30}\breviews?\b/i, 'reviews'],
]
const VIEW = /\b(dashboard|scorecard|kpis?|overview|trend|rank(ing)?|leaderboard|(top|best|worst|bottom)[ -]?(\d+ )?(sell\w*|products?|items?|customers?|days?)|(sales|revenue|takings) (report|summary|by))\b/i
const NOT_SALES = /\b(suppliers?|invoices?|bills?|roster|staff|wages?|stock ?take|expenses?|competitors?|reviews?|bookings?|leases?)\b/i

export function planJob(prompt: string): JobPlan {
  const slugs = SKILL_ASKS.filter(([re]) => re.test(prompt)).map(([, s]) => s).filter(s => findJobSkill(s))
  if (slugs.length > 0) return { maker: 'skills', slugs }
  const ask = detectArtifactRequest(prompt)
  const shop = detectWorkshop(prompt, !!ask)
  if (shop) return { maker: 'workshop', ext: shop.ext }
  if (ask) return { maker: 'document', ask }
  const kind = classifyDeliverableKind(prompt)
  if (VIEW.test(prompt) && !NOT_SALES.test(prompt)) return { maker: 'view', kind: kind ?? 'dashboard' }
  return { maker: 'written' }
}

/** What went wrong, in the owner's words. The raw error goes to the log. */
export function plainJobError(raw: string): string {
  if (/credit balance|billing|insufficient|402/i.test(raw)) return 'Aria’s AI service is out of credit, so this could not run. Try again once it is topped up.'
  if (/rate.?limit|429|overloaded|529|capacity/i.test(raw)) return 'Aria’s AI service was too busy. Try again in a few minutes.'
  if (/timed? ?out|abort/i.test(raw)) return 'This took too long and was stopped. Try asking for a smaller piece of it.'
  if (/token expired|reconnect|not connected/i.test(raw)) return raw.length < 160 ? raw : 'A connected account needs reconnecting in Settings, Connections.'
  const m = /^Deliverable could not be produced: (.+)$/i.exec(raw)
  if (m) return m[1].slice(0, 300)
  return /[{}<>]|\b(select|column|relation|undefined|null|TypeError|fetch failed|PGRST)\b/i.test(raw) ? 'Something went wrong on Aria’s side, so this did not finish. Try again.' : raw.slice(0, 300)
}

export interface JobStep { label: string; state: 'pending' | 'active' | 'done' | 'failed' }
export class JobCancelled extends Error {}
export interface JobResult { outputId: string; title: string; note: string | null }

/** Real steps only: each is written when it starts and when it ends, and a stop is honoured between them. */
export function stepWriter(taskId: string) {
  const steps: JobStep[] = []
  const save = async () => {
    const { data, error } = await supabaseAdmin.from('aria_user_tasks').update({ steps, progress_step: Math.max(0, steps.length - 1), updated_at: new Date().toISOString() }).eq('id', taskId).neq('status', 'cancelled').select('id')
    if (error) { console.error('[job] step not saved:', error.message); return }
    if ((data ?? []).length === 0) throw new JobCancelled()
  }
  return {
    steps,
    async start(label: string) {
      const last = steps[steps.length - 1]
      if (last?.label === label && last.state === 'active') return
      if (last?.state === 'active') last.state = 'done'
      steps.push({ label, state: 'active' })
      await save()
    },
  }
}

const READ_TOOLS = new Set(['query_sales', 'get_sales_list', 'query_inventory', 'query_customers', 'compare_periods', 'query_bookings', 'query_calendar', 'query_online_orders', 'query_business_data', 'run_calculation', 'get_hourly_sales', 'get_product_sales_detail', 'get_cashier_performance', 'query_bank_balance', 'get_business_profile', 'get_top', 'get_summary', 'get_money_made', 'get_reviews', 'get_profit_leaks', 'web_search'])
const LABEL: Record<string, string> = { query_inventory: 'Reading your stock', query_customers: 'Reading your customers', query_bookings: 'Reading your bookings', query_calendar: 'Reading your calendar', get_reviews: 'Reading your reviews', query_bank_balance: 'Reading your bank balance', get_money_made: 'Working out what you made', get_business_profile: 'Reading your business details', run_calculation: 'Working out the figures', web_search: 'Searching the web', query_online_orders: 'Reading your online orders' }
const stepFor = (tool: string, input: unknown) => {
  const e = (input as { entity?: unknown } | null)?.entity
  return tool === 'query_business_data' && typeof e === 'string' ? 'Reading your ' + e.replace(/_/g, ' ') : LABEL[tool] ?? 'Reading your sales'
}

const DATES = /\b(\d{4})-(\d{2})-(\d{2})(?:T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?|\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g
const datesIn = (t: string) => [...t.matchAll(DATES)].map(m => (m[1] ? m[1] + '-' + m[2] + '-' + m[3] : m[6] + '-' + m[5].padStart(2, '0') + '-' + m[4].padStart(2, '0')))
/**
 * Drop every line whose figures were in nothing that was read. Table rows and prose alike. A date proves only that date:
 * its parts used to count as figures, so on the 25th of a month an invented $25.00 passed. Pure.
 */
export function keepCheckedLines(markdown: string, sources: string): { text: string; dropped: number } {
  let dropped = 0
  const days = new Set(datesIn(sources)), figures = sources.replace(DATES, ' ')
  const text = markdown.split('\n').filter(l => {
    if (!/\d/.test(l) || /^\s*\|?[\s:|-]+\|?\s*$/.test(l)) return true
    const ok = datesIn(l).every(d => days.has(d)) && filterUngrounded([l.replace(DATES, ' ')], figures).dropped.length === 0
    if (!ok) dropped++
    return ok
  }).join('\n').trim()
  return { text, dropped }
}

const WRITER = `You are Aria, doing one job for the owner of an Australian small business while they are away. Read what you need with your tools, then write the result.
- Start with the answer in one or two sentences, then the detail in short sections or a table. No preamble.
- Every figure must come from a tool result in this job. If something is not in the records, say it is unknown and what would make it known. Never estimate.
- You can only read. Nothing is sent, ordered or changed. If the job needs an action, write exactly what you would do so the owner can approve it.
- Never answer whether a food is safe for an allergy or diet: say to check the product's own label and records.
- Dollars as $1,234.50. Dates as 23/12/2026.`

async function written(businessId: string, prompt: string, context: string, w: ReturnType<typeof stepWriter>): Promise<{ text: string; note: string | null }> {
  const { callModel } = await import('@/lib/ai/gateway')
  const { ARIA_POS_TOOLS, executePOSTool } = await import('@/lib/aria-tools')
  const { RunTaint } = await import('@/lib/aria/taint')
  const tools = ARIA_POS_TOOLS.filter(t => READ_TOOLS.has(t.name))
  const { resolveBusinessTimezone } = await import('@/lib/aria/business-timezone')
  const { todayAEST } = await import('@/lib/date-au')
  const today = todayAEST(await resolveBusinessTimezone(businessId))
  let last = ''
  // Cheap model first; the stronger one only when that answer failed or lost figures to the check.
  for (const model of ['haiku', 'sonnet'] as const) {
    await w.start('Reading your records')
    const read: string[] = [prompt, context, today]
    let stop: unknown = null
    const taint = new RunTaint({ ownerText: prompt, context }) // V2 — a job reads people too
    const r = await callModel({
      businessId, agentKey: 'ask_aria', role: 'document', model, systemPrompt: WRITER + '\nToday is ' + today + '.' + context, userPrompt: prompt,
      maxTokens: 3000, maxIterations: 8, timeoutMs: 110_000, requestSummary: 'background job', tools,
      executeTool: async (name, input) => {
        if (!READ_TOOLS.has(name)) return { error: 'This job can only read.' }
        try { await w.start(stepFor(name, input)) } catch (e) { stop = e; return { error: 'The owner stopped this job.' } }
        const leaving = taint.check(name, input)
        if (leaving) return leaving
        const out = await executePOSTool(name, input as Record<string, unknown>, businessId)
        taint.note(name, input, out)
        read.push(JSON.stringify(out) ?? '')
        return out
      },
    })
    if (stop) throw stop
    if (!r.ok || !r.raw?.trim()) { last = r.error_message ?? 'no answer'; if (/credit balance|billing/i.test(last)) break; continue }
    await w.start('Checking every figure')
    const checked = keepCheckedLines(r.raw.trim(), read.join('\n'))
    if (checked.text.length < 40 || (checked.dropped > 0 && model === 'haiku')) { last = 'the figures could not be checked against your records'; continue }
    return { text: checked.text, note: checked.dropped > 0 ? checked.dropped + (checked.dropped === 1 ? ' line was' : ' lines were') + ' left out because a figure in it could not be traced to your records.' : null }
  }
  throw new Error(last || 'no answer')
}

async function saveDocument(businessId: string, title: string, prompt: string, markdown: string, note: string | null, taskId: string): Promise<string> {
  const { reportHtml } = await import('@/lib/aria/research/engine')
  const { data, error } = await supabaseAdmin.from('aria_task_outputs').insert({
    business_id: businessId, title, task_prompt: prompt.slice(0, 4000), output_kind: 'document',
    render_html: reportHtml(title, markdown, 'Made by Aria from your own records' + (note ? ' · ' + note : '')),
    data_snapshot: { text: markdown, job_id: taskId }, status: note ? 'partial' : 'ready', ...(note ? { status_note: note } : {}),
  }).select('id').maybeSingle()
  if (error || !data) throw new Error('The result could not be saved' + (error ? ': ' + error.message : ''))
  return data.id as string
}

export async function runJob(p: { taskId: string; businessId: string; title: string; prompt: string; industry: string; goalId?: string | null }): Promise<JobResult> {
  const { isDietarySafetyQuestion } = await import('@/lib/aria/verifier')
  if (isDietarySafetyQuestion(p.prompt)) throw new Error('Aria does not answer allergy or dietary safety questions. Check the product’s own label and records.')
  const w = stepWriter(p.taskId)
  let context = ''
  if (p.goalId) {
    const { loadTurnGoal, goalFact } = await import('@/lib/aria/goals/goals')
    const goal = await loadTurnGoal(p.businessId, p.goalId)
    if (goal) {
      const { goalFilesBlock } = await import('@/lib/aria/goals/goal-files')
      goal.files_block = await goalFilesBlock(p.businessId, p.goalId, p.prompt)
      context = goalFact(goal)
    }
  }
  const plan = planJob(p.prompt)

  if (plan.maker === 'skills') {
    const { runJobSkill } = await import('@/lib/aria/ask/strategies/skill')
    const parts: string[] = [], failed: string[] = []
    for (const slug of plan.slugs) {
      const skill = findJobSkill(slug)!
      await w.start(skill.name)
      try { parts.push('## ' + skill.name + '\n\n' + (await runJobSkill(skill, p.businessId, '/' + skill.slash)).text) }
      catch (e) { console.error('[job] skill ' + slug + ' failed:', (e as Error).message); w.steps[w.steps.length - 1].state = 'failed'; failed.push(skill.name) }
    }
    if (parts.length === 0) throw new Error(failed.join(' and ') + ' could not be read from your records just now.')
    const note = failed.length ? failed.join(' and ') + ' could not be done; the rest is here.' : null
    return { outputId: await saveDocument(p.businessId, p.title, p.prompt, parts.join('\n\n'), note, p.taskId), title: p.title, note }
  }

  // FILES-1 — any other file or design.
  if (plan.maker === 'workshop') {
    await w.start('Making the file')
    const { startArtifact } = await import('@/lib/artifacts/engine')
    const { runWorkshop } = await import('@/lib/artifacts/workshop/run')
    const title = workshopTitle(p.prompt, plan.ext)
    const id = await startArtifact({ businessId: p.businessId, userId: null, conversationId: null, request: p.prompt + context, kind: 'other', title })
    const out = await runWorkshop(id, { businessId: p.businessId, userId: null, conversationId: null, request: p.prompt + context, title })
    if (out.status === 'failed') throw new Error(out.statusNote ?? 'The file could not be made.')
    return { outputId: id, title, note: out.statusNote }
  }

  if (plan.maker === 'document') {
    await w.start('Making the document')
    const { createArtifact } = await import('@/lib/artifacts/engine')
    const out = await createArtifact({ businessId: p.businessId, userId: null, conversationId: null, request: p.prompt + context, kind: plan.ask.kind, layout: plan.ask.layout, title: provisionalTitle(plan.ask, p.prompt) })
    if (out.status === 'failed' || out.status === 'unable') throw new Error(out.statusNote ?? 'The document could not be made.')
    return { outputId: out.artifactId, title: out.title, note: out.statusNote }
  }

  if (plan.maker === 'view') {
    await w.start('Reading your sales')
    try {
      const r = await generateDeliverable(p.businessId, null, p.prompt, plan.kind, p.industry)
      return { outputId: r.outputId, title: r.title, note: null }
    } catch (e) {
      // "Not a report view" is not a failed job: it is the wrong maker. Anything else is a real failure.
      if (!(e instanceof DeliverableFailedError)) throw e
      console.warn('[job] sales view declined, writing it up instead:', e.reason)
    }
  }
  const out = await written(p.businessId, p.prompt, context, w)
  await w.start('Saving it')
  return { outputId: await saveDocument(p.businessId, p.title, p.prompt, out.text, out.note, p.taskId), title: p.title, note: out.note }
}
