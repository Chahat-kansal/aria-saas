import { supabaseAdmin } from '@/lib/supabase-admin'
import { channelStatus, deliverToOwner, loadPrefs } from '@/lib/aria/proactive/channels'
import { runKey } from '@/lib/aria/proactive/run-key'
import { dollars } from '@/lib/money/made'
import { LINK_HOURS, makeApproveToken } from './approve-link'
import { needsSignIn } from './link-rule'

const AT_ONCE = 3, A_DAY = 8, SAID = 'Approve: '
/**
 * M188 — one message for one decision, through the channels the owner already linked (text, WhatsApp, or email when neither went). Called each hour outside quiet
 * hours. Returns the decisions told about, so the grouped nudge leaves them out. The ledger slot is claimed before sending: nothing is ever sent twice.
 */
export async function sendApproveLinks(bid: string, now = new Date()): Promise<Set<string>> {
  const out = new Set<string>(), prefs = await loadPrefs(bid), up = channelStatus()
  if (!prefs.approve_links.on || !((up.sms && prefs.sms.on && prefs.sms.verified_at) || (up.whatsapp && prefs.whatsapp.on && prefs.whatsapp.verified_at) || (up.email && prefs.email.on))) return out
  const since = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()
  const [w, sent] = await Promise.all([
    supabaseAdmin.from('aria_autopilot_actions').select('id, business_id, domain, kind, action_type, title, description, amount_cents, requires_stepup, expires_at, action_data, priority, created_at').eq('business_id', bid).eq('status', 'pending').gte('created_at', since(25)).order('created_at', { ascending: false }).limit(100),
    supabaseAdmin.from('owner_notifications').select('subject_id').eq('business_id', bid).eq('subject_type', 'job').eq('reason', 'job_needs_input').gte('created_at', since(24)).like('title', SAID + '%'),
  ])
  if (w.error || sent.error) throw new Error((w.error ?? sent.error)!.message)
  const key = (id: unknown) => runKey('approve-link', bid, String(id)), had = new Set((sent.data ?? []).map(r => String(r.subject_id)))
  const room = Math.min(AT_ONCE, A_DAY - had.size); if (room <= 0) return out
  const rows = ((w.data ?? []) as Array<Record<string, unknown>>).filter(r => !needsSignIn(r) && !had.has(key(r.id)) && (!r.expires_at || Date.parse(String(r.expires_at)) > now.getTime()) && !['brain_observation', 'aeo_profile_gaps'].includes(String(r.kind)))
  rows.sort((a, b) => Number(b.priority === 'urgent') - Number(a.priority === 'urgent'))
  const site = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.ariaos.site'
  for (const r of rows.slice(0, room)) {
    const path = '/approve#' + makeApproveToken(r, now), amount = typeof r.amount_cents === 'number' ? ` (${dollars(r.amount_cents / 100)})` : '', title = String(r.title)
    const d = await deliverToOwner({
      businessId: bid, kind: 'approve', subjectKey: key(r.id), subjectType: 'job', reason: 'job_needs_input', noPush: true,
      title: SAID + title, url: path, urlLabel: 'See it and approve',
      body: `${title}${amount}\n${r.description ?? ''}\nThe link works once, for ${LINK_HOURS} hours. Do not pass it on.`,
      short: `Aria: ${title.length > 130 ? title.slice(0, 129) + '…' : title}${amount}. See it and approve, for ${LINK_HOURS} hours: ${site}${path}`,
    }, { now })
    if (['sms', 'whatsapp', 'email'].some(c => d.channels[c as 'sms'] === 'sent')) out.add(String(r.id))
  }
  return out
}
