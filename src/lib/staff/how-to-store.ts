/** M217 — reads the shop's own recipes, handbook, job lists and training for one staff member, and passes on what nobody has written down. Server only. */
import { randomUUID } from 'node:crypto'
import { callModel } from '@/lib/ai/gateway'
import { hasAllergenContent } from '@/lib/aria/language/staff-translate'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { limit } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { pagesFor } from './handbook'
import { loadHandbook } from './handbook-store'
import { certain, MOST_ASKED, normaliseAsked, NOT_WRITTEN, pointAt, pointed, POINT_PROMPT, quote, rank, splitLines, type Asked, type HowTo, type Source } from './how-to'
import { sendStaffMessage } from './messages'
import { readHr } from './person-hr'
import type { PortalIdentity } from './portal'
import { loadPapers, recipesFor } from './team-papers-store'
import { readTeamSettings } from './team-settings'

/** Only pages this person can already open in their own app. */
export async function sourcesFor(me: PortalIdentity): Promise<{ sources: Source[]; /** Names of recipes there are, when the owner has not opened them. */ closed: string[] }> {
  const bid = me.business_id, [papers, recipes, book, rules, mine] = await Promise.all([
    loadPapers(bid), recipesFor(bid, me.staff_member_id), loadHandbook(bid), readTeamSettings(bid),
    supabaseAdmin.from('training_enrolments').select('course_id').eq('staff_member_id', me.staff_member_id).eq('business_id', bid),
  ])
  if (mine.error) throw new Error('training_enrolments read failed: ' + mine.error.message)
  const courses = ((mine.data ?? []) as Array<{ course_id: string }>).map(c => c.course_id), open = papers.recipes_on ? recipes : []
  const [lessons, extras] = await Promise.all([
    allRowsFor<{ title: string | null; type: string; content: string | null }>(courses, some => supabaseAdmin.from('training_lessons').select('id,title,type,content').in('course_id', some).order('id') as never),
    allRowsFor<{ recipe_id: string; title: string; content: string | null }>(open.map(r => r.id), some => supabaseAdmin.from('recipe_training_assets').select('id,recipe_id,title,content').eq('business_id', bid).in('recipe_id', some).order('sort_order').order('id') as never),
  ])
  if (lessons.error || extras.error) throw new Error('training read failed: ' + (lessons.error ?? extras.error)!.message)
  const sources: Source[] = [
    ...open.map((r): Source => ({
      key: 'r' + r.id, kind: 'recipe', title: r.name, also: r.category ?? '', href: `/staff/portal/recipes?q=${encodeURIComponent(r.name)}`,
      lines: [...r.ingredients.map(i => `${i.amount} ${i.name}${i.notes ? `, ${i.notes}` : ''}`), ...splitLines(r.notes ?? ''), ...(extras.data ?? []).filter(x => x.recipe_id === r.id).flatMap(x => splitLines(x.content ?? ''))],
    })),
    ...pagesFor(book, me.staff_member_id).map((p): Source => ({ key: 'h' + p.id, kind: 'handbook', title: p.title, lines: splitLines(p.body), href: `/staff/portal/handbook?page=${p.id}` })),
    ...rules.job_lists.map((l): Source => ({ key: 'l' + l.id, kind: 'list', title: l.name, also: l.when === 'close' ? 'close closing finish end night lock' : l.when === 'open' ? 'open opening start morning' : 'every shift daily', lines: l.items.map(i => i.title), href: '/staff/portal' })),
    ...(lessons.data ?? []).filter(l => l.content && !['quiz', 'game', 'practical'].includes(l.type)).map((l, i): Source => ({ key: 't' + i, kind: 'training', title: l.title || 'Training', lines: splitLines(l.content!), href: '/staff/portal/training' })),
  ]
  return { sources: sources.filter(s => s.lines.length), closed: papers.recipes_on ? [] : recipes.map(r => r.name) }
}

