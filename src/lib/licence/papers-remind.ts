/** M277 — the owner's one notice about the shop's papers, next to the certificate reminders (same daily run). Sends nothing to anyone. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { businessToday } from '@/lib/date-au'
import { upsertOwnerNotice } from '@/lib/training/reminders'
import { needsYou, type PaperRow } from './papers'

export async function papersOf(businessId: string): Promise<PaperRow[]> {
  const { data, error } = await supabaseAdmin.from('compliance_items').select('id, title, category, expiry_date, status').eq('business_id', businessId).like('category', 'licence_%')
  if (error) throw new Error(error.message)
  return (data ?? []) as PaperRow[]
}
export async function runPaperReminders(now: Date = new Date()): Promise<{ told: number }> {
  const { data, error } = await allRows(supabaseAdmin.from('compliance_items').select('id, business_id, title, category, expiry_date, status, reminder_enabled, businesses(timezone)').like('category', 'licence_%').not('expiry_date', 'is', null).order('id'))
  if (error) throw new Error(error.message)
  const by = new Map<string, { tz: string | null; rows: PaperRow[] }>()
  for (const r of (data ?? []) as unknown as Array<PaperRow & { business_id: string; reminder_enabled: boolean | null; businesses: { timezone: string | null } | null }>) {
    const b = by.get(r.business_id) ?? { tz: r.businesses?.timezone ?? null, rows: [] }
    if (r.reminder_enabled !== false) b.rows.push(r)
    by.set(r.business_id, b)
  }
  let told = 0
  for (const [id, b] of by) {
    const list = needsYou(b.rows, businessToday(b.tz, now))
    if (!list.length) {
      // Renewed: yesterday's notice is no longer true.
      const { error: e } = await supabaseAdmin.from('aria_notifications').update({ read: true }).eq('business_id', id).eq('type', 'licence').eq('read', false)
      if (e) console.error('[paper reminders] old notice not closed:', e.message)
      continue
    }
    const first = list[0]
    await upsertOwnerNotice(id, {
      type: 'licence', title: first.ended ? `${first.name} has ended` : `${first.name} ends soon`,
      // No day count: the same facts must read the same tomorrow, or it would come back unread every day.
      message: list.map(p => `${p.name}: ${p.words.replace(/, in \d+ days?$/, '').toLowerCase()}.${p.stops ? ' ' + p.stops : ''}`).join(' ').slice(0, 600),
      url: '/dashboard/compliance', label: 'Open licences',
    })
    told++
  }
  return { told }
}
