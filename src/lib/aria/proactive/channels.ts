import { createHash, randomInt } from 'crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { notifyOwner } from '@/lib/push/notifyOwner'
import { cleanADay, DEFAULT_A_DAY, withinAllowance, type Weight } from '@/lib/push/allowance'
import { sendSMS, normalisePhone } from '@/lib/clicksend'
import { sendEmail } from '@/lib/external-apis'
import { sendWhatsApp, whatsappConfigured } from '@/lib/whatsapp'
import { inQuietHours } from './schedule'

/**
 * PARITY-12 P3 — HOW ARIA REACHES THE OWNER: per-channel opt-in, quiet hours, one delivery path.
 *
 * WHERE THE PREFERENCES LIVE — no DDL. `agent_settings` (PK business_id + agent_type, `config jsonb`) is the
 * existing per-business settings store; this uses ONE row with agent_type 'owner_channels' and
 * enabled = FALSE. enabled=false is deliberate: the autonomy resolver (aria/autonomy.ts) and the agent cron
 * (cron/[task]) read only enabled rows, so this row can never be mistaken for an agent or move the owner's
 * Suggest/Co-pilot reading. Swept: every agent_settings reader filters by its own agent_type or by enabled.
 * A dedicated table is the cleaner long-term home — drafted, not applied (docs/aria/ddl-pack/13_…sql).
 *
 * PROVIDERS — every channel is INERT until its key exists: push (VAPID_*), email (RESEND_API_KEY), SMS
 * (CLICKSEND_USERNAME + CLICKSEND_API_KEY — ClickSend only), WhatsApp (WHATSAPP_PROVIDER + its keys).
 * The settings screen says which ones are connected; nothing pretends to send.
 *
 * QUIET HOURS are the VENUE's wall clock. Inside them NOTHING interrupting is sent (push / SMS / WhatsApp)
 * and nothing is claimed in the ledger — the hourly tick delivers it once the window ends. Email is not an
 * interruption and still goes. (Push additionally keeps notifyOwner's own fixed 9pm–7am hold.)
 */

export const CHANNELS = ['push', 'email', 'sms', 'whatsapp'] as const
export type Channel = (typeof CHANNELS)[number]
export type DeliveryKind = 'brief' | 'nudge' | 'recap' | 'job' | 'approve'

export interface PendingCode { h: string; kind: 'decision'; ref: string; exp: string; ch: Channel }

export interface ChannelPrefs {
  push: { on: boolean }
  email: { on: boolean }
  sms: { on: boolean; phone: string | null; verified_at: string | null }
  whatsapp: { on: boolean; phone: string | null; verified_at: string | null }
  quiet: { start: number; end: number }
  brief: { on: boolean; hour: number }
  nudges: { on: boolean }
  /** V12 — how many times a day Aria may interrupt. Safety, fraud and food safety do not count. */
  a_day: number
  /** M188 — a signed link to approve one thing without opening the app. Off until the owner turns it on. */
  approve_links: { on: boolean }
  recap: { on: boolean; weekday: number; hour: number }
  /** One-time codes for "reply YES 4821" — hashed, 24h, at most 20 kept. */
  codes: PendingCode[]
  /** A phone number being verified (code hashed, 15 minutes, 5 tries). */
  pending_verify: { ch: 'sms' | 'whatsapp'; phone: string; h: string; exp: string; tries: number } | null
  last: { brief_date: string | null; recap_date: string | null }
  /** The owner's Supabase sign-in email, captured from THEIR session when they saved (inbound email match). */
  owner_email: string | null
  /** The Ask conversation each text channel continues. */
  threads: Partial<Record<'sms' | 'email' | 'whatsapp', string>>
}

export const DEFAULT_PREFS: ChannelPrefs = {
  push: { on: true }, email: { on: true },
  sms: { on: false, phone: null, verified_at: null }, whatsapp: { on: false, phone: null, verified_at: null },
  quiet: { start: 21, end: 7 }, brief: { on: true, hour: 7 }, nudges: { on: true }, a_day: DEFAULT_A_DAY, approve_links: { on: false }, recap: { on: true, weekday: 1, hour: 8 },
  codes: [], pending_verify: null, last: { brief_date: null, recap_date: null }, owner_email: null, threads: {},
}

const ROW_TYPE = 'owner_channels'
const hour = (n: unknown, d: number) => (Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 23 ? (n as number) : d)

