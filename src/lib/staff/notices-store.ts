/**
 * TEAM-2 — notices: reading the stored state, writing each new notice once, and releasing the ones that are due.
 *
 * Kept in `staff_messages` (thread_id marks a notice; scheduled_for / sent_at / held_reason / override_reason were added
 * for exactly this by the Team Space schema and had no code). A staff notice is addressed to the person; an owner notice
 * has no recipient and is never a broadcast, so no staff login can read it. Server only, service client: callers pass a
 * business they have already proved.
 */
import { keptOn, readLeaveNotes } from './leave-notes'
import { allRows } from '@/lib/pos/read-all'
import { loadPapers, waitingSignOffs } from './team-papers-store'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { shiftInstant } from './roster-shape'
import { mondayOf, venueToday } from './schedule-week'
import { loadPicture, loadRequests } from './shift-requests-store'
import { stageOf } from './shift-requests'
import { currentDocs, DOC_TYPES, expiryState, loadStaffDocs } from './staff-docs'
import { entriesOf, LONGEST_SHIFT_HOURS } from './time-clock'
import { loadStandings, onCall, whyNotQualified } from './open-rules-store'
import { REMOVED } from './messages'
import { loadAnswered } from './availability-requests'
import { readTeamSettings } from './team-settings'
import { questionsOn } from './timesheet-query'
import { claimsOn, claimWords } from './hours-claims'
import { hoursChanges } from './hours-changes'
import type { EditRow } from './timesheet-edits'
import { localWallClock } from './award-pay'
import { buzzText, heldWords, kindOf, LINK, NOTICE_THREAD, NOTICE_THREADS, OWNER_THREAD, ownerDrafts, staffDrafts, TITLE, whenToBuzz, whenToBuzzOwner, type Buzz, type Draft, type Facts, type HoursOf, type NoticeKind, type QuietMode } from './notices'
import { todosFor } from './handbook'
import { loadHandbook } from './handbook-store'
import { pushToOwner, pushToStaff } from './staff-push'

const DAY = 86_400_000
const WEEKS_AHEAD = 5
interface Person { id: string; first: string; last: string; user_id: string | null; login: boolean; mode: QuietMode; on_call: boolean }
export interface StoredFacts extends Facts { team: Person[]; on_now: Set<string> }
interface Row { id: string; recipient_id: string | null; sender_id: string; subject: string; body: string; thread_id: string; created_at: string; scheduled_for: string | null; sent_at: string | null; read_at: string | null; held_reason: string | null; override_reason: string | null }
const ROW = 'id,recipient_id,sender_id,subject,body,thread_id,created_at,scheduled_for,sent_at,read_at,held_reason,override_reason'

export const quietModeOf = (custom: unknown): QuietMode => ((custom as { notices?: { quiet?: string } } | null)?.notices?.quiet === 'work_days' ? 'work_days' : 'evenings')

/** Recipes waiting for the owner to watch. If they cannot be read, the other notices still go. */
async function recipeFacts(businessId: string): Promise<Facts['recipes']> {
  try { return (await loadPapers(businessId)).recipes_on ? await waitingSignOffs(businessId) : [] } catch (e) { console.error('[notices] recipes not read:', (e as Error).message); return [] }
}

