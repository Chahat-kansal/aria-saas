/**
 * TEAM-2 — the owner's settings for the staff app: clock checks, and the tablets set up as a wall clock.
 *
 * Kept as one row in `agent_settings` (agent_type 'team_app'), the same place the owner's other switches live, so no new
 * table is needed. A tablet's key is stored only as a hash: the key itself is shown once, to the tablet. Server only.
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { normaliseRule, type OpenRule } from './open-rules'
import { normaliseRules, RULES_OFF, type ClockRules } from './clock-rules'
import { normaliseLists, type JobList } from './job-lists'
import { CLOCK_DEFAULTS, normaliseClock, type ClockSettings } from './clock-checks'

const ROW_TYPE = 'team_app'
export const BANK_WORDS = 'Hi {name}, someone asked to change the bank account your {business} pay goes to. It has not changed yet. If this was not you, tell your manager in person today.'
export interface Kiosk { id: string; name: string; hash: string; created_at: string; revoked_at: string | null }
/** TEAM-2 — a chat group: who is in it. Its messages are staff_messages rows whose thread_id is this id. */
export interface ChatGroup { id: string; name: string; members: string[]; created_by: string; created_at: string }
export interface TeamSettings { clock: ClockSettings; /** Early starts, short nights, short breaks, and questions at the clock. */ clock_rules: ClockRules; /** Open, close and daily job lists. */ job_lists: JobList[]; kiosks: Kiosk[]; groups: ChatGroup[]; /** Per open shift: what it needs and who picks. */ open_rules: Record<string, OpenRule>; /** The text to a person's old number when their bank details are asked to change. Off until the owner turns it on. */ bank_text: { on: boolean; words: string }; readable: boolean }

export function normaliseTeam(config: unknown): Omit<TeamSettings, 'readable'> {
  const c = (config && typeof config === 'object' ? config : {}) as Record<string, unknown>
  const kiosks = (Array.isArray(c.kiosks) ? c.kiosks : []).filter((k): k is Kiosk => !!k && typeof k === 'object' && typeof (k as Kiosk).id === 'string' && typeof (k as Kiosk).hash === 'string')
    .map(k => ({ id: k.id, name: String(k.name ?? 'Tablet').slice(0, 40), hash: k.hash, created_at: String(k.created_at ?? ''), revoked_at: k.revoked_at ? String(k.revoked_at) : null }))
  const groups = (Array.isArray(c.groups) ? c.groups : []).filter((g): g is ChatGroup => !!g && typeof g === 'object' && typeof (g as ChatGroup).id === 'string' && Array.isArray((g as ChatGroup).members))
    .map(g => ({ id: g.id, name: String(g.name ?? 'Group').slice(0, 60), members: g.members.map(String), created_by: String(g.created_by ?? ''), created_at: String(g.created_at ?? '') }))
  const text = (c.bank_text && typeof c.bank_text === 'object' ? c.bank_text : {}) as { on?: unknown; words?: unknown }
  const raw = c.open_rules && typeof c.open_rules === 'object' && !Array.isArray(c.open_rules) ? (c.open_rules as Record<string, unknown>) : {}
  return { clock: normaliseClock(c.clock), clock_rules: normaliseRules(c.clock_rules), job_lists: normaliseLists(c.job_lists), kiosks, groups, open_rules: Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, normaliseRule(v)])), bank_text: { on: text.on === true, words: String(text.words ?? '').trim().slice(0, 300) || BANK_WORDS } }
}

export async function readTeamSettings(businessId: string): Promise<TeamSettings> {
  const { data, error } = await supabaseAdmin.from('agent_settings').select('config').eq('business_id', businessId).eq('agent_type', ROW_TYPE).limit(1).maybeSingle()
  // Unreadable means "checks off", never "checks on": nothing is asked of a phone on a guess.
  if (error) { console.error('[team-settings] read failed, using defaults:', error.message); return { clock: { ...CLOCK_DEFAULTS }, clock_rules: { ...RULES_OFF }, job_lists: [], kiosks: [], groups: [], open_rules: {}, bank_text: { on: false, words: BANK_WORDS }, readable: false } }
  return { ...normaliseTeam((data as { config?: unknown } | null)?.config), readable: true }
}

async function write(businessId: string, { readable: _r, ...next }: TeamSettings): Promise<void> {
  const { error } = await supabaseAdmin.from('agent_settings').upsert({ business_id: businessId, agent_type: ROW_TYPE, enabled: false, config: next, updated_at: new Date().toISOString() }, { onConflict: 'business_id,agent_type' })
  if (error) throw new Error('staff app settings were not saved: ' + error.message)
}

