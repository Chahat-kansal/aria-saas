/**
 * TEAM-5 — who can get into what, on one list: the staff app, the till and the stock app. They are three separate sets of logins; this only
 * reads them side by side. A login is matched to a person by the link on record first, then by the same full name, and the list says which.
 * No PIN, hash or email leaves here. Server only; owner only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'

export interface Access { on: boolean; role: string | null; last: string | null; /** Matched only because the names are the same. */ by_name: boolean }
export interface LoginRow { key: string; staff_id: string | null; name: string; staff_app: 'on' | 'invited' | 'off' | null; till: Access[]; stock: Access[] }
interface Person { id: string; first_name: string; last_name: string | null; user_id: string | null; portal_enabled: boolean | null; invite_sent_at: string | null; pos_staff_id: string | null }
interface Till { id: string; name: string; role: string | null; is_active: boolean | null; last_login_at: string | null; staff_member_id: string | null; user_id: string | null }
interface Stock { id: string; name: string; role: string | null; is_active: boolean | null }
const key = (n: string) => n.trim().toLowerCase().replace(/\s+/g, ' ')

export function matchLogins(people: Person[], till: Till[], stock: Stock[]): LoginRow[] {
  const full = (p: Person) => `${p.first_name} ${p.last_name ?? ''}`.trim(), byName = new Map<string, Person | null>()
  for (const p of people) { const k = key(full(p)); byName.set(k, byName.has(k) ? null : p) }   // two people with one name: a guess would be wrong half the time
  const rows = new Map<string, LoginRow>(people.map(p => [p.id, { key: p.id, staff_id: p.id, name: full(p), staff_app: p.user_id && p.portal_enabled ? 'on' : p.invite_sent_at ? 'invited' : 'off', till: [], stock: [] }]))
  const extra = new Map<string, LoginRow>(), at = (id: string | undefined, name: string) => {
    const r = id ? rows.get(id) : undefined
    if (r) return r
    const x = extra.get(key(name)) ?? { key: 'x' + key(name), staff_id: null, name: name.trim() || 'No name', staff_app: null, till: [], stock: [] }
    extra.set(key(name), x)
    return x
  }
  for (const t of till) { const p = people.find(x => x.id === t.staff_member_id || (t.user_id && x.user_id === t.user_id)), n = p ? undefined : byName.get(key(t.name)); at(p?.id ?? n?.id, t.name).till.push({ on: t.is_active !== false, role: t.role, last: t.last_login_at, by_name: !p && !!n }) }
  for (const s of stock) { const p = people.find(x => x.pos_staff_id === s.id), n = p ? undefined : byName.get(key(s.name)); at(p?.id ?? n?.id, s.name).stock.push({ on: s.is_active !== false, role: s.role, last: null, by_name: !p && !!n }) }
  return [...[...rows.values()].sort((a, b) => a.name.localeCompare(b.name)), ...[...extra.values()].sort((a, b) => a.name.localeCompare(b.name))]
}
export async function loadLogins(businessId: string): Promise<LoginRow[]> {
  const [p, t, s] = await Promise.all([
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,user_id,portal_enabled,invite_sent_at,pos_staff_id').eq('business_id', businessId).neq('status', 'terminated').limit(500),
    supabaseAdmin.from('pos_users').select('id,name,role,is_active,last_login_at,staff_member_id,user_id').eq('business_id', businessId).limit(500),
    supabaseAdmin.from('pos_staff').select('id,name,role,is_active').eq('business_id', businessId).limit(500),
  ])
  for (const [what, q] of [['staff_members', p], ['pos_users', t], ['pos_staff', s]] as const) if (q.error) throw new Error(what + ' read failed: ' + q.error.message)
  return matchLogins((p.data ?? []) as Person[], (t.data ?? []) as Till[], (s.data ?? []) as Stock[])
}