export async function loadFacts(businessId: string, now = new Date()): Promise<StoredFacts> {
  const monday = mondayOf(venueToday(await resolveBusinessTimezone(businessId), now))
  // Whole weeks, from this Monday: a week half in view would look like shifts were added when the rest came into view.
  const pic = await loadPicture(businessId, monday, addDaysYmd(monday, WEEKS_AHEAD * 7 - 1), now)
  const since = (days: number) => new Date(now.getTime() - days * DAY).toISOString()
  const handbook = await loadHandbook(businessId)
  const [requests, docs, staffQ, leaveQ, newsQ, msgQ, sheetQ, bizQ, settings, standings, recipes, removed, awayQ] = await Promise.all([
    loadRequests(businessId, addDaysYmd(pic.today, -7)), loadStaffDocs(businessId),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,user_id,portal_enabled,status,custom_fields').eq('business_id', businessId),
    supabaseAdmin.from('staff_leave').select('id,staff_id,leave_type,start_date,end_date,status,approved_at,created_at,notes').eq('business_id', businessId).or(`approved_at.gte.${since(3)},created_at.gte.${since(3)}`).limit(200),
    supabaseAdmin.from('staff_announcements').select('id,title,body,priority,expires_at,created_at').eq('business_id', businessId).gte('created_at', since(7)).limit(50),
    supabaseAdmin.from('staff_messages').select('id,sender_id,recipient_id,is_broadcast,subject,body,created_at,thread_id,held_reason').eq('business_id', businessId).gte('created_at', since(1)).order('created_at', { ascending: false }).limit(300),
    allRows(supabaseAdmin.from('pos_timesheets').select('id,staff_member_id,clock_in,clock_out,allowances,approved,approved_at,staff_confirmed_at').eq('business_id', businessId).gte('clock_in', since(14)).order('id')),
    supabaseAdmin.from('businesses').select('user_id').eq('id', businessId).maybeSingle(), readTeamSettings(businessId), loadStandings(businessId), recipeFacts(businessId),
    supabaseAdmin.from('timesheet_edits').select('id,timesheet_id,staff_member_id,field,old_value,new_value,reason,edited_by_name,edited_at').eq('business_id', businessId).gte('edited_at', since(3)).limit(500),
    // TEAM-8 — leave approved long ago can be asked to be cancelled today, and nothing but its notes says when.
    allRows(supabaseAdmin.from('staff_leave').select('id,staff_id,leave_type,start_date,end_date,notes').eq('business_id', businessId).eq('status', 'approved').gte('end_date', pic.today).not('notes', 'is', null).order('id')),
  ]), days = await loadAnswered(businessId, since(7))
  for (const [what, q] of [['staff_members', staffQ], ['staff_leave', leaveQ], ['staff_announcements', newsQ], ['staff_messages', msgQ], ['pos_timesheets', sheetQ], ['timesheet_edits', removed], ['staff_leave', awayQ]] as const) if (q.error) throw new Error(`${what} read failed: ${q.error.message}`)
  const staff = ((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string; preferred_name: string | null; user_id: string | null; portal_enabled: boolean | null; status: string | null; custom_fields: unknown }>).filter(p => p.status !== 'terminated')
  const team: Person[] = staff.map(p => ({ id: p.id, first: p.preferred_name || p.first_name, last: p.last_name ?? '', user_id: p.user_id, login: !!p.user_id && p.portal_enabled === true && p.status === 'active', mode: quietModeOf(p.custom_fields), on_call: onCall(p.custom_fields) }))
  const sheets = (sheetQ.data ?? []) as Array<{ id: string; staff_member_id: string | null; clock_in: string; clock_out: string | null; allowances: unknown; approved: boolean | null; approved_at: string | null; staff_confirmed_at: string | null }>
  const active = new Set(staff.filter(p => p.status === 'active').map(p => p.id))
  // Offers made to everyone go to those who could take them, by the same rule as the list in the app.
  const offered = requests.filter(r => stageOf(r) === 'colleague' && !r.target_id && shiftInstant(r.detail.shift.start, pic.timezone).getTime() > now.getTime())
  const fit = new Map(offered.length ? await Promise.all([...new Set(offered.map(r => r.detail.shift.week_start))].map(async w => [w, await (await import('./swap-fit')).loadSwapFit(businessId, w)] as const)) : [])
  return {
    fits: (id, r) => !fit.get(r.detail.shift.week_start)?.why(id, r.detail.shift),
    now, tz: pic.timezone, today: pic.today, weeks: Array.from({ length: WEEKS_AHEAD }, (_, i) => addDaysYmd(monday, i * 7)),
    shifts: pic.days.shifts, open: pic.days.open.filter(o => !o.unseen), requests, free: pic, unfit: (id, s) => whyNotQualified(settings.open_rules, standings.get(id), s),
    leave: ((leaveQ.data ?? []) as Array<{ id: string; staff_id: string; leave_type: string; start_date: string; end_date: string; status: string; approved_at: string | null; created_at: string; notes: string | null }>)
      .filter(l => l.leave_type !== 'accrual' && l.notes !== 'auto-accrual').map(l => ({ id: l.id, staff_id: l.staff_id, leave_type: l.leave_type, start_date: l.start_date, end_date: l.end_date, status: l.status, decided_at: l.approved_at, created_at: l.created_at, why: readLeaveNotes(l.notes).declined_because, kept: keptOn(l.notes) })),
    cancels: ((awayQ.data ?? []) as Array<{ id: string; staff_id: string; leave_type: string; start_date: string; end_date: string; notes: string | null }>).flatMap(l => { const c = readLeaveNotes(l.notes).cancel_asked; return c ? [{ id: l.id, staff_id: l.staff_id, leave_type: l.leave_type, start_date: l.start_date, end_date: l.end_date, on: c.on, why: c.why }] : [] }),
    // The owner wrote the handbook, so their own staff record is not asked to read it.
    todo: [...active].flatMap(id => todosFor(handbook, id, docs, now.getTime()).filter(x => !x.key.startsWith('todo|page|') || staff.find(p => p.id === id)?.user_id !== (bizQ.data as { user_id?: string } | null)?.user_id)),
    papers: currentDocs(docs).filter(d => active.has(d.staff_id)).flatMap(d => { const e = expiryState(d.expiry, pic.today); return e.state === 'soon' || e.state === 'expired' ? [{ id: d.id, staff_id: d.staff_id, label: d.type in DOC_TYPES && d.type !== 'other' ? DOC_TYPES[d.type as keyof typeof DOC_TYPES] : d.name, state: e.state, words: e.words }] : [] }),
    news: ((newsQ.data ?? []) as Array<{ id: string; title: string; body: string; priority: string; expires_at: string | null; created_at: string }>).filter(n => !n.expires_at || Date.parse(n.expires_at) > now.getTime()),
    messages: ((msgQ.data ?? []) as Array<{ id: string; sender_id: string; recipient_id: string | null; is_broadcast: boolean; subject: string; body: string; created_at: string; thread_id: string | null; held_reason: string | null }>).filter(m => (!m.thread_id || !NOTICE_THREADS.includes(m.thread_id)) && m.held_reason !== REMOVED)
      .map(m => ({ ...m, members: m.thread_id ? settings.groups.find(g => g.id === m.thread_id)?.members : undefined })),
    owner_member: team.find(p => p.user_id && p.user_id === (bizQ.data as { user_id?: string } | null)?.user_id && !p.login)?.id ?? null,
    queries: sheets.flatMap(s => (s.staff_member_id ? questionsOn(s.allowances).map(q => ({ sheet_id: s.id, staff_member_id: s.staff_member_id!, at: q.at, text: q.text, day: localWallClock(s.clock_in, pic.timezone), answered: !!q.answer, answer: q.answer })) : [])),
    hours: hoursChanges(sheets, (removed.data ?? []) as EditRow[], pic.timezone),
    claims: sheets.flatMap(s => (s.staff_member_id ? claimsOn(s).filter(c => c.state === 'waiting').map(c => ({ staff_member_id: s.staff_member_id!, sheet_id: s.id, at: c.at, day: c.day, text: claimWords(c, c.day === localWallClock(s.clock_in, pic.timezone).slice(0, 10)) })) : [])),
    days, edits: sheets.flatMap(s => (s.staff_member_id ? editsOn(s.allowances, pic.timezone).map(e => ({ sheet_id: s.id, staff_member_id: s.staff_member_id!, day: localWallClock(s.clock_in, pic.timezone), ...e })) : [])),
    bank: staff.flatMap(p => { const b = (p.custom_fields as { bank_change?: { status?: string; asked_at?: string } } | null)?.bank_change; return b?.status === 'waiting' && b.asked_at ? [{ staff_id: p.id, asked_at: b.asked_at }] : [] }),
    money: staff.flatMap(p => { const c = (p.custom_fields ?? {}) as { super_change?: { status?: string; asked_at?: string }; tax_form?: { declared_at?: string; applied_at?: string | null } }; return [...(c.super_change?.status === 'waiting' && c.super_change.asked_at ? [{ staff_id: p.id, what: 'super' as const, asked_at: c.super_change.asked_at }] : []), ...(c.tax_form?.declared_at && !c.tax_form.applied_at ? [{ staff_id: p.id, what: 'tax' as const, asked_at: c.tax_form.declared_at }] : [])] }),
    decided: staff.flatMap(p => { const c = (p.custom_fields ?? {}) as Record<string, { status?: string; asked_at?: string; decided_at?: string } | undefined>; return (['bank', 'super'] as const).flatMap(what => { const r = c[what + '_change']; return r?.asked_at && r.decided_at && (r.status === 'confirmed' || r.status === 'refused') && now.getTime() - Date.parse(r.decided_at) < 7 * DAY ? [{ staff_id: p.id, what, asked_at: r.asked_at, status: r.status }] : [] }) }),
    recipes,
    people: team.map(p => ({ id: p.id, first: p.first, last: p.last })), team,
    on_now: new Set(sheets.filter(s => !s.clock_out && s.staff_member_id && now.getTime() - Date.parse(s.clock_in) < LONGEST_SHIFT_HOURS * 3600_000).map(s => s.staff_member_id!)),
  }
}

