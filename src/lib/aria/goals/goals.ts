import { supabaseAdmin } from '@/lib/supabase-admin'
import { turnGoal, type TurnGoal } from '@/lib/aria/privacy/turn-scope'

/**
 * PARITY-FEAT-1 P4 (parity G1, G2, G5) — GOALS: "Christmas trading", "cut waste 20%".
 *
 * Table (live since 20 Dec 2026, 20261220010934_parity_05_goals_memory_vector.sql):
 *   aria_goals(business_id, title 1..120 (trimmed), instructions ≤ 8000, target_metric enum|null,
 *     target_value, target_unit aud|pct|count, baseline_value, period_start, period_end,
 *     status active|paused|achieved|abandoned|archived, created_by, archived_at)
 *   CHECKs: (metric null) = (value null) · value ⇒ unit · end ≥ start · (archived) = (archived_at set)
 *   aria_conversations.goal_id and aria_tenant_files.goal_id link chats and files into a goal.
 * Owner-SELECT RLS only → admin client after the ownership check, every query business-scoped.
 *
 * GROUNDING-TEETH: a goal's target and baseline are what the OWNER typed. Aria is told them as the
 * owner's words and is told plainly that no progress figure has been measured — it is never handed a
 * number to present as progress.
 */
import { GOAL_METRICS, GOAL_UNITS, GOAL_STATUSES, METRIC_LABEL, metricLabel, MAX_GOAL_TITLE, MAX_GOAL_INSTRUCTIONS } from './goals-shared'
export { GOAL_METRICS, GOAL_UNITS, GOAL_STATUSES, METRIC_LABEL, MAX_GOAL_TITLE, MAX_GOAL_INSTRUCTIONS }
export const GOAL_COLUMNS = 'id, title, instructions, target_metric, target_value, target_unit, baseline_value, period_start, period_end, status, created_at, updated_at, archived_at'

const DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Validate a create (all fields) or a patch (only the fields given). Mirrors every CHECK so the owner
 * gets a sentence, not a 500. Returns the columns to write. Pure.
 */
export function validateGoal(
  raw: unknown, current: Record<string, unknown> | null, nowIso: string,
): { ok: true; row: Record<string, unknown> } | { ok: false; error: string } {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const row: Record<string, unknown> = {}
  const has = (k: string) => Object.prototype.hasOwnProperty.call(b, k)

  if (!current || has('title')) {
    const title = typeof b.title === 'string' ? b.title.replace(/\s+/g, ' ').trim() : ''
    if (!title) return { ok: false, error: 'A goal needs a name.' }
    if (title.length > MAX_GOAL_TITLE) return { ok: false, error: `Keep the name under ${MAX_GOAL_TITLE} characters.` }
    row.title = title
  }
  if (has('instructions')) {
    const ins = b.instructions == null ? null : String(b.instructions).trim() || null
    if (ins && ins.length > MAX_GOAL_INSTRUCTIONS) return { ok: false, error: `Instructions can be up to ${MAX_GOAL_INSTRUCTIONS} characters.` }
    row.instructions = ins
  }
  for (const k of ['target_value', 'baseline_value'] as const) {
    if (!has(k)) continue
    if (b[k] == null || b[k] === '') { row[k] = null; continue }
    const n = Number(b[k])
    if (!Number.isFinite(n)) return { ok: false, error: 'Targets must be numbers.' }
    row[k] = n
  }
  if (has('target_metric')) {
    const m = b.target_metric == null || b.target_metric === '' ? null : String(b.target_metric)
    if (m && !(GOAL_METRICS as readonly string[]).includes(m)) return { ok: false, error: 'Pick what to track from the list.' }
    row.target_metric = m
  }
  if (has('target_unit')) {
    const u = b.target_unit == null || b.target_unit === '' ? null : String(b.target_unit)
    if (u && !(GOAL_UNITS as readonly string[]).includes(u)) return { ok: false, error: 'Pick a unit: dollars, percent or a count.' }
    row.target_unit = u
  }
  for (const k of ['period_start', 'period_end'] as const) {
    if (!has(k)) continue
    const d = b[k] == null || b[k] === '' ? null : String(b[k])
    if (d && !DATE.test(d)) return { ok: false, error: 'Dates must be YYYY-MM-DD.' }
    row[k] = d
  }
  if (has('status')) {
    const s = String(b.status)
    if (!(GOAL_STATUSES as readonly string[]).includes(s)) return { ok: false, error: 'Unknown goal status.' }
    row.status = s
  }

  // Cross-field rules, judged on the row as it will be after the write.
  const after = { ...(current ?? {}), ...row }
  const metric = after.target_metric ?? null
  const value = after.target_value ?? null
  if ((metric == null) !== (value == null)) {
    return { ok: false, error: metric == null ? 'Pick what the target number tracks.' : 'Give the target a number, or clear what it tracks.' }
  }
  if (value != null && after.target_unit == null) return { ok: false, error: 'Pick a unit for the target.' }
  if (after.period_start && after.period_end && String(after.period_end) < String(after.period_start)) {
    return { ok: false, error: 'The end date is before the start date.' }
  }
  if ('status' in row) {
    row.archived_at = row.status === 'archived' ? ((current?.archived_at as string | null) ?? nowIso) : null
  }
  if (current) row.updated_at = nowIso
  return { ok: true, row }
}