/** Merge a stored config over the defaults — unknown/odd values fall back, never crash. */
export function normalisePrefs(raw: unknown): ChannelPrefs {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Record<string, unknown> | unknown>
  const g = (k: string) => (c[k] && typeof c[k] === 'object' ? c[k] as Record<string, unknown> : {})
  const ph = (k: 'sms' | 'whatsapp') => ({ on: g(k).on === true, phone: typeof g(k).phone === 'string' ? g(k).phone as string : null, verified_at: typeof g(k).verified_at === 'string' ? g(k).verified_at as string : null })
  return {
    push: { on: g('push').on !== false }, email: { on: g('email').on !== false },
    sms: ph('sms'), whatsapp: ph('whatsapp'),
    quiet: { start: hour(g('quiet').start, 21), end: hour(g('quiet').end, 7) },
    brief: { on: g('brief').on !== false, hour: hour(g('brief').hour, 7) },
    nudges: { on: g('nudges').on !== false },
    a_day: cleanADay(c.a_day),
    approve_links: { on: g('approve_links').on === true },
    recap: { on: g('recap').on !== false, weekday: Number.isInteger(g('recap').weekday) && (g('recap').weekday as number) >= 0 && (g('recap').weekday as number) <= 6 ? g('recap').weekday as number : 1, hour: hour(g('recap').hour, 8) },
    codes: Array.isArray(c.codes) ? (c.codes as PendingCode[]).filter(x => x && typeof x.h === 'string') : [],
    pending_verify: c.pending_verify && typeof c.pending_verify === 'object' ? c.pending_verify as ChannelPrefs['pending_verify'] : null,
    last: { brief_date: typeof g('last').brief_date === 'string' ? g('last').brief_date as string : null, recap_date: typeof g('last').recap_date === 'string' ? g('last').recap_date as string : null },
    owner_email: typeof c.owner_email === 'string' ? c.owner_email : null,
    threads: Object.fromEntries(Object.entries(g('threads')).filter(([k, v]) => ['sms', 'email', 'whatsapp'].includes(k) && typeof v === 'string')) as ChannelPrefs['threads'],
  }
}

export async function loadPrefs(businessId: string): Promise<ChannelPrefs> {
  const { data, error } = await supabaseAdmin.from('agent_settings').select('config').eq('business_id', businessId).eq('agent_type', ROW_TYPE).maybeSingle()
  if (error) throw new Error('channel prefs read failed: ' + error.message)
  return normalisePrefs(data?.config)
}

export async function savePrefs(businessId: string, prefs: ChannelPrefs): Promise<void> {
  const { error } = await supabaseAdmin.from('agent_settings').upsert(
    { business_id: businessId, agent_type: ROW_TYPE, enabled: false, config: prefs, updated_at: new Date().toISOString() },
    { onConflict: 'business_id,agent_type' },
  )
  if (error) throw new Error('channel prefs save failed: ' + error.message)
}

// The quiet-hours rule is pure and lives beside the venue clock (schedule.ts) so the eval can run it.
export { inQuietHours }

/** Which providers are connected right now (env only — never a key value). */
export function channelStatus(env: Record<string, string | undefined> = process.env): Record<Channel, boolean> {
  return {
    push: !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY),
    email: !!env.RESEND_API_KEY,
    sms: !!(env.CLICKSEND_USERNAME && env.CLICKSEND_API_KEY),
    whatsapp: env === process.env ? whatsappConfigured() : !!(env.WHATSAPP_PROVIDER === 'clicksend' && env.CLICKSEND_USERNAME && env.CLICKSEND_API_KEY && env.CLICKSEND_WHATSAPP_FROM),
  }
}

export const hashCode = (businessId: string, code: string) => createHash('sha256').update(businessId + ':' + code.trim()).digest('hex')
export const newCode = (digits = 4) => String(randomInt(0, 10 ** digits)).padStart(digits, '0')

/** Keep live codes only, newest last, at most 20. */
export function pruneCodes(codes: PendingCode[], now: Date): PendingCode[] {
  return codes.filter(c => new Date(c.exp).getTime() > now.getTime()).slice(-20)
}

export interface DeliverArgs {
  businessId: string
  kind: DeliveryKind
  /** A stable key for THIS message (e.g. runKey('brief', bid, date)) — the ledger never sends it twice. */
  subjectKey: string
  subjectType: 'decision' | 'job'
  reason: 'decision_waiting' | 'job_done' | 'job_failed' | 'job_needs_input'
  title: string
  /** Full text — email and in-app. */
  body: string
  /** ≤ 300 chars — SMS / WhatsApp. */
  short: string
  url: string
  /** Decision this message is about, when the owner may approve by reply. */
  approvableDecisionId?: string | null
  /** The words on the email's link. "Open Aria" when not given. */
  urlLabel?: string
  /** V12 — left out: a nudge is ordinary, and a brief or recap the owner set a time for always goes. */
  weight?: Weight
  /** The phone was already told about this thing itself: claim the slot, send the rest. */
  noPush?: boolean
}