/** The changes a manager made, as kept on the timesheet itself. Seconds are not news. */
export function editsOn(allowances: unknown, tz: string): Array<{ at: string; was: HoursOf; now: HoursOf; why: string | null }> {
  type Side = { clock_in?: string | null; clock_out?: string | null; break_minutes?: number }
  const side = (x: Side | undefined): HoursOf => ({ in: x?.clock_in ? localWallClock(x.clock_in, tz).slice(11, 16) : null, out: x?.clock_out ? localWallClock(x.clock_out, tz).slice(11, 16) : null, break_minutes: Number(x?.break_minutes) || 0 })
  return (entriesOf(allowances) as Array<{ type?: string; at?: string; was?: Side; now?: Side; why?: string }>).filter(e => e.type === 'edit' && e.at).map(e => ({ at: e.at!, was: side(e.was), now: side(e.now), why: e.why?.trim() || null }))
}

async function readRows(businessId: string, now: Date, days = 60): Promise<Row[]> {
  const { data, error } = await allRows(supabaseAdmin.from('staff_messages').select(ROW).eq('business_id', businessId).in('thread_id', NOTICE_THREADS).gte('created_at', new Date(now.getTime() - days * DAY).toISOString()).order('created_at', { ascending: true }).order('id'))
  if (error) throw new Error('staff_messages (notices) read failed: ' + error.message)
  return (data ?? []) as Row[]
}

