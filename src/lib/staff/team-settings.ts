/**
 * TEAM-2 — the owner's settings for the staff app: clock checks, and the tablets set up as a wall clock.
 *
 * Kept as one row in `agent_settings` (agent_type 'team_app'), the same place the owner's other switches live, so no new
 * table is needed. A tablet's key is stored only as a hash: the key itself is shown once, to the tablet. Server only.
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { CLOCK_DEFAULTS, normaliseClock, type ClockSettings } from './clock-checks'

const ROW_TYPE = 'team_app'
export interface Kiosk { id: string; name: string; hash: string; created_at: string; revoked_at: string | null }
export interface TeamSettings { clock: ClockSettings; kiosks: Kiosk[]; readable: boolean }

export function normaliseTeam(config: unknown): Omit<TeamSettings, 'readable'> {
  const c = (config && typeof config === 'object' ? config : {}) as Record<string, unknown>
  const kiosks = (Array.isArray(c.kiosks) ? c.kiosks : []).filter((k): k is Kiosk => !!k && typeof k === 'object' && typeof (k as Kiosk).id === 'string' && typeof (k as Kiosk).hash === 'string')
    .map(k => ({ id: k.id, name: String(k.name ?? 'Tablet').slice(0, 40), hash: k.hash, created_at: String(k.created_at ?? ''), revoked_at: k.revoked_at ? String(k.revoked_at) : null }))
  return { clock: normaliseClock(c.clock), kiosks }
}

export async function readTeamSettings(businessId: string): Promise<TeamSettings> {
  const { data, error } = await supabaseAdmin.from('agent_settings').select('config').eq('business_id', businessId).eq('agent_type', ROW_TYPE).limit(1).maybeSingle()
  // Unreadable means "checks off", never "checks on": nothing is asked of a phone on a guess.
  if (error) { console.error('[team-settings] read failed, using defaults:', error.message); return { clock: { ...CLOCK_DEFAULTS }, kiosks: [], readable: false } }
  return { ...normaliseTeam((data as { config?: unknown } | null)?.config), readable: true }
}

async function write(businessId: string, next: Omit<TeamSettings, 'readable'>): Promise<void> {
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
  await write(businessId, { clock, kiosks: cur.kiosks })
  return { clock, kiosks: cur.kiosks, readable: true }
}

const hashOf = (key: string) => createHash('sha256').update(key).digest('hex')
/** `<business>.<kiosk>.<secret>`: the business is in the key so a tablet's request names its own venue. */
export async function addKiosk(businessId: string, name: string): Promise<{ id: string; key: string }> {
  const cur = await readTeamSettings(businessId)
  if (!cur.readable) throw new Error('staff app settings could not be read; nothing changed')
  const id = randomUUID(), key = `${businessId}.${id}.${randomBytes(24).toString('hex')}`
  await write(businessId, { clock: cur.clock, kiosks: [...cur.kiosks, { id, name: name.trim().slice(0, 40) || 'Tablet', hash: hashOf(key), created_at: new Date().toISOString(), revoked_at: null }] })
  return { id, key }
}
export async function revokeKiosk(businessId: string, id: string): Promise<boolean> {
  const cur = await readTeamSettings(businessId)
  if (!cur.readable || !cur.kiosks.some(k => k.id === id && !k.revoked_at)) return false
  await write(businessId, { clock: cur.clock, kiosks: cur.kiosks.map(k => (k.id === id ? { ...k, revoked_at: new Date().toISOString() } : k)) })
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