export interface DeliverResult { held_quiet?: boolean; /** V12 — over today's number: in Decisions now, in the next brief. */ held_allowance?: boolean; deduped?: boolean; channels: Partial<Record<Channel, string>>; code?: string }

function kindOn(p: ChannelPrefs, k: DeliveryKind): boolean {
  return k === 'brief' ? p.brief.on : k === 'nudge' ? p.nudges.on : k === 'recap' ? p.recap.on : k === 'approve' ? p.approve_links.on : true
}

const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string))

/**
 * Deliver one message to the owner on every channel they opted into for it. Never throws.
 * Order: kind switched off → nothing. Quiet hours → nothing yet (not claimed). Ledger claim via notifyOwner
 * (push) → a 'deduped' answer means this message already went, so no other channel sends either.
 */
export async function deliverToOwner(a: DeliverArgs, deps: { now?: Date } = {}): Promise<DeliverResult> {
  const now = deps.now ?? new Date()
  const out: DeliverResult = { channels: {} }
  try {
    const prefs = await loadPrefs(a.businessId)
    if (!kindOn(prefs, a.kind)) { out.channels.push = 'kind_off'; return out }
    const { data: biz, error: bizErr } = await supabaseAdmin.from('businesses').select('timezone, email, user_id, name').eq('id', a.businessId).maybeSingle()
    if (bizErr) console.error('[proactive/channels] business read failed:', bizErr.message)
    const tz = (biz?.timezone as string | null) ?? null
    const weight: Weight = a.weight ?? (a.kind === 'nudge' || a.kind === 'job' ? 'normal' : 'always'), planned = a.kind === 'brief' || a.kind === 'recap'
    if (inQuietHours(prefs.quiet, tz, now) && (weight !== 'always' || planned || a.kind === 'approve')) { out.held_quiet = true; return out }
    if (!(await withinAllowance(a.businessId, tz, weight, now))) {
      // The slot is claimed, so it is said once: in the brief.
      const { error: heldErr } = await supabaseAdmin.from('owner_notifications').insert({
        business_id: a.businessId, user_id: (biz?.user_id as string) ?? null, subject_type: a.subjectType, subject_id: a.subjectKey, reason: a.reason, title: a.title, body: a.short, delivered: false,
      })
      if (heldErr) { out.deduped = true; return out }
      out.held_allowance = true; return out
    }

    if (prefs.push.on && !a.noPush) {
      const push = await notifyOwner({ business_id: a.businessId, subject_type: a.subjectType, subject_id: a.subjectKey, reason: a.reason, title: a.title, body: a.short, url: a.url, weight })
      if (push.status === 'deduped') { out.deduped = true; return out }
      out.channels.push = push.status
    } else {
      // Push switched off: claim the same ledger slot WITHOUT sending, so the other channels still go once.
      const { error: claimErr } = await supabaseAdmin.from('owner_notifications').insert({
        business_id: a.businessId, user_id: (biz?.user_id as string) ?? null, subject_type: a.subjectType, subject_id: a.subjectKey,
        reason: a.reason, title: a.title, body: a.short, delivered: false,
      })
      if (claimErr) { out.deduped = true; return out }
      out.channels.push = 'off'
    }

    // A one-time reply code, only for a decision the owner may approve from a text (see inbound.ts).
    let short = a.short
    if (a.approvableDecisionId && ((prefs.sms.on && prefs.sms.verified_at) || (prefs.whatsapp.on && prefs.whatsapp.verified_at))) {
      const code = newCode()
      prefs.codes = [...pruneCodes(prefs.codes, now), { h: hashCode(a.businessId, code), kind: 'decision', ref: a.approvableDecisionId, exp: new Date(now.getTime() + 24 * 3_600_000).toISOString(), ch: prefs.sms.on ? 'sms' : 'whatsapp' }]
      await savePrefs(a.businessId, prefs)
      short = short.slice(0, 220) + ' Reply YES ' + code + ' to approve or NO ' + code + ' to decline.'
      out.code = code
    }

    if (prefs.sms.on && prefs.sms.verified_at && prefs.sms.phone) {
      const r = await sendSMS(prefs.sms.phone, short.slice(0, 320), { category: 'transactional', businessId: a.businessId })
      out.channels.sms = r.ok ? 'sent' : (r.error ?? 'failed')
    }
    if (prefs.whatsapp.on && prefs.whatsapp.verified_at && prefs.whatsapp.phone) {
      const r = await sendWhatsApp(prefs.whatsapp.phone, short.slice(0, 600), { category: 'transactional', businessId: a.businessId, template: 'owner_' + a.kind })
      out.channels.whatsapp = r.status
    }
    // V12 — a text is an interruption too: it counts, and it is not listed in the brief as something they were not told.
    if (out.channels.push !== 'sent' && (out.channels.sms === 'sent' || out.channels.whatsapp === 'sent')) {
      const { error: toldErr } = await supabaseAdmin.from('owner_notifications').update({ delivered: true }).eq('business_id', a.businessId).eq('subject_type', a.subjectType).eq('subject_id', a.subjectKey).eq('reason', a.reason)
      if (toldErr) console.error('[proactive/channels] sent, but not counted:', toldErr.message)
    }
    const ownerEmail = await ownerEmailFor(a.businessId, biz?.user_id as string | undefined, biz?.email as string | undefined)
    if (prefs.email.on && ownerEmail && !(a.kind === 'approve' && (out.channels.sms === 'sent' || out.channels.whatsapp === 'sent')) && (a.kind !== 'nudge' || (!prefs.sms.on && !prefs.whatsapp.on && !prefs.push.on))) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.ariaos.site'
      const ok = await sendEmail({
        to: ownerEmail, subject: a.title, from_name: 'Aria',
        html: '<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#0a0a0a">'
          + esc(a.body).replace(/\n/g, '<br>') + '<p><a href="' + appUrl + a.url + '">' + esc(a.urlLabel ?? 'Open Aria') + '</a></p></div>',
      }, { category: 'transactional', businessId: a.businessId })
      out.channels.email = ok ? 'sent' : 'failed'
    }
    return out
  } catch (e) {
    console.error('[proactive/channels] deliver failed:', (e as Error).message)
    out.channels.push = 'error'
    return out
  }
}