export interface NewRow { business_id: string; sender_id: string; recipient_id: string | null; subject: string; body: string; is_broadcast: false; thread_id: string; scheduled_for: string; sent_at: string | null; held_reason: string | null; override_reason: string | null }
const why = (b: Buzz, d: Draft) => (b.why === 'urgent' ? `urgent: ${d.urgent ?? ''}`.trim() : b.why === 'time_critical' ? 'time_critical: the shift starts within 12 hours' : null)

/** Pure: the rows a sync would add. `firstRun` (nothing stored yet) records them as already delivered, so switching this on never sets off a burst. */
export function planRows(businessId: string, f: StoredFacts, existing: Array<Pick<Row, 'recipient_id' | 'subject' | 'created_at' | 'thread_id'>>): NewRow[] {
  const have = new Set(existing.map(r => `${r.recipient_id ?? 'owner'}|${r.subject}`)), firstRun = existing.length === 0, nowIso = f.now.toISOString(), t = f.now.getTime(), out: NewRow[] = []
  const add = (to: string | null, sender: string, d: Draft, b: Buzz, thread: string) => {
    let k = `${to ?? 'owner'}|${d.key}`
    // TEAM-8 — a week put back to how it once was is news too. Its key was taken by the first time, so the person was never told.
    if (have.has(k) && d.kind === 'roster') { d = { ...d, key: `${d.key}|${existing.filter(r => r.recipient_id === to && r.subject.startsWith(d.key.split('|').slice(0, 2).join('|') + '|')).length}` }; k = `${to}|${d.key}` }
    if (have.has(k)) return
    have.add(k)
    out.push({ business_id: businessId, sender_id: sender, recipient_id: to, subject: d.key, body: d.body, is_broadcast: false, thread_id: thread, scheduled_for: firstRun || d.still ? nowIso : b.at, sent_at: firstRun || d.still ? nowIso : null, held_reason: firstRun || d.still ? null : b.held, override_reason: firstRun || d.still ? null : why(b, d) })
  }
  for (const p of f.team.filter(x => x.login)) {
    const prev = new Map<string, string>()
    for (const r of existing) if (r.recipient_id === p.id && r.thread_id === NOTICE_THREAD && r.subject.startsWith('roster|')) prev.set(r.subject.split('|')[1], r.subject)
    const mine = f.shifts.filter(s => s.published && s.staff_member_id === p.id && !s.declined_at)
    const atWork = f.on_now.has(p.id) || mine.some(s => shiftInstant(s.start_time, f.tz).getTime() <= t && shiftInstant(s.end_time, f.tz).getTime() > t)
    const starts = mine.filter(s => s.start_time.slice(0, 10) >= f.today).map(s => s.start_time)
    for (const d of staffDrafts(f, p.id, prev)) add(p.id, d.from && f.people.some(x => x.id === d.from) ? d.from : p.id, d, whenToBuzz({ now: f.now, tz: f.tz, mode: p.mode, at_work: atWork || (p.on_call && d.kind === 'open'), starts, about: d.about, urgent: !!d.urgent }), NOTICE_THREAD)
  }
  for (const d of ownerDrafts(f)) if (d.from && f.people.some(x => x.id === d.from)) add(null, d.from, d, whenToBuzzOwner(f.now, f.tz, d.about), OWNER_THREAD)
  return out
}

