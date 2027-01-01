/**
 * TEAM-8 — which pages under More this person has a use for. A new shop has no handbook, no recipes and no training, and twelve links to empty pages hid the four
 * that matter. Nothing is taken away: a page with nothing in it moves under "Everything else". A page that could not be checked stays in view. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isBrought, pagesFor } from './handbook'
import { loadHandbook } from './handbook-store'
import { todayFor } from './onboarding-store'
import { EMPTY_FILE, sharedWith } from './people'
import { loadPeople } from './people-store'
import { loadStaffDocs } from './staff-docs'
import { loadPapers, myPapers, recipesFor } from './team-papers-store'
import { readTeamSettings } from './team-settings'

export const MORE_CHECKED = ['papers', 'recipes', 'documents', 'handbook', 'checkins', 'training', 'pin'] as const
export type MoreKey = (typeof MORE_CHECKED)[number]
export interface MoreView { /** Has something in it for this person, or could not be checked. */ used: Record<MoreKey, boolean>; /** MS-BRAND — whose app this is. Null when it could not be read. */ shop?: { name: string; logo_url: string | null } | null }

async function enrolled(bid: string, staffId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin.from('training_enrolments').select('id').eq('business_id', bid).eq('staff_member_id', staffId).limit(1)
  if (error) throw new Error('training_enrolments read failed: ' + error.message)
  return (data ?? []).length > 0
}
export async function whoseApp(bid: string): Promise<MoreView['shop']> {
  const { data, error } = await supabaseAdmin.from('businesses').select('name, logo_url').eq('id', bid).maybeSingle()
  if (error) console.error('[portal-more] shop could not be read:', error.message)
  return data ? { name: String(data.name ?? ''), logo_url: (data.logo_url as string | null) ?? null } : null
}
export async function loadMore(bid: string, staffId: string): Promise<MoreView> {
  const checks: Record<MoreKey, () => Promise<boolean>> = {
    papers: async () => { const p = await myPapers(bid, staffId, await todayFor(bid)); return !!(p.paperwork || p.welcome || p.signed.length || p.to_read.length || p.buddy_for.length) },
    recipes: async () => (await loadPapers(bid)).recipes_on && (await recipesFor(bid, staffId)).length > 0,
    documents: async () => (await loadStaffDocs(bid, staffId)).length > 0,
    handbook: async () => { const [h, docs] = await Promise.all([loadHandbook(bid), loadStaffDocs(bid, staffId)]); return pagesFor(h, staffId).length > 0 || h.asks.some(a => a.staff_id === staffId && !a.cancelled && !isBrought(a, docs)) },
    checkins: async () => { const s = sharedWith((await loadPeople(bid)).people[staffId] ?? EMPTY_FILE); return s.checkins.length > 0 || s.goals.length > 0 },
    training: () => enrolled(bid, staffId),
    pin: async () => { const t = await readTeamSettings(bid); if (!t.readable) throw new Error('team settings could not be read'); return t.kiosks.some(k => !k.revoked_at) },
  }
  const used = await Promise.all(MORE_CHECKED.map(async k => { try { return [k, await checks[k]()] as const } catch (e) { console.error('[portal-more]', k, 'could not be checked:', (e as Error).message); return [k, true] as const } }))
  return { used: Object.fromEntries(used) as Record<MoreKey, boolean> }
}
