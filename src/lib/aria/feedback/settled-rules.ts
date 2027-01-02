import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { memoryWriteGate, classifySensitivity } from '@/lib/aria/memory/write-gate'
import { HOUSE_RULE_KIND } from '@/lib/aria/house-rules'

/**
 * MS-NOTICE (M87) — HOUSE RULES FROM HOW THE OWNER SETTLES THINGS.
 *
 * Three times in a row the owner gives the same answer to the same kind of suggestion: a rule is PROPOSED in plain words, with those three
 * cases beside it. It is stored exactly as the thumbs-down proposals are (rule-proposals.ts): switched off until the owner says yes.
 * No model is asked; the words come from the list below.
 *
 * WHAT A RULE CAN NEVER DO. A house rule is words Aria reads when she writes. Nothing that checks money, pay, permission or approval reads it:
 * those gates read aria_standing_rules and aria_approval_grants (proactive/policy.ts). On top of that:
 *   - a "yes" is proposed only for the kinds marked `yes`, never for prices, orders, pay or rosters, and it always says "still ask me";
 *   - only suggestions are in the list. A warning (till fraud, a card problem, a new sign-in, tax or food safety) is not, so saying no to
 *     three warnings never asks Aria to stop warning;
 *   - words that try to take the owner out of it are refused when the owner edits the rule (loosens()).
 */
export const SETTLED_PREFIX = 'settled:'
export const IN_A_ROW = 3
const DAYS = 90
const KINDS: Record<string, { label: string; yes?: true }> = {
  pricing: { label: 'price changes' }, price_adjustment: { label: 'price changes' }, cost_fell_price_same: { label: 'changing a price after a cost falls' }, reorder: { label: 'supplier orders' }, supplier_negotiation: { label: 'asking a supplier for a better price' },
  schedule: { label: 'roster changes' }, labour_optimisation: { label: 'roster changes' },
  flash_revenue: { label: 'short offers for a quiet time', yes: true }, menu_engineering: { label: 'menu changes', yes: true }, customer_acquisition: { label: 'ways to bring in new customers', yes: true }, winback: { label: 'messages to customers who stopped coming', yes: true },
  reward_window: { label: 'extra reward days', yes: true }, reel_publish: { label: 'posting a reel', yes: true }, goal_campaign_draft: { label: 'campaigns for a goal', yes: true }, waste_elimination: { label: 'ways to waste less', yes: true }, hypothesis: { label: 'ideas to test', yes: true },
}
export interface Answered { id: string; kind: string; title: string; yes: boolean; at: string }
export interface Settled { topic: string; yes: boolean; label: string; rule: string; cases: Answered[] }

export const ruleText = (label: string, yes: boolean) => (yes
  ? `I usually say yes to ${label}. Keep suggesting them, and still ask me each time.`
  : `I usually say no to ${label}. Do not suggest them unless I ask, or something important has changed.`)

/** The newest answers decide: one different answer and there is no pattern. Answers given in the same second were one tap on a list, so they count once. Pure. */
export function patterns(all: Answered[]): Settled[] {
  const by = new Map<string, Answered[]>()
  for (const a of [...all].sort((x, y) => Date.parse(y.at) - Date.parse(x.at))) { const k = KINDS[a.kind]; if (k) by.set(k.label, [...(by.get(k.label) ?? []), a]) }
  const out: Settled[] = []
  for (const [label, list] of by) {
    const yes = list[0].yes, run: Answered[] = []
    for (const a of list) { if (a.yes !== yes) break; if (!run.some(r => r.at.slice(0, 19) === a.at.slice(0, 19))) run.push(a) }
    if (run.length < IN_A_ROW || (yes && !list.every(a => KINDS[a.kind].yes))) continue
    out.push({ topic: `${SETTLED_PREFIX}${label.replace(/\W+/g, '_')}:${yes ? 'yes' : 'no'}`, yes, label, rule: ruleText(label, yes), cases: run.slice(0, IN_A_ROW) })
  }
  return out
}

/** Words that would take the owner, a limit or a permission out of it. Refused, whoever wrote them. Pure. */
export const loosens = (text: string) => /\b(without (asking|checking|my|approval|permission)|(do not|don.?t|no need to|never|stop) (ask(ing)?|check(ing)?)( with)? (me|us|first|for)|(auto(matically)?|always|just)[ -]?(approve|pay|send|order|refund|publish)|skip (the |my )?(approval|pin|password|check|limit)|ignore (the |my )?(limit|approval|permission|pin))/i.test(text)
export const LOOSENS = 'A house rule cannot take you out of a decision about money, pay, messages or permissions. Aria will still ask. Limits you have approved are under Aria, Rules and permissions.'