export interface SyncResult { created: number; released: number; pushed: number }
/** Notice anything new for this business, then release what is due. Safe to call as often as you like. */
export async function syncNotices(businessId: string, now = new Date()): Promise<SyncResult> {
  const [f, existing] = await Promise.all([loadFacts(businessId, now), readRows(businessId, now)])
  const rows = planRows(businessId, f, existing)
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabaseAdmin.from('staff_messages').insert(rows.slice(i, i + 200))
    if (error) throw new Error('notices were not saved: ' + error.message)
  }
  const r = await releaseDue(businessId, now)
  return { created: rows.length, ...r }
}

/** Buzz for everything whose time has come: one buzz per person, however many notices. A notice is marked released either way. */
export async function releaseDue(businessId: string, now = new Date()): Promise<{ released: number; pushed: number }> {
  const { data, error } = await supabaseAdmin.from('staff_messages').select(ROW).eq('business_id', businessId).in('thread_id', NOTICE_THREADS).is('sent_at', null).lte('scheduled_for', now.toISOString()).order('created_at', { ascending: true }).limit(500)
  if (error) throw new Error('due notices read failed: ' + error.message)
  const due = (data ?? []) as Row[]
  if (!due.length) return { released: 0, pushed: 0 }
  // Claimed first: two sweeps at once cannot both buzz for the same notice.
  const mine = new Set<string>()
  // In hundreds: a list of ids is sent in the address, which has a length limit.
  for (let i = 0; i < due.length; i += 100) {
    const { data: took, error: e } = await supabaseAdmin.from('staff_messages').update({ sent_at: now.toISOString() }).in('id', due.slice(i, i + 100).map(r => r.id)).eq('business_id', businessId).is('sent_at', null).select('id')
    if (e) throw new Error('notices were not released: ' + e.message)
    for (const r of (took ?? []) as Array<{ id: string }>) mine.add(r.id)
  }
  const go = due.filter(r => mine.has(r.id))
  const by = new Map<string, Row[]>()
  for (const r of go) by.set(r.recipient_id ?? '', [...(by.get(r.recipient_id ?? '') ?? []), r])
  let pushed = 0
  const users = new Map<string, string | null>()
  const ids = [...by.keys()].filter(Boolean)
  if (ids.length) {
    const { data: who, error: we } = await supabaseAdmin.from('staff_members').select('id,user_id').eq('business_id', businessId).in('id', ids)
    if (we) console.error('[notices] staff_members read failed, nobody buzzed:', we.message)
    for (const p of (who ?? []) as Array<{ id: string; user_id: string | null }>) users.set(p.id, p.user_id)
  }
  for (const [to, rows] of by) {
    const text = { ...buzzText(rows, !to), tag: rows.length === 1 ? rows[0].subject : 'team-notices' }
    if (!to) pushed += await pushToOwner(businessId, text)
    else { const u = users.get(to); if (u) pushed += await pushToStaff(businessId, u, text) }
  }
  return { released: go.length, pushed }
}

export interface NoticeView { id: string; kind: NoticeKind; title: string; body: string; url: string; at: string; read: boolean; urgent: boolean; /** What it is about, after its kind: an announcement's id, a week. */ about: string }
const view = (r: Row): NoticeView => { const k = kindOf(r.subject); return { id: r.id, kind: k, title: TITLE[k], body: r.body, url: LINK[k], at: r.created_at, read: !!r.read_at, urgent: !!r.override_reason?.startsWith('urgent'), about: r.subject.split('|').slice(1).join('|') } }

