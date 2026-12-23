/** TEAM-3 — must-do courses a person was given and has not finished, by person. Someone never given a course is not on the list. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'

export async function mustDo(businessId: string): Promise<Map<string, string[]>> {
  const { data, error } = await supabaseAdmin.from('training_courses').select('id,title').eq('business_id', businessId).eq('is_mandatory', true).eq('status', 'published').limit(200)
  if (error) throw new Error('training_courses read failed: ' + error.message)
  const title = new Map(((data ?? []) as Array<{ id: string; title: string }>).map(c => [c.id, c.title])), out = new Map<string, string[]>()
  if (!title.size) return out
  const { data: given, error: e } = await supabaseAdmin.from('training_enrolments').select('course_id,staff_member_id,status').eq('business_id', businessId).in('course_id', [...title.keys()]).neq('status', 'complete').limit(1000)
  if (e) throw new Error('training_enrolments read failed: ' + e.message)
  for (const g of (given ?? []) as Array<{ course_id: string; staff_member_id: string }>) out.set(g.staff_member_id, [...(out.get(g.staff_member_id) ?? []), title.get(g.course_id)!])
  return out
}