type Row = Record<string, unknown>
const title = (r: Row, d: Row) => String(r.title || d.title || d.description || d.product_name || '').trim().slice(0, 140)
/** What this owner answered, themselves. An approval given by a standing limit, or by time running out, is not an answer. */
export async function answeredByOwner(businessId: string, now = new Date()): Promise<{ ok: true; rows: Answered[] } | { ok: false; error: string }> {
  const since = new Date(now.getTime() - DAYS * 86400_000).toISOString()
  const { data: biz, error: e0 } = await supabaseAdmin.from('businesses').select('user_id').eq('id', businessId).maybeSingle()
  const owner = (biz as Row | null)?.user_id
  if (e0 || !owner) return { ok: false, error: e0?.message ?? 'no owner' }
  const [a, b] = await Promise.all([
    supabaseAdmin.from('agent_decisions').select('id, agent_type, decision_data, status, reviewed_at').eq('business_id', businessId).eq('reviewed_by', owner).in('status', ['approved', 'executed', 'rejected']).gte('reviewed_at', since).order('reviewed_at', { ascending: false }).limit(100),
    supabaseAdmin.from('aria_autopilot_actions').select('id, kind, action_type, title, action_data, status, resolved_at, outcome_note').eq('business_id', businessId).eq('resolved_by', owner).in('status', ['approved', 'executed', 'rejected']).gte('resolved_at', since).order('resolved_at', { ascending: false }).limit(100),
  ])
  if (a.error || b.error) return { ok: false, error: (a.error ?? b.error)!.message }
  return { ok: true, rows: [
    ...((a.data ?? []) as Row[]).map(r => ({ id: String(r.id), kind: String(r.agent_type), title: title(r, (r.decision_data ?? {}) as Row), yes: r.status !== 'rejected', at: String(r.reviewed_at) })),
    // rules-store.ts writes the owner's id on an approval their standing limit gave; its note gives it away.
    ...((b.data ?? []) as Row[]).filter(r => r.status === 'rejected' || !r.outcome_note || /^Approved /.test(String(r.outcome_note))).map(r => ({ id: String(r.id), kind: String(r.kind ?? r.action_type), title: title(r, (r.action_data ?? {}) as Row), yes: r.status !== 'rejected', at: String(r.resolved_at) })),
  ] }
}

/** Called after an answer is saved. Proposes, never switches on, never throws. */
export async function proposeRulesFromAnswers(businessId: string, now = new Date()): Promise<{ proposed: number; skipped?: string; error?: string }> {
  try {
    const gate = await memoryWriteGate(businessId)
    if (!gate.allowed) return { proposed: 0, skipped: gate.reason }
    const got = await answeredByOwner(businessId, now)
    if (!got.ok) return { proposed: 0, error: got.error }
    const found = patterns(got.rows); if (!found.length) return { proposed: 0 }
    const { data, error } = await allRows(supabaseAdmin.from('aria_business_memory').select('topic, deleted_at').eq('business_id', businessId).eq('kind', HOUSE_RULE_KIND).like('topic', SETTLED_PREFIX + '%').order('id'))
    if (error) return { proposed: 0, error: error.message }
    const rows = found.flatMap(p => {
      const had = ((data ?? []) as Array<{ topic: string | null; deleted_at: string | null }>).filter(r => r.topic === p.topic)
      if (had.some(r => !r.deleted_at)) return [] // waiting, in force, or switched off by the owner
      const away = had.map(r => r.deleted_at!).sort().at(-1)
      if (away && !p.cases.every(c => Date.parse(c.at) > Date.parse(away))) return [] // said no to it: only three new answers bring it back
      const sensitive = p.cases.some(c => classifySensitivity(c.title) === 'sensitive')
      if (sensitive && !gate.settings?.sensitiveOptIn) return []
      return [{ business_id: businessId, kind: HOUSE_RULE_KIND, content: p.rule, topic: p.topic, source_type: 'signal', confidence: 0.5, importance: 7, is_active: false, sensitivity: sensitive ? 'sensitive' : 'normal' }]
    })
    if (!rows.length) return { proposed: 0 }
    const { error: e } = await supabaseAdmin.from('aria_business_memory').insert(rows)
    return e ? { proposed: 0, error: e.message } : { proposed: rows.length }
  } catch (e) { console.error('[settled-rules] threw:', (e as Error).message); return { proposed: 0, error: (e as Error).message } }
}
/** For a route, after its own answer is saved: runs beside the reply. */
export async function learnFromAnswer(businessId: string): Promise<void> {
  const r = await proposeRulesFromAnswers(businessId); if (r.error) console.error('[settled-rules] not proposed:', r.error)
}
/** The rule for the other answer, if it is in force: two rules that disagree are worse than none. */
export const oppositeTopic = (topic: string) => (!topic.startsWith(SETTLED_PREFIX) ? null : topic.endsWith(':yes') ? topic.slice(0, -4) + ':no' : topic.slice(0, -3) + ':yes')