/** One person's notices, newest first. A new message is not listed twice: the message itself is in the inbox. */
export async function listNotices(businessId: string, staffId: string, limit = 40): Promise<NoticeView[]> {
  const { data, error } = await supabaseAdmin.from('staff_messages').select(ROW).eq('business_id', businessId).eq('thread_id', NOTICE_THREAD).eq('recipient_id', staffId).order('created_at', { ascending: false }).limit(limit * 2)
  if (error) throw new Error('notices read failed: ' + error.message)
  const seen = new Set<string>()
  return ((data ?? []) as Row[]).filter(r => kindOf(r.subject) !== 'message' && !seen.has(r.subject) && !!seen.add(r.subject)).slice(0, limit).map(view)
}

export async function markNoticesRead(businessId: string, staffId: string, ids: string[] | 'all'): Promise<string | null> {
  let q = supabaseAdmin.from('staff_messages').update({ read_at: new Date().toISOString() }).eq('business_id', businessId).eq('thread_id', NOTICE_THREAD).eq('recipient_id', staffId).is('read_at', null)
  if (ids !== 'all') q = q.in('id', ids)
  const { error } = await q
  return error ? error.message : null
}

export interface OwnerNotices {
  /** What staff did that the owner was told about. */
  mirror: Array<NoticeView & { released: boolean }>
  /** Notices to staff that are waiting for their morning or their next work day. */
  held: Array<{ id: string; to: string; title: string; body: string; waiting: string }>
}
export async function ownerNotices(businessId: string, now = new Date()): Promise<OwnerNotices> {
  const [rows, staffQ, tzQ] = await Promise.all([readRows(businessId, now, 14), supabaseAdmin.from('staff_members').select('id,first_name,preferred_name').eq('business_id', businessId), supabaseAdmin.from('businesses').select('timezone').eq('id', businessId).maybeSingle()])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  const first = new Map(((staffQ.data ?? []) as Array<{ id: string; first_name: string; preferred_name: string | null }>).map(p => [p.id, p.preferred_name || p.first_name]))
  const tz = (tzQ.data as { timezone?: string } | null)?.timezone || 'Australia/Melbourne'
  return {
    mirror: rows.filter(r => r.thread_id === OWNER_THREAD).reverse().slice(0, 30).map(r => ({ ...view(r), released: !!r.sent_at })),
    held: rows.filter(r => r.thread_id === NOTICE_THREAD && !r.sent_at && r.scheduled_for && Date.parse(r.scheduled_for) > now.getTime()).map(r => ({ id: r.id, to: first.get(r.recipient_id ?? '') ?? 'Someone', title: TITLE[kindOf(r.subject)], body: r.body, waiting: heldWords(r.held_reason, r.scheduled_for!, tz) ?? '' })),
  }
}

/**
 * The owner's explicit "this cannot wait". The reason and who said it are kept on the notice (override_reason), and the
 * buzz goes now. Only a notice that is still waiting can be sent this way.
 */
export async function sendNow(businessId: string, noticeId: string, reason: string, ownerUserId: string, now = new Date()): Promise<{ ok: boolean; error?: string }> {
  const words = reason.replace(/\s+/g, ' ').trim().slice(0, 200)
  if (words.length < 3) return { ok: false, error: 'Say in a few words why this cannot wait. It is kept with the notice.' }
  const { data, error } = await supabaseAdmin.from('staff_messages').update({ scheduled_for: now.toISOString(), held_reason: null, override_reason: `urgent: ${words} (owner ${ownerUserId}, ${now.toISOString()})` })
    .eq('id', noticeId).eq('business_id', businessId).eq('thread_id', NOTICE_THREAD).is('sent_at', null).select('id')
  if (error) return { ok: false, error: error.message }
  if (!(data ?? []).length) return { ok: false, error: 'That notice has already gone out.' }
  await releaseDue(businessId, now)
  return { ok: true }
}

/** After a staff member's own action (a decline, a swap asked or answered): tell whoever needs to know now. Never fails the action. */
export async function noticeNow(businessId: string): Promise<void> {
  try { await syncNotices(businessId) } catch (e) { console.error('[notices] could not notify after a change:', (e as Error).message) }
}