/** The owner's sign-in email (Supabase-verified), else the business email. */
export async function ownerEmailFor(businessId: string, userId?: string, businessEmail?: string): Promise<string | null> {
  if (userId) {
    try {
      const { data, error: uErr } = await supabaseAdmin.auth.admin.getUserById(userId)
      if (uErr) console.error('[proactive/channels] owner user read failed:', uErr.message)
      if (data?.user?.email) return data.user.email
    } catch (e) { console.error('[proactive/channels] owner email lookup failed:', (e as Error).message) }
  }
  void businessId
  return businessEmail ?? null
}

/** Start verifying a phone for SMS or WhatsApp: a 6-digit code is sent to it (15 minutes, 5 tries). */
export async function startPhoneVerify(businessId: string, ch: 'sms' | 'whatsapp', phoneRaw: string, now = new Date()): Promise<{ ok: boolean; error?: string }> {
  const phone = normalisePhone(phoneRaw)
  if (!phone) return { ok: false, error: 'That does not look like a mobile number.' }
  const status = channelStatus()
  if (!status[ch]) return { ok: false, error: ch === 'sms' ? 'Text messages are not connected yet — connect ClickSend to turn this on.' : 'WhatsApp is not connected yet — connect a WhatsApp provider to turn this on.' }
  const prefs = await loadPrefs(businessId)
  const code = newCode(6)
  prefs.pending_verify = { ch, phone, h: hashCode(businessId, code), exp: new Date(now.getTime() + 15 * 60_000).toISOString(), tries: 0 }
  await savePrefs(businessId, prefs)
  const text = 'Your Aria code is ' + code + '. It links this number to your business so you can text Aria. It expires in 15 minutes.'
  const sent = ch === 'sms'
    ? (await sendSMS(phone, text, { category: 'transactional', businessId })).ok
    : (await sendWhatsApp(phone, text, { category: 'transactional', businessId, template: 'owner_verify' })).ok
  return sent ? { ok: true } : { ok: false, error: 'The code could not be sent. Check the number and try again.' }
}

export async function finishPhoneVerify(businessId: string, code: string, now = new Date()): Promise<{ ok: boolean; error?: string }> {
  const prefs = await loadPrefs(businessId)
  const p = prefs.pending_verify
  if (!p) return { ok: false, error: 'Start again — no code is waiting.' }
  if (new Date(p.exp).getTime() < now.getTime() || p.tries >= 5) { prefs.pending_verify = null; await savePrefs(businessId, prefs); return { ok: false, error: 'That code has expired. Send a new one.' } }
  if (hashCode(businessId, code) !== p.h) { p.tries++; await savePrefs(businessId, prefs); return { ok: false, error: 'That code is not right.' } }
  prefs[p.ch] = { on: true, phone: p.phone, verified_at: now.toISOString() }
  prefs.pending_verify = null
  await savePrefs(businessId, prefs)
  return { ok: true }
}
