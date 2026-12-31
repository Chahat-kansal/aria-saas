/** M16 — is each switch in decides.ts on for this business, right now? Reads only. A setting that cannot be read is 'unknown', never 'off'. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { actsAlone, asSwitch, switchedOn } from '@/lib/agents/switch'
import { normaliseAuto } from '@/lib/staff/auto-roster'
import { normaliseEarlyPay } from '@/lib/staff/early-pay'
import { normaliseHiring } from '@/lib/staff/hiring'
import { normaliseTeamRules } from '@/lib/staff/team-rules'
import { normaliseSettings } from '@/lib/inbox/pure'
import { AGENT_TYPES } from '@/lib/inbox/types'
import { readAlcoholHours } from '@/lib/licence/alcohol'
import type { Now, SwitchKey } from './decides'

interface Row { agent_type: string; enabled: boolean | null; mode: string | null; config: unknown }
const on = (x: boolean): Now => (x ? 'on' : 'off')

export async function decidesNow(businessId: string): Promise<Record<SwitchKey, Now>> {
  const [agents, loyalty, biz] = await Promise.all([
    supabaseAdmin.from('agent_settings').select('agent_type,enabled,mode,config').eq('business_id', businessId).limit(500),
    supabaseAdmin.from('pos_loyalty_config').select('program_enabled,program_type,birthday_enabled,winback_enabled,fraud_auto_hold,points_expiry_days').eq('business_id', businessId).limit(1).maybeSingle(),
    supabaseAdmin.from('businesses').select('review_auto_request_enabled,loyalty_points_expiry_months,enterprise_policies').eq('id', businessId).limit(1).maybeSingle(),
  ])
  for (const [what, r] of [['agent_settings', agents], ['pos_loyalty_config', loyalty], ['businesses', biz]] as const) if (r.error) console.error('[decides] ' + what + ' read failed:', r.error.message)
  const rows = new Map(((agents.data ?? []) as Row[]).map(r => [r.agent_type, r]))
  const cfg = (t: string) => rows.get(t)?.config ?? {}, raw = (t: string) => cfg(t) as Record<string, unknown>
  // Each default is the one the code that acts uses: agents/switch.ts runs an agent that has no row, in 'suggest'.
  const runs = (t: string) => switchedOn(rows.get(t)), auto = (t: string) => actsAlone(asSwitch(rows.get(t)))
  const a = <T,>(f: () => T): T | null => (agents.error ? null : f()), say = (x: boolean | null): Now => (x === null ? 'unknown' : on(x))
  const rules = a(() => normaliseTeamRules(cfg('team_rules'))), roster = a(() => normaliseAuto(cfg('auto_roster')))
  const l = loyalty.data as { program_enabled?: boolean | null; program_type?: string | null; birthday_enabled?: boolean | null; winback_enabled?: boolean | null; fraud_auto_hold?: boolean | null; points_expiry_days?: number | null } | null, reward = (x: boolean | null | undefined): Now => (loyalty.error ? 'unknown' : on(x === true && l?.program_type !== 'off'))
  const b = biz.data as { review_auto_request_enabled?: boolean | null; loyalty_points_expiry_months?: number | null; enterprise_policies?: unknown } | null, bizOk = !biz.error && !!b
  const open = raw('team_app').open_rules, someOpen = Object.values(open && typeof open === 'object' ? open : {}).some(r => (r as { auto?: unknown } | null)?.auto === true)
  return {
    roster_build: say(roster && roster.on), roster_publish: say(roster && roster.on && roster.publish), open_first: say(a(() => someOpen)),
    swap_auto: say(rules && rules.swap_auto), sheet_auto: say(rules && rules.timesheet_auto_approve), late_alert: say(rules && rules.tell_owner_late),
    hard_stops: say(rules && (rules.block_lapsed || rules.block_rest || rules.block_over_38 || rules.block_training)),
    early_pay: say(a(() => normaliseEarlyPay(cfg('early_pay')).settings.on)), early_pay_auto: say(a(() => { const e = normaliseEarlyPay(cfg('early_pay')).settings; return e.on && e.auto_approve })), hiring_ai: say(a(() => { const h = normaliseHiring(cfg('team_hiring')).settings; return h.on && h.ai_on })),
    early_finish_text: say(a(() => auto('labour_optimisation') && raw('labour_optimisation').send_texts === true)),
    review_requests: say(a(() => runs('reputation_defence'))), clv_auto: say(a(() => auto('clv'))), flash_auto: say(a(() => auto('flash_revenue'))), council_auto: say(a(() => runs('council') && rows.get('council')?.mode === 'auto')),
    inbox_reply: say(a(() => Object.values(normaliseSettings(cfg(AGENT_TYPES.settings)).auto_reply).some(Boolean))),
    birthday: reward(l?.birthday_enabled), winback: reward(l?.winback_enabled), loyalty_hold: loyalty.error ? 'unknown' : on(l?.fraud_auto_hold === true), loyalty: loyalty.error ? 'unknown' : on(l?.program_enabled === true),
    alcohol_hours: bizOk ? on(readAlcoholHours(b!.enterprise_policies) !== null) : 'unknown',
    review_after_sale: bizOk ? on(b!.review_auto_request_enabled === true) : 'unknown', points_expiry: bizOk ? b!.loyalty_points_expiry_months == null && loyalty.error ? 'unknown' : on(b!.loyalty_points_expiry_months == null ? l?.points_expiry_days !== 0 : Number(b!.loyalty_points_expiry_months) > 0) : 'unknown',
  }
}
