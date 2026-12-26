/** M15 — reminders to the owner about super on pay runs: one before the date and one after it, per run, never twice. Called by the bas-monitor cron. Nothing goes to staff, funds or the ATO. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { createDecision } from '@/lib/decisions/createDecision'
import { addDaysYmd, formatAuDate } from '@/lib/date-au'
import { loadSuperRuns } from './pay-super-load'

/** A run this long past its date is on the payroll page and in "Needs you"; it does not get a new message. */
const STALE_DAYS = 30
export async function remindSuper(businessId: string, now = new Date()): Promise<number> {
  const { today, runs } = await loadSuperRuns(businessId, now)
  const due = runs.filter(r => r.due && (r.state === 'soon' || (r.state === 'late' && r.due >= addDaysYmd(today, -STALE_DAYS))))
  if (!due.length) return 0
  const wanted = due.map(r => {
    const pay = `${formatAuDate(r.period_start)} to ${formatAuDate(r.period_end)}`, money = `$${(r.unsent_cents / 100).toFixed(2)}`
    return r.state === 'late'
      ? { r, title: `Super for the pay of ${pay} is past its date`, subtitle: `${money} is not marked as sent. The funds had to have it by ${formatAuDate(r.due!)}. If you have sent it, mark it on the pay run. If not, pay the funds as soon as you can.` }
      : { r, title: `Super for the pay of ${pay} is due soon`, subtitle: `${money} must be in the funds by ${formatAuDate(r.due!)}. Send it a few days before, then mark it on the pay run. Aria does not pay it.` }
  })
  const { data, error } = await allRows<{ title: string }>(supabaseAdmin.from('aria_autopilot_actions').select('title').eq('business_id', businessId).eq('action_type', 'super_reminder').in('title', wanted.map(w => w.title)).order('id'))
  if (error) throw new Error('reminders read failed: ' + error.message)   // not knowing what was said is no reason to say it again
  const said = new Set((data ?? []).map(x => x.title))
  let n = 0
  for (const w of wanted) {
    if (said.has(w.title)) continue
    const id = await createDecision({ business_id: businessId, domain: 'compliance', kind: 'super_reminder', category: 'compliance', action_type: 'super_reminder', title: w.title, subtitle: w.subtitle, amount_cents: w.r.unsent_cents, payload: { run_id: w.r.run_id, due: w.r.due }, actor: 'cron' })
    if (id) n++   // null = it was not saved, and createDecision has logged why
  }
  return n
}
