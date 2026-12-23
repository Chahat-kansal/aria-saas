/**
 * TEAM-3 — people files, stored. One document per business (agent_settings 'team_people'): only the owner's login can read
 * that row, so a note about someone is not on that person's own staff record, which they can read. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { addDaysYmd } from '@/lib/date-au'
import { readHr } from './person-hr'
import { loadOnboarding } from './onboarding-store'
import { dueDates, EMPTY_FILE, normalisePeople, type DueDate, type PeopleDoc, type PersonFile } from './people'

export const loadPeople = async (bid: string): Promise<PeopleDoc> => normalisePeople((await loadDoc(bid, 'team_people')).config)
export async function changeFile(bid: string, staffId: string, change: (f: PersonFile) => PersonFile | string): Promise<string | null> {
  const { result } = await mutateDoc<PeopleDoc, string>(bid, 'team_people', normalisePeople, d => {
    const next = change(d.people[staffId] ?? EMPTY_FILE)
    return typeof next === 'string' ? { doc: d, result: next } : { doc: { ...d, people: { ...d.people, [staffId]: next } }, result: '' }
  })
  return result || null
}

export interface Person { id: string; name: string; first: string; position: string | null; employment_type: string | null; status: string | null; start_date: string | null; end_date: string | null; date_of_birth: string | null; visa_ends: string | null; reports_to: string | null; outlets: string[] }
export async function loadTeam(bid: string): Promise<Person[]> {
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,position,employment_type,status,start_date,end_date,date_of_birth,visa_expiry_date,custom_fields').eq('business_id', bid).order('first_name')
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return ((data ?? []) as Array<Record<string, unknown>>).map(r => { const hr = readHr(r.custom_fields), s = (k: string) => (r[k] == null ? null : String(r[k])); return { id: String(r.id), name: `${s('first_name') ?? ''} ${s('last_name') ?? ''}`.trim(), first: s('preferred_name') || s('first_name') || '', position: s('position'), employment_type: s('employment_type'), status: s('status'), start_date: s('start_date'), end_date: s('end_date'), date_of_birth: s('date_of_birth'), visa_ends: s('visa_expiry_date'), reports_to: hr.reports_to, outlets: hr.outlets } })
}
export const working = (p: Person) => p.status !== 'terminated' && !p.end_date

/** Thank-yous staff gave each other in the last 30 days. null = could not be read, never shown as none. */
export async function thanksByPerson(bid: string, today: string): Promise<Record<string, number> | null> {
  const { data, error } = await supabaseAdmin.from('team_kudos').select('to_staff_id').eq('business_id', bid).gte('shift_date', addDaysYmd(today, -30)).limit(1000)
  if (error) { console.error('[people] team_kudos read failed:', error.message); return null }
  const out: Record<string, number> = {}
  for (const r of (data ?? []) as Array<{ to_staff_id: string }>) out[r.to_staff_id] = (out[r.to_staff_id] ?? 0) + 1
  return out
}
export async function comingUp(bid: string, today: string, ahead: number): Promise<DueDate[]> {
  const [team, doc, onboarding] = await Promise.all([loadTeam(bid), loadPeople(bid), loadOnboarding(bid)])
  return dueDates(team.filter(working), doc, onboarding.settings.small_business, today, ahead)
}