/** `modelAsks` = how many questions a day one person may have a model look at; the same count as "Ask about me". */
export async function howTo(me: PortalIdentity, q: string, modelAsks: number): Promise<HowTo> {
  const { sources, closed } = await sourcesFor(me), found = rank(q, sources), one = certain(found, q)
  if (one) return quote(one, hasAllergenContent)
  const shut = certain(rank(q, closed.map((title): Source => ({ key: title, kind: 'recipe', title, lines: [title], href: '' }))), q)
  if (shut) return { text: `There is a recipe for ${shut.title}, but your workplace has not opened its recipes in this app.`, steps: [], from: null, link: null, ask: true }
  const none: HowTo = { text: NOT_WRITTEN, steps: [], from: null, link: null, ask: true }
  if (!sources.length) return none
  // The likeliest pages first; with no word in common, every page by name, since "shut up shop" may be the page called Closing.
  const pages = (found.length ? found.map(f => f.s) : sources).slice(0, found.length ? 6 : 12)
  let r: { page: Source; lines: string[] } | null = null, asked = false
  try {
    if ((await limit(`staff-ask:${me.staff_member_id}`, { requests: modelAsks, window: '1 d', whenDown: 'refuse' })).ok) {
      const a = await callModel({ businessId: me.business_id, agentKey: 'intent_classifier', role: 'chat', model: 'haiku', systemPrompt: POINT_PROMPT, userPrompt: pointAt(q, pages), maxTokens: 120, temperature: 0, requestSummary: 'staff_how_to' })
      asked = a.ok; r = a.ok ? pointed(a.raw, pages) : null
    }
  } catch (e) { console.error('[how-to] not placed:', (e as Error).message) }
  if (r) return quote(r.page, hasAllergenContent, r.lines)
  // Nobody could be asked which page it is: the nearest is offered as that, never as the answer.
  if (!asked && found[0]?.score >= 0.34) return { text: `I am not sure this is the page you mean: “${found[0].s.title}”.`, steps: [], from: null, link: { href: found[0].s.href, label: 'Open the page' }, ask: true }
  return none
}

/** To every manager in the app, and onto the owner's Handbook page. In the app only: no text, no email. */
export async function askManager(me: PortalIdentity, q: string, now = new Date()): Promise<string | null> {
  if (!(await limit(`staff-ask-manager:${me.staff_member_id}`, { requests: 10, window: '1 d', whenDown: 'refuse' })).ok) return 'That is ten questions today. Ask your manager in person.'
  const name = me.preferred_name || me.first_name, item: Asked = { id: randomUUID(), q, staff_id: me.staff_member_id, name, at: now.toISOString(), done_at: null }
  const { result: fresh } = await mutateDoc<{ items: Asked[] }, boolean>(me.business_id, 'staff_questions', normaliseAsked, d => (d.items.some(x => !x.done_at && x.staff_id === item.staff_id && x.q.toLowerCase() === q.toLowerCase()) ? { doc: d, result: false } : { doc: { items: [item, ...d.items].slice(0, MOST_ASKED) }, result: true }))
  if (!fresh) return null   // asked already, and still waiting
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,custom_fields').eq('business_id', me.business_id).in('status', ['active', 'probation'])
  if (error) { console.error('[how-to] managers not read, the question is on the Handbook page:', error.message); return null }
  const to = ((data ?? []) as Array<{ id: string; custom_fields: unknown }>).filter(p => p.id !== me.staff_member_id && readHr(p.custom_fields).permissions.length > 0)
  await Promise.all(to.map(p => sendStaffMessage({ businessId: me.business_id, senderId: me.staff_member_id, recipientId: p.id, subject: 'How do we do this?', body: `${q}\n\nNobody has written this down yet.`, isBroadcast: false })))
  return null
}
export const waitingQuestions = async (bid: string): Promise<Asked[]> => normaliseAsked((await loadDoc(bid, 'staff_questions')).config).items.filter(x => !x.done_at)
export const questionDone = (bid: string, id: string, now = new Date()) => mutateDoc<{ items: Asked[] }>(bid, 'staff_questions', normaliseAsked, d => ({ doc: { items: d.items.map(x => (x.id === id && !x.done_at ? { ...x, done_at: now.toISOString() } : x)) } }))

/** The item a question names, on the shop's own page: its allergens, price and whether it is sold out are the owner's fields there. */
export async function itemPage(bid: string, q: string): Promise<{ href: string; label: string } | null> {
  try {
    const [biz, items] = await Promise.all([supabaseAdmin.from('businesses').select('slug').eq('id', bid).maybeSingle(), allRows<{ id: string; name: string }>(supabaseAdmin.from('pos_products').select('id,name').eq('business_id', bid).eq('is_active', true).eq('show_online', true).is('deleted_at', null).order('id') as never)])
    const slug = (biz.data as { slug?: string | null } | null)?.slug, s = ` ${q.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `
    const hit = (items.data ?? []).filter(p => { const n = p.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); return n.length > 2 && (s.includes(` ${n} `) || s.includes(` ${n}s `)) }).sort((a, b) => b.name.length - a.name.length)[0]
    return slug && hit ? { href: `/${slug}/item/${hit.id}`, label: `${hit.name}: what the shop has on record` } : null
  } catch { return null }
}
