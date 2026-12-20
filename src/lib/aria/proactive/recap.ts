import { supabaseAdmin } from '@/lib/supabase-admin'
import { getRevenueForRange } from '@/lib/aria/revenue-snapshot'
import { addDaysYmd } from '@/lib/date-au'
import { venueClock } from './schedule'

/**
 * PARITY-12 P3/P5 — the morning brief (REUSED, never regenerated) and the weekly recap (code-first, $0).
 *
 * BRIEF: the batch pipeline already writes `aria_daily_briefings` (daily-briefing-submit h16 → poll h03,
 * Batch API, 50% off). This only READS today's row (venue date) and hands it to the channels. No row → no
 * brief that day: nothing is invented to fill the gap.
 *
 * RECAP: last 7 venue days vs the 7 before, from getRevenueForRange (the canonical revenue rail:
 * status='completed', venue-timezone boundaries), plus what Aria did and what waits. Every figure is read,
 * never estimated; a missing comparison says so in words (GROUNDING-TEETH). The audio is the same text
 * spoken by the owner's configured TTS (api/voice/tts) — no TTS key, no audio, the text is the recap.
 */

export async function todaysBrief(businessId: string, tz: string | null, now = new Date()): Promise<{ date: string; content: string } | null> {
  const date = venueClock(tz, now).date
  const { data, error } = await supabaseAdmin.from('aria_daily_briefings').select('briefing_date, content')
    .eq('business_id', businessId).eq('briefing_date', date).limit(1).maybeSingle()
  if (error) throw new Error('brief read failed: ' + error.message)
  const content = typeof data?.content === 'string' ? data.content.trim() : ''
  return content ? { date, content } : null
}

/** A text-message-sized brief: the first sentences up to ~260 chars, markdown stripped. */
export function shortBrief(content: string, max = 260): string {
  const plain = content.replace(/[#*_`>|]/g, '').replace(/\[(.*?)\]\(.*?\)/g, '$1').replace(/\s+/g, ' ').trim()
  if (plain.length <= max) return plain
  const cut = plain.slice(0, max)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
  return (end > 40 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '…')
}

const money = (n: number) => '$' + (Number(n) || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export interface WeeklyRecap {
  text: string
  period: { start: string; end: string }
  facts: { revenue: number; transactions: number; prior_revenue: number; prior_transactions: number; change_pct: number | null; waiting: number | null; jobs_done: number | null; held_by_rules: number | null }
}

/** Pure wording from read facts — unit-tested; never adds a figure that is not in `facts`. */
export function recapText(name: string, f: WeeklyRecap['facts'], period: WeeklyRecap['period']): string {
  const lines: string[] = []
  lines.push('Your week at ' + (name || 'the business') + ', ' + period.start + ' to ' + period.end + '.')
  if (f.transactions === 0) lines.push('No completed sales were recorded this week.')
  else {
    let s = 'Takings were ' + money(f.revenue) + ' from ' + f.transactions + ' sale' + (f.transactions === 1 ? '' : 's') + '.'
    if (f.change_pct === null) s += f.prior_transactions === 0 ? ' There were no sales the week before to compare with.' : ''
    else s += ' That is ' + (f.change_pct >= 0 ? 'up ' : 'down ') + Math.abs(f.change_pct).toFixed(1) + '% on the week before (' + money(f.prior_revenue) + ').'
    lines.push(s)
  }
  if (f.jobs_done !== null && f.jobs_done > 0) lines.push('Aria finished ' + f.jobs_done + ' job' + (f.jobs_done === 1 ? '' : 's') + ' for you.')
  if (f.held_by_rules !== null && f.held_by_rules > 0) lines.push('Your rules held ' + f.held_by_rules + ' thing' + (f.held_by_rules === 1 ? '' : 's') + ' for you to check.')
  if (f.waiting === null) lines.push('I could not read what is waiting for you right now.')
  else if (f.waiting > 0) lines.push(f.waiting + ' decision' + (f.waiting === 1 ? ' is' : 's are') + ' waiting for you.')
  else lines.push('Nothing is waiting for you.')
  return lines.join(' ')
}

async function countOrNull(q: PromiseLike<{ count: number | null; error: { message: string } | null }>, what: string): Promise<number | null> {
  const { count, error } = await q
  if (error) { console.error('[proactive/recap] ' + what + ' count failed:', error.message); return null }
  return count ?? 0
}

export async function buildWeeklyRecap(businessId: string, now = new Date()): Promise<WeeklyRecap> {
  const { data: biz, error } = await supabaseAdmin.from('businesses').select('name, timezone').eq('id', businessId).maybeSingle()
  if (error) throw new Error('business read failed: ' + error.message)
  const tz = (biz?.timezone as string | null) ?? null
  const today = venueClock(tz, now).date
  const end = addDaysYmd(today, -1)
  const start = addDaysYmd(today, -7)
  const [cur, prior] = await Promise.all([
    getRevenueForRange(businessId, start, end, tz),
    getRevenueForRange(businessId, addDaysYmd(start, -7), addDaysYmd(start, -1), tz),
  ])
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString()
  const [waiting, jobsDone, held] = await Promise.all([
    countOrNull(supabaseAdmin.from('aria_autopilot_actions').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('status', 'pending'), 'waiting'),
    countOrNull(supabaseAdmin.from('aria_user_tasks').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('status', 'done').gte('completed_at', since), 'jobs'),
    countOrNull(supabaseAdmin.from('aria_rule_firings').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('outcome', 'held_for_approval').gte('created_at', since), 'firings'),
  ])
  const change = prior.transaction_count > 0 && prior.revenue > 0 ? ((cur.revenue - prior.revenue) / prior.revenue) * 100 : null
  const facts = { revenue: cur.revenue, transactions: cur.transaction_count, prior_revenue: prior.revenue, prior_transactions: prior.transaction_count, change_pct: change, waiting, jobs_done: jobsDone, held_by_rules: held }
  const period = { start, end }
  return { text: recapText((biz?.name as string) ?? '', facts, period), period, facts }
}