function fmtValue(v: number | null, unit: string | null): string {
  if (v == null) return ''
  if (unit === 'aud') return '$' + (Number(v) || 0).toFixed(2)
  if (unit === 'pct') return v + '%'
  return String(v)
}

/**
 * The prompt block for a chat inside a goal. Pure. Every figure is labelled as the owner's own
 * target or starting point; the absence of a measured progress figure is stated as a fact (RULE 19),
 * so the model has no gap to fill with an estimate.
 */
export function goalFact(goal: TurnGoal | null | undefined): string {
  if (!goal) return ''
  const lines = ['\n\nTHIS CHAT IS PART OF THE OWNER\'S GOAL: "' + goal.title + '"' + (goal.status !== 'active' ? ' (status: ' + goal.status + ')' : '') + '.']
  if (goal.target_metric && goal.target_value != null) {
    const label = metricLabel(goal.target_metric)
    lines.push('The owner\'s own target: ' + label + ' ' + fmtValue(goal.target_value, goal.target_unit)
      + (goal.baseline_value != null ? ' (the owner\'s starting point: ' + fmtValue(goal.baseline_value, goal.target_unit) + ')' : '') + '.')
    // OTHER-AI-45 P5 — when progress was MEASURED from the ledger it is handed over as that fact (with its
    // window); otherwise the absence is stated, with the reason, exactly as before.
    if (goal.progress_line) lines.push(goal.progress_line + (/^Progress: unknown/.test(goal.progress_line) ? ' Do not estimate it.' : ' (computed from this business\'s own records by Aria\'s code — quote it as is.)'))
    else lines.push('No progress figure toward this target has been measured for this chat — progress comes only from the business\'s own records you query.')
  }
  if (goal.period_start || goal.period_end) {
    lines.push('Goal period: ' + (goal.period_start ?? 'open') + ' to ' + (goal.period_end ?? 'open') + '.')
  }
  if (goal.instructions) {
    lines.push('The owner\'s instructions for this goal (follow them unless a grounding or safety rule above says otherwise):\n' + goal.instructions)
  }
  return lines.join('\n') + (goal.files_block ?? '')
}

/** The current turn's goal block ('' outside a goal). Used at every prompt site beside talkStyleFact. */
export function turnGoalFact(): string {
  return goalFact(turnGoal())
}

/** A goal this business owns, in the shape a turn carries; null if absent/foreign/archived. */
export async function loadTurnGoal(businessId: string, goalId: string | null | undefined): Promise<TurnGoal | null> {
  if (!goalId || !/^[0-9a-f-]{36}$/i.test(goalId)) return null
  const { data, error } = await supabaseAdmin
    .from('aria_goals')
    .select('id, title, instructions, target_metric, target_value, target_unit, baseline_value, period_start, period_end, status, created_at')
    .eq('id', goalId)
    .eq('business_id', businessId)
    .maybeSingle()
  if (error) { console.error('[goals] goal read failed; chat runs without it:', error.message); return null }
  let g = data as TurnGoal | null
  if (g?.target_metric === 'custom') { try { const { readGoalNotes, withFood } = await import('./weekly-run'); g = withFood(g, await readGoalNotes(businessId)) } catch (e) { console.error('[goals] weekly notes not read:', (e as Error).message) } }
  if (!g || g.status === 'archived') return null
  const shaped: TurnGoal = {
    ...g,
    target_value: g.target_value == null ? null : Number(g.target_value),
    baseline_value: g.baseline_value == null ? null : Number(g.baseline_value),
  }
  // OTHER-AI-45 P5 — the goal's progress, measured from the ledger. A failure leaves it unset (the prompt then
  // says no figure was measured) — never a guessed number.
  if (shaped.target_metric && shaped.target_value != null) {
    try {
      const { goalProgress, progressLine } = await import('./progress')
      const { resolveBusinessTimezone } = await import('@/lib/aria/business-timezone')
      const p = await goalProgress(businessId, { ...shaped, created_at: (data as { created_at?: string } | null)?.created_at ?? null }, await resolveBusinessTimezone(businessId))
      shaped.progress_line = progressLine(p, shaped.target_value)
    } catch (e) { console.error('[goals] progress failed; chat runs without it:', (e as Error).message) }
  }
  return shaped
}

/** After a new chat's first answer inside a goal: the thread joins it (only if not already in one). */
export async function linkThreadToGoal(businessId: string, conversationId: string, goalId: string): Promise<void> {
  const { error } = await supabaseAdmin
    .from('aria_conversations')
    .update({ goal_id: goalId })
    .eq('id', conversationId)
    .eq('business_id', businessId)
    .is('goal_id', null)
    .eq('is_incognito', false)
  if (error) console.error('[goals] thread → goal link failed:', error.message)
}
