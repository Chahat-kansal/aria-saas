/** TEAM-8 — one inbox: each thing once, and one number everywhere. MUTATIONS (each red): keep the notice about a handbook page; leave the handbook out of inboxNew; turn a failed read into an empty list; hide a page whose check failed. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const at = '2026-12-26T01:00:00Z'
const S = vi.hoisted(() => ({ news: { data: [] as unknown[], error: null as { message: string } | null }, notices: [] as unknown[], book: {} as unknown, chat: { threads: [] as Array<{ key: string; at: string; unread: number }>, musts: [] as Array<{ id: string; at: string }> }, more: {} as Record<string, unknown> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => { const q: Record<string, unknown> = {}; for (const k of ['select', 'eq', 'order']) q[k] = () => q; q.limit = async () => (t === 'training_enrolments' ? S.more.training : S.news); return q } } }))
vi.mock('./chat', () => ({ chatHome: async () => ({ me: 'me', owner: false, people: [], polls: [], language: null, mood: { ask: false, weeks: [] }, ...S.chat }), chatNew: async () => S.chat.threads.reduce((n, t) => n + t.unread, 0) + S.chat.musts.length }))
vi.mock('./notices-store', () => ({ listNotices: async () => S.notices }))
vi.mock('./handbook-store', () => ({ loadHandbook: async () => { if (S.book === 'down') throw new Error('down'); return S.book } }))
vi.mock('./staff-docs', () => ({ loadStaffDocs: async () => S.more.docs ?? [], DOC_TYPES: {} }))
vi.mock('./onboarding-store', () => ({ todayFor: async () => '2026-12-26' }))
vi.mock('./people-store', () => ({ loadPeople: async () => ({ people: {} }) }))
vi.mock('./team-papers-store', () => ({ loadPapers: async () => ({ recipes_on: false }), recipesFor: async () => [], myPapers: async () => ({ to_read: [], welcome: null, buddy_for: [], paperwork: null, signed: [], recipes_on: false }) }))
vi.mock('./team-settings', () => ({ readTeamSettings: async () => S.more.settings ?? { readable: true, kiosks: [] } }))
import { inboxNew, loadInbox } from './inbox'
import { loadMore } from './portal-more'

const me = { business_id: 'b', me: 'me', owner: false }, page = (id: string, read = false) => ({ pages: [{ id, title: 'Knife safety', body: 'Cut away.', v: 1, must_read: true, on: true, updated_at: at, hash: 'h' }], read: read ? { [id]: { me: { v: 1, at } } } : {}, asks: [] })
const notice = (id: string, kind: string, about: string, read = false) => ({ id, kind, title: 'T', body: 'B', url: '/x', at, read, urgent: false, about })
const EMPTY = { pages: [], read: {}, asks: [] }
beforeEach(() => { S.news = { data: [], error: null }; S.notices = []; S.book = EMPTY; S.chat = { threads: [], musts: [] }; S.more = { training: { data: [], error: null } } })
describe('the inbox', () => {
  it('a page to read, its notice, an announcement and the notice about it are two things, and the number is the same everywhere', async () => {
    S.book = page('p1'); S.news.data = [{ id: 'a1', title: 'Closed Friday', body: 'All day', priority: 'urgent', expires_at: null, created_at: at }]
    S.notices = [notice('n1', 'todo', 'page|p1|1'), notice('n2', 'news', 'a1'), notice('n3', 'roster', 'w', true)]; S.chat = { threads: [{ key: 'team', at, unread: 2 }], musts: [{ id: 'm1', at }] }
    const v = await loadInbox(me), n = await inboxNew(me)
    expect(v.must.map(m => m.id).sort()).toEqual(['m1', 'p1']); expect(v.items.map(i => i.id).sort()).toEqual(['n2', 'n3', 'team']); expect(v.items.find(i => i.id === 'n2')).toMatchObject({ title: 'Closed Friday', urgent: true, new: 1 })
    expect(v.new).toBe(5); expect(n.chat + n.notices).toBe(v.new)
  })
  it('once the page is read, neither it nor its old notice is counted', async () => { S.book = page('p1', true); S.notices = [notice('n1', 'todo', 'page|p1|1')]; expect(await inboxNew(me)).toEqual({ chat: 0, notices: 0 }); expect((await loadInbox(me)).new).toBe(0) })
  it('a paper the manager asked for is still told', async () => { S.notices = [notice('n1', 'todo', 'paper|x')]; expect((await loadInbox(me)).items).toHaveLength(1) })
  it('an announcement that has run out is not shown', async () => { S.news.data = [{ id: 'a1', title: 'Old', body: '', priority: null, expires_at: '2020-01-01T00:00:00Z', created_at: at }]; expect((await loadInbox(me)).items).toEqual([]) })
  it('a failed read is an error, never an empty list', async () => { S.news = { data: [], error: { message: 'down' } }; await expect(loadInbox(me)).rejects.toThrow('down') })
})
describe('what More keeps in view', () => {
  it('nothing in it: moved down', async () => { expect(Object.values((await loadMore('b', 'me')).used)).toEqual(Array(7).fill(false)) })
  it('something in it: in view', async () => { S.book = page('p1', true); S.more.docs = [{ staff_id: 'me' }]; S.more.training = { data: [{ id: 1 }], error: null }; S.more.settings = { readable: true, kiosks: [{ revoked_at: null }] }; expect((await loadMore('b', 'me')).used).toMatchObject({ handbook: true, documents: true, training: true, pin: true, recipes: false }) })
  it('could not be checked: in view', async () => { S.book = 'down'; S.more.training = { data: null, error: { message: 'down' } }; S.more.settings = { readable: false, kiosks: [] }; vi.spyOn(console, 'error').mockImplementation(() => {}); expect((await loadMore('b', 'me')).used).toMatchObject({ handbook: true, training: true, pin: true, checkins: false }) })
})
