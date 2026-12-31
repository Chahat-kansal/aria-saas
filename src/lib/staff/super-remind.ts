/** M15 — one reminder a pay, when its super has 3 business days or less left. Said once: the pay's own id is looked for before it is written, so a date that moves
 * (the pay marked as paid on another day, or some people's super sent) never brings a second one. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { createDecision } from '@/lib/decisions/createDecision'
import { loadSuperPays } from './super-due-load'

const say = (ymd: string) => new Date(ymd + 'T00:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'long', timeZone: 'UTC' })

export async function remindSuper(businessId: string, now = new Date()): Promise<number> {
  const due = (await loadSuperPays(businessId, now)).pays.filter(p => p.state === 'soon' || p.state === 'late')
  if (!due.length) return 0
  const { data, error } = await allRows<{ title: string | null; action_data: { run_id?: string } | null }>(supabaseAdmin.from('aria_autopilot_actions').select('id,title,action_data').eq('business_id', businessId).eq('action_type', 'super_reminder').order('id'))
  if (error) throw new Error('reminders read failed: ' + error.message)
  const runs = new Set((data ?? []).map(r => r.action_data?.run_id)), titles = new Set((data ?? []).map(r => r.title))
  let said = 0
  for (const p of due) {
    const title = `Send super for ${say(p.period_start)} to ${say(p.period_end)}: due by ${say(p.due)}`
    if (runs.has(p.run_id) || titles.has(title)) continue
    const n = p.who.filter(w => !w.sent_on).length
    const id = await createDecision({ business_id: businessId, domain: 'compliance', kind: 'super_reminder', category: 'compliance', action_type: 'super_reminder', title, amount_cents: p.unsent_cents, payload: { run_id: p.run_id, url: '/dashboard/staff/payroll?tab=super' },
      subtitle: `$${(p.unsent_cents / 100).toFixed(2)} for ${n} ${n === 1 ? 'person' : 'people'}. ${p.state === 'late' ? 'The last day has passed, so send it now and tell your accountant.' : 'It has to be in each fund by then, and money can take days to arrive.'} Open Payroll, then Super, to mark it as sent.`, actor: 'cron' })
    if (id) said++
  }
  return said
}
