/** TEAM-2 — policies, first days and recipe sign-off, stored. One document per business ('team_papers', the shared compare-and-swap writer). Server only. */
import { createHash, randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { linkOpen, starterSteps } from './onboarding'
import { joinUrl, loadOnboarding } from './onboarding-store'
import { latest, lookingAfter, markPolicyRead, MOST_POLICIES, normalisePapers, policiesFor, starting, videoLink, welcomeFor, type PapersDoc, type PolicyView, type WelcomeView } from './team-papers'

export const hashOf = (title: string, body: string) => createHash('sha256').update(title.trim() + '\n' + body.trim()).digest('hex')
export const loadPapers = async (bid: string): Promise<PapersDoc> => normalisePapers((await loadDoc(bid, 'team_papers')).config)
async function change(bid: string, f: (d: PapersDoc) => PapersDoc | string): Promise<string | null> {
  const { result } = await mutateDoc<PapersDoc, string | null>(bid, 'team_papers', normalisePapers, d => { const n = f(d); return typeof n === 'string' ? { doc: d, result: n } : { doc: n, result: null } })
  return result ?? null
}
export interface Mate { id: string; first: string; name: string; user_id: string | null; start_date: string | null }
export async function teamOf(bid: string): Promise<Mate[]> {
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,user_id,start_date').eq('business_id', bid).in('status', ['active', 'probation']).order('first_name')
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return ((data ?? []) as Array<{ id: string; first_name: string; last_name: string | null; preferred_name: string | null; user_id: string | null; start_date: string | null }>).map(p => ({ id: p.id, first: p.preferred_name || p.first_name, name: `${p.first_name} ${p.last_name ?? ''}`.trim(), user_id: p.user_id, start_date: p.start_date }))
}

// ── The owner ──
/** A new policy, or a new version of one. The same words again are not a new version, so nobody is asked twice for nothing. */
export const savePolicy = (bid: string, i: { id: string | null; title: string; body: string }, now = new Date()): Promise<string | null> => change(bid, d => {
  const title = i.title.trim().slice(0, 80), body = i.body.trim(), hash = hashOf(title, body), at = now.toISOString()
  if (!i.id) return d.policies.filter(p => !p.stopped_at).length >= MOST_POLICIES ? `${MOST_POLICIES} policies is the most.` : { ...d, policies: [...d.policies, { id: randomUUID(), title, stopped_at: null, versions: [{ v: 1, body, hash, at }] }] }
  const p = d.policies.find(x => x.id === i.id && !x.stopped_at)
  if (!p) return 'That policy is no longer in use.'
  if (latest(p).hash === hash) return d
  return { ...d, policies: d.policies.map(x => (x === p ? { ...x, title, versions: [...x.versions, { v: latest(x).v + 1, body, hash, at }] } : x)) }
})
/** No longer shown or asked for. The words and who read them are kept. */
export const stopPolicy = (bid: string, id: string, now = new Date()) => change(bid, d => (d.policies.some(p => p.id === id) ? { ...d, policies: d.policies.map(p => (p.id === id ? { ...p, stopped_at: p.stopped_at ?? now.toISOString() } : p)) } : 'That policy was not found.'))
export const saveWelcome = (bid: string, w: { words: string; video: string; tasks: Array<{ id: string; title: string }> }) => {
  const video = w.video.trim() ? videoLink(w.video) : null
  if (w.video.trim() && !video) return Promise.resolve('That video link does not look right. Copy the whole address, starting with https.')
  return change(bid, d => normalisePapers({ ...d, welcome: { ...w, video } }))
}
export const setStart = (bid: string, staffId: string, s: { buddy_id: string | null; on: string } | null) => change(bid, d => {
  const starts = { ...d.starts }
  if (s) starts[staffId] = { ...s, done: starts[staffId]?.done ?? {} }; else delete starts[staffId]
  return { ...d, starts }
})
export const setRecipes = (bid: string, on: boolean) => change(bid, d => ({ ...d, recipes_on: on }))

// ── The person ──
export const readPolicy = (bid: string, staffId: string, policyId: string, hash: string, now = new Date()) => change(bid, d => markPolicyRead(d, policyId, staffId, hash, now.toISOString()))
export const tickFirstDay = (bid: string, staffId: string, taskId: string, done: boolean, today: string, now = new Date()) => change(bid, d => {
  const s = d.starts[staffId]
  if (!starting(s, today) || !d.welcome.tasks.some(t => t.id === taskId)) return 'That is no longer on your list.'
  const ticks = { ...s.done }; if (done) ticks[taskId] = now.toISOString(); else delete ticks[taskId]
  return { ...d, starts: { ...d.starts, [staffId]: { ...s, done: ticks } } }
})

export interface MyPapers { policies: PolicyView[]; welcome: WelcomeView | null; buddy_for: string[]; paperwork: { left: string[]; link: string } | null; signed: Array<{ pack: string; doc: string; name: string; at: string }>; recipes_on: boolean }
export async function myPapers(bid: string, staffId: string, today: string): Promise<MyPapers> {
  const [d, team, onboarding] = await Promise.all([loadPapers(bid), teamOf(bid), loadOnboarding(bid)]), first = (id: string) => team.find(p => p.id === id)?.first ?? null
  const packs = Object.values(onboarding.packs).filter(p => p.staff_member_id === staffId).sort((a, b) => b.created_at.localeCompare(a.created_at)), open = packs.find(p => linkOpen(p, today) && !p.finished_at)
  return {
    policies: policiesFor(d, staffId), welcome: welcomeFor(d, staffId, today, first), buddy_for: lookingAfter(d, staffId, today, first), recipes_on: d.recipes_on,
    paperwork: open ? { left: starterSteps(open).filter(s => !s.done).map(s => s.label), link: joinUrl(bid, open) } : null,
    signed: packs.flatMap(p => p.docs.filter(x => x.signed).map(x => ({ pack: p.id, doc: x.id, name: x.name, at: x.signed!.at }))),
  }
}

// ── Recipes ──
export type SignStatus = 'not_started' | 'in_progress' | 'needs_review' | 'completed'
interface TrainRow { staff_member_id: string | null; recipe_id: string; status: SignStatus; completed_at: string | null; notes: string | null; updated_at: string }
async function training(bid: string, staffId?: string): Promise<TrainRow[]> {
  let q = supabaseAdmin.from('staff_recipe_training').select('staff_member_id,recipe_id,status,completed_at,notes,updated_at').eq('business_id', bid)
  if (staffId) q = q.eq('staff_member_id', staffId)
  const { data, error } = await q.order('updated_at', { ascending: false }).limit(2000)
  if (error) throw new Error('staff_recipe_training read failed: ' + error.message)
  return (data ?? []) as TrainRow[]
}
export interface RecipeView { id: string; name: string; category: string | null; serves: number | null; minutes: number | null; notes: string | null; ingredients: Array<{ name: string; amount: string; notes: string | null }>; status: SignStatus; signed_on: string | null; said: string | null }
/** How to make it and where this person is up to. No cost, price or margin, and nothing about allergens: that has its own record. */
export async function recipesFor(bid: string, staffId: string): Promise<RecipeView[]> {
  const [recipeQ, mine] = await Promise.all([supabaseAdmin.from('recipes').select('id,name,category,serves,prep_time_minutes,notes').eq('business_id', bid).eq('is_active', true).is('deleted_at', null).order('name').limit(300), training(bid, staffId)])
  if (recipeQ.error) throw new Error('recipes read failed: ' + recipeQ.error.message)
  const list = (recipeQ.data ?? []) as Array<{ id: string; name: string; category: string | null; serves: number | null; prep_time_minutes: number | null; notes: string | null }>
  if (!list.length) return []
  const { data, error } = await supabaseAdmin.from('recipe_ingredients').select('recipe_id,ingredient_name,quantity,unit,notes').eq('business_id', bid).in('recipe_id', list.map(r => r.id)).limit(5000)
  if (error) throw new Error('recipe_ingredients read failed: ' + error.message)
  const parts = (data ?? []) as Array<{ recipe_id: string; ingredient_name: string; quantity: number | string; unit: string; notes: string | null }>
  return list.map(r => { const t = mine.find(x => x.recipe_id === r.id); return { id: r.id, name: r.name, category: r.category, serves: r.serves, minutes: r.prep_time_minutes, notes: r.notes, ingredients: parts.filter(p => p.recipe_id === r.id).map(p => ({ name: p.ingredient_name, amount: `${Number(p.quantity) || 0} ${p.unit}`.trim(), notes: p.notes })), status: t?.status ?? 'not_started', signed_on: t?.status === 'completed' ? t.completed_at : null, said: t?.status === 'in_progress' ? t.notes : null } })
}
async function recipeExists(bid: string, id: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.from('recipes').select('name').eq('id', id).eq('business_id', bid).is('deleted_at', null).maybeSingle()
  if (error) throw new Error('recipes read failed: ' + error.message)
  return (data as { name: string } | null)?.name ?? null
}
/** "I can make this": it goes to the owner to watch. It never signs anybody off, and never undoes a sign-off. */
export async function askSignOff(bid: string, staffId: string, recipeId: string, now = new Date()): Promise<string | null> {
  if (!(await loadPapers(bid)).recipes_on) return 'Recipes are not switched on in the staff app.'
  if (!(await recipeExists(bid, recipeId))) return 'That recipe is no longer on the list.'
  if ((await training(bid, staffId)).some(t => t.recipe_id === recipeId && t.status === 'completed')) return 'You are already signed off on this one.'
  const { error } = await supabaseAdmin.from('staff_recipe_training').upsert({ business_id: bid, staff_member_id: staffId, recipe_id: recipeId, status: 'needs_review', notes: null, updated_at: now.toISOString() }, { onConflict: 'staff_member_id,recipe_id' })
  return error ? error.message : null
}
/** The owner watched them make it. `by` is the owner's own staff record when they have one: the column only takes a staff member. */
export async function signOff(bid: string, i: { staff_id: string; recipe_id: string; yes: boolean; words: string; by: string | null }, now = new Date()): Promise<string | null> {
  if (!(await teamOf(bid)).some(p => p.id === i.staff_id)) return 'That person is not on your team.'
  if (!(await recipeExists(bid, i.recipe_id))) return 'That recipe is no longer on the list.'
  const at = now.toISOString()
  const { error } = await supabaseAdmin.from('staff_recipe_training').upsert({ business_id: bid, staff_member_id: i.staff_id, recipe_id: i.recipe_id, status: i.yes ? 'completed' : 'in_progress', completed_at: i.yes ? at : null, signed_off_by: i.yes ? i.by : null, notes: i.words.trim().slice(0, 300) || null, updated_at: at }, { onConflict: 'staff_member_id,recipe_id' })
  return error ? error.message : null
}

export async function waitingSignOffs(bid: string): Promise<Array<{ staff_id: string; recipe: string; recipe_id: string; asked_at: string }>> {
  const waiting = (await training(bid)).filter(r => r.status === 'needs_review' && r.staff_member_id)
  if (!waiting.length) return []
  const { data, error } = await supabaseAdmin.from('recipes').select('id,name').eq('business_id', bid).is('deleted_at', null).in('id', waiting.map(r => r.recipe_id))
  if (error) throw new Error('recipes read failed: ' + error.message)
  const names = new Map(((data ?? []) as Array<{ id: string; name: string }>).map(r => [r.id, r.name]))
  return waiting.filter(r => names.has(r.recipe_id)).map(r => ({ staff_id: r.staff_member_id!, recipe: names.get(r.recipe_id)!, recipe_id: r.recipe_id, asked_at: r.updated_at }))
}

export async function ownerPapers(bid: string, today: string, ownerUser: string) {
  const [d, team, onboarding, rows, recipeQ] = await Promise.all([loadPapers(bid), teamOf(bid), loadOnboarding(bid), training(bid), supabaseAdmin.from('recipes').select('id,name').eq('business_id', bid).eq('is_active', true).is('deleted_at', null).order('name').limit(300)])
  if (recipeQ.error) throw new Error('recipes read failed: ' + recipeQ.error.message)
  const recipes = (recipeQ.data ?? []) as Array<{ id: string; name: string }>, readers = team.filter(p => p.user_id !== ownerUser), nameOf = (id: string | null) => team.find(p => p.id === id)?.name ?? null
  return {
    today, team: readers.map(p => ({ id: p.id, name: p.name, start_date: p.start_date, has_login: !!p.user_id })), welcome: d.welcome, recipes_on: d.recipes_on, recipes,
    policies: d.policies.filter(p => !p.stopped_at).map(p => ({ id: p.id, title: p.title, body: latest(p).body, v: latest(p).v, at: latest(p).at, read: readers.flatMap(s => { const r = policiesFor(d, s.id).find(x => x.id === p.id); return r?.read_at ? [{ name: s.name, at: r.read_at }] : [] }), waiting: readers.flatMap(s => { const r = policiesFor(d, s.id).find(x => x.id === p.id); return r && !r.read_at ? [{ name: s.name, old: r.changed, no_login: !s.user_id }] : [] }) })),
    // House rules already written for new starters, to start from.
    drafts: onboarding.settings.templates.filter(t => t.kind === 'policy').map(t => ({ name: t.name, body: t.body })),
    starts: Object.entries(d.starts).filter(([id, s]) => starting(s, today) && nameOf(id)).map(([id, s]) => ({ id, name: nameOf(id)!, on: s.on, buddy: nameOf(s.buddy_id), done: d.welcome.tasks.filter(t => s.done[t.id]).length, of: d.welcome.tasks.length })),
    to_watch: rows.filter(r => r.status === 'needs_review' && nameOf(r.staff_member_id) && recipes.some(x => x.id === r.recipe_id)).map(r => ({ staff_id: r.staff_member_id!, name: nameOf(r.staff_member_id)!, recipe_id: r.recipe_id, recipe: recipes.find(x => x.id === r.recipe_id)!.name, asked_at: r.updated_at })),
    signed: rows.filter(r => r.status === 'completed' && r.staff_member_id).map(r => ({ staff_id: r.staff_member_id!, recipe_id: r.recipe_id, on: r.completed_at })),
  }
}
