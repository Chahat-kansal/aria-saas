/** ARIA-LIVE-1 — the ten switches. Each is a setting that already does something elsewhere in Aria; this file only reads and flips it where it already lives. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { readTips } from '@/lib/pos/tips'
import type { SwitchKey } from './pack'

export const SWITCH_KEYS = ['signups', 'delivery', 'pickup', 'drafts', 'receipts', 'open', 'tips', 'birthday', 'weekly', 'challenges'] as const satisfies readonly SwitchKey[]
type Err = { message: string } | null
const got = <T>(what: string, r: { data: T | null; error: Err }): T | null => { if (r.error) throw new Error(what + ' read failed: ' + r.error.message); return r.data }

export async function readSwitches(bid: string): Promise<Record<SwitchKey, boolean>> {
  const one = (t: string, cols: string) => supabaseAdmin.from(t).select(cols).eq('business_id', bid).limit(1).maybeSingle() as unknown as Promise<{ data: Record<string, unknown> | null; error: Err }>
  const [online, loyalty, pos, plan, biz] = await Promise.all([one('pos_online_settings', 'accept_orders, delivery_enabled, pickup_enabled'), one('pos_loyalty_config', 'public_enrol_enabled, birthday_enabled, challenges_enabled'), one('pos_settings', 'receipt_show_loyalty'), one('pos_reorder_schedules', 'enabled'),
    supabaseAdmin.from('businesses').select('weekly_report_enabled, enterprise_policies').eq('id', bid).maybeSingle()])
  const o = got('pos_online_settings', online), l = got('pos_loyalty_config', loyalty), p = got('pos_settings', pos), d = got('pos_reorder_schedules', plan), b = got('businesses', biz)
  return { signups: l?.public_enrol_enabled === true, delivery: o?.delivery_enabled === true, pickup: o?.pickup_enabled === true, open: o?.accept_orders === true, drafts: d?.enabled === true,
    receipts: p?.receipt_show_loyalty !== false, tips: readTips(b?.enterprise_policies).on, birthday: l?.birthday_enabled === true, weekly: (b?.weekly_report_enabled ?? true) === true, challenges: l?.challenges_enabled === true }
}

const COLUMN: Partial<Record<SwitchKey, [table: string, column: string]>> = {
  signups: ['pos_loyalty_config', 'public_enrol_enabled'], birthday: ['pos_loyalty_config', 'birthday_enabled'], challenges: ['pos_loyalty_config', 'challenges_enabled'],
  delivery: ['pos_online_settings', 'delivery_enabled'], pickup: ['pos_online_settings', 'pickup_enabled'], open: ['pos_online_settings', 'accept_orders'],
  receipts: ['pos_settings', 'receipt_show_loyalty'], drafts: ['pos_reorder_schedules', 'enabled'],
}
export async function setSwitch(bid: string, key: SwitchKey, on: boolean): Promise<string | null> {
  if (key === 'weekly') { const { error } = await supabaseAdmin.from('businesses').update({ weekly_report_enabled: on }).eq('id', bid); return error?.message ?? null }
  if (key === 'tips') {
    const { data, error } = await supabaseAdmin.from('businesses').select('enterprise_policies').eq('id', bid).maybeSingle()
    if (error) return error.message
    const all = (data?.enterprise_policies as Record<string, unknown> | null) ?? {}
    const r = await supabaseAdmin.from('businesses').update({ enterprise_policies: { ...all, tips: { ...readTips(all), on } } as never }).eq('id', bid)
    return r.error?.message ?? null
  }
  const [table, column] = COLUMN[key]!
  const { data, error } = await supabaseAdmin.from(table).update({ [column]: on } as never).eq('business_id', bid).select('business_id')
  if (error) return error.message
  if (data?.length) return null
  const made = await supabaseAdmin.from(table).insert({ business_id: bid, ...(table === 'pos_loyalty_config' ? { challenges_enabled: false } : {}), [column]: on } as never)
  return made.error?.message ?? null
}
