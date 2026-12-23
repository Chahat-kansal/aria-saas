/**
 * TEAM-3 — what the owner has told Aria about one person's working arrangement and what they may do. Kept in
 * staff_members.custom_fields.hr (an existing column no screen wrote). A staff login can read its own row and cannot
 * write it (STAFF-LOCK-1), so nothing private to the owner goes here and nobody can grant themselves anything.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'

export const PERMISSIONS = ['approve_timesheets', 'approve_leave', 'edit_roster', 'see_pay_rates', 'run_pay'] as const
export type Permission = (typeof PERMISSIONS)[number]
export const PERMISSION_WORDS: Record<Permission, string> = {
  approve_timesheets: 'Approve timesheets', approve_leave: 'Approve leave', edit_roster: 'Edit and publish the roster',
  see_pay_rates: 'See pay rates', run_pay: 'Run pay',
}

export interface PersonHr {
  /** Agreed ordinary hours a week. Full-time is 38 unless the owner says otherwise; part-time is unknown until set. */
  week_hours: number | null
  /** Hours in this person's usual day, used to turn leave days into hours. */
  day_hours: number | null
  permissions: Permission[]
  /** Outlets this person also works at, beside their own. */
  outlets: string[]
  /** Who they report to (a staff_members id). */
  reports_to: string | null
  /** Hospitality and restaurant awards pay a junior who serves alcohol the adult rate. null = not said, so the adult rate is used. */
  serves_alcohol: boolean | null
}

const num = (v: unknown, max: number): number | null => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) && n > 0 && n <= max ? +n.toFixed(2) : null }

export function readHr(customFields: unknown): PersonHr {
  const cf = (customFields && typeof customFields === 'object' ? customFields : {}) as Record<string, unknown>
  const h = (cf.hr && typeof cf.hr === 'object' ? cf.hr : {}) as Record<string, unknown>
  return {
    week_hours: num(h.week_hours, 60), day_hours: num(h.day_hours, 12),
    permissions: PERMISSIONS.filter(p => Array.isArray(h.permissions) && h.permissions.includes(p)),
    outlets: Array.isArray(h.outlets) ? h.outlets.filter((o): o is string => typeof o === 'string') : [],
    reports_to: typeof h.reports_to === 'string' && h.reports_to ? h.reports_to : null,
    serves_alcohol: typeof h.serves_alcohol === 'boolean' ? h.serves_alcohol : null,
  }
}

/** Read, merge, write. The write only lands if the row has not changed since the read; one retry. */
export async function patchHr(businessId: string, staffId: string, patch: Partial<PersonHr>): Promise<{ hr: PersonHr } | { error: string; status: number }> {
  for (let i = 0; i < 3; i++) {
    const { data, error } = await supabaseAdmin.from('staff_members').select('id, custom_fields, updated_at').eq('id', staffId).eq('business_id', businessId).limit(1).maybeSingle()
    if (error) return { error: error.message, status: 500 }
    if (!data) return { error: 'Staff member not found', status: 404 }
    const row = data as { custom_fields: unknown; updated_at: string | null }
    const cf = (row.custom_fields && typeof row.custom_fields === 'object' ? row.custom_fields : {}) as Record<string, unknown>
    const clean: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) clean[k] = v
    const hr = { ...((cf.hr && typeof cf.hr === 'object' ? cf.hr : {}) as Record<string, unknown>), ...clean }
    let q = supabaseAdmin.from('staff_members').update({ custom_fields: { ...cf, hr }, updated_at: new Date().toISOString() }).eq('id', staffId).eq('business_id', businessId)
    q = row.updated_at ? q.eq('updated_at', row.updated_at) : q.is('updated_at', null)
    const w = await q.select('id')
    if (w.error) return { error: w.error.message, status: 500 }
    if ((w.data ?? []).length === 1) return { hr: readHr({ hr }) }
  }
  return { error: 'Someone else changed this person at the same moment. Try again.', status: 409 }
}