/** Changing what is checked is a new notice: everyone is asked to agree again. */
export async function saveClockSettings(businessId: string, patch: Partial<Pick<ClockSettings, 'location' | 'radius_m' | 'lat' | 'lng' | 'photo'>>): Promise<TeamSettings> {
  const cur = await readTeamSettings(businessId)
  if (!cur.readable) throw new Error('staff app settings could not be read; nothing changed')
  const merged = normaliseClock({ ...cur.clock, ...patch })
  const asksMore = (merged.location && !cur.clock.location) || (merged.photo && !cur.clock.photo)
  const clock = { ...merged, version: cur.clock.version + (asksMore ? 1 : 0) }
  const next = { ...cur, clock }
  await write(businessId, next)
  return next
}

const hashOf = (key: string) => createHash('sha256').update(key).digest('hex')
/** `<business>.<kiosk>.<secret>`: the business is in the key so a tablet's request names its own venue. */
export async function addKiosk(businessId: string, name: string): Promise<{ id: string; key: string }> {
  const cur = await readTeamSettings(businessId)
  if (!cur.readable) throw new Error('staff app settings could not be read; nothing changed')
  const id = randomUUID(), key = `${businessId}.${id}.${randomBytes(24).toString('hex')}`
  await write(businessId, { ...cur, kiosks: [...cur.kiosks, { id, name: name.trim().slice(0, 40) || 'Tablet', hash: hashOf(key), created_at: new Date().toISOString(), revoked_at: null }] })
  return { id, key }
}
export async function revokeKiosk(businessId: string, id: string): Promise<boolean> {
  const cur = await readTeamSettings(businessId)
  if (!cur.readable || !cur.kiosks.some(k => k.id === id && !k.revoked_at)) return false
  await write(businessId, { ...cur, kiosks: cur.kiosks.map(k => (k.id === id ? { ...k, revoked_at: new Date().toISOString() } : k)) })
  return true
}
/** The venue and tablet a key belongs to, or null. A revoked tablet is nobody. */
export async function kioskFromKey(key: string | null | undefined): Promise<{ business_id: string; kiosk_id: string; name: string; settings: TeamSettings } | null> {
  const [bid, id, secret] = String(key ?? '').split('.')
  if (!/^[0-9a-f-]{36}$/.test(bid ?? '') || !/^[0-9a-f-]{36}$/.test(id ?? '') || !/^[0-9a-f]{48}$/.test(secret ?? '')) return null
  const settings = await readTeamSettings(bid)
  const k = settings.kiosks.find(x => x.id === id && !x.revoked_at)
  if (!k) return null
  const a = Buffer.from(k.hash), b = Buffer.from(hashOf(String(key)))
  return a.length === b.length && timingSafeEqual(a, b) ? { business_id: bid, kiosk_id: id, name: k.name, settings } : null
}

export async function saveGroups(businessId: string, change: (groups: ChatGroup[]) => ChatGroup[]): Promise<ChatGroup[]> {
  const cur = await readTeamSettings(businessId)
  if (!cur.readable) throw new Error('staff app settings could not be read; nothing changed')
  const groups = change(cur.groups)
  await write(businessId, { ...cur, groups })
  return groups
}

/** `keep` = the open shifts still to fill, so rules for filled ones do not pile up. */
export async function saveOpenRule(businessId: string, ids: string[], rule: OpenRule, keep: string[]): Promise<void> {
  const cur = await readTeamSettings(businessId)
  if (!cur.readable) throw new Error('staff app settings could not be read; nothing changed')
  const open_rules = Object.fromEntries(Object.entries(cur.open_rules).filter(([k]) => keep.includes(k)))
  for (const id of ids) open_rules[id] = normaliseRule(rule)
  await write(businessId, { ...cur, open_rules })
}

export async function saveBankText(businessId: string, on: boolean, words: string): Promise<void> {
  const cur = await readTeamSettings(businessId)
  if (!cur.readable) throw new Error('staff app settings could not be read; nothing changed')
  await write(businessId, { ...cur, bank_text: { on, words: words.trim().slice(0, 300) || BANK_WORDS } })
}

export async function saveWorkRules(businessId: string, patch: { rules?: Partial<ClockRules>; lists?: JobList[] }): Promise<TeamSettings> {
  const cur = await readTeamSettings(businessId)
  if (!cur.readable) throw new Error('staff app settings could not be read; nothing changed')
  const next = { ...cur, clock_rules: normaliseRules({ ...cur.clock_rules, ...patch.rules }), job_lists: patch.lists ? normaliseLists(patch.lists) : cur.job_lists }
  await write(businessId, next)
  return next
}
