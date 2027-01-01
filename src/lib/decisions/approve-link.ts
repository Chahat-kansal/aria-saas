/**
 * M188 — one signed link for one decision. Off until the owner turns it on in Rules & alerts.
 *
 *   · The token travels after a # in the address, so it is never sent to a server by opening the page: a link preview, a mail scanner or a log sees /approve and nothing else.
 *   · Opening it changes nothing. Only a press on the page does, and it is checked again then.
 *   · It is signed over what the owner was told (title, words, amount). If any of that changes, the link stops working. It runs out after LINK_HOURS.
 *   · Once only: a yes takes the decision out of waiting, and the database lets one answer do that.
 *   · needsSignIn(): money, pay, bank details and anything Aria carries out itself are never answered here.
 */
import { createHash, timingSafeEqual } from 'crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { hmacOf } from '@/lib/pos/manager-token'
import { loadPrefs } from '@/lib/aria/proactive/channels'
import { onYes } from '@/lib/aria/approvals'
import { answerDecision } from './answer'
import { needsSignIn } from './link-rule'

export const LINK_HOURS = 2
const COLS = 'id, business_id, status, domain, kind, action_type, title, description, amount_cents, requires_stepup, expires_at, action_data, created_at'
type Row = Record<string, unknown>
const told = (r: Row) => createHash('sha256').update(JSON.stringify([r.title ?? null, r.description ?? null, r.amount_cents ?? null, r.kind ?? null, r.domain ?? null, r.action_data ?? null])).digest('hex')
const sign = (r: Row, exp: number) => Buffer.from(hmacOf('approve-link', [r.id, r.business_id, exp, told(r)].join('|')), 'hex')

export function makeApproveToken(row: Row, now = new Date()): string {
  const exp = Math.floor(now.getTime() / 1000) + LINK_HOURS * 3600, head = Buffer.alloc(20)
  Buffer.from(String(row.id).replace(/-/g, ''), 'hex').copy(head); head.writeUInt32BE(exp, 16)
  return Buffer.concat([head, sign(row, exp)]).toString('base64url')
}

export type Look =
  | { state: 'waiting'; shop: string; title: string; detail: string | null; amount_cents: number | null; lines: string[]; on_yes: string }
  | { state: 'over' | 'answered' | 'sign_in' }
type Found = { state: 'over' | 'answered' | 'sign_in' } | { state: 'waiting'; row: Row; biz: { user_id: string; name: string } }

async function find(token: string, now: Date): Promise<Found> {
  const over = { state: 'over' } as const, raw = Buffer.from(token, 'base64url')
  if (raw.length !== 52 || raw.toString('base64url') !== token) return over
  const hex = raw.subarray(0, 16).toString('hex'), exp = raw.readUInt32BE(16), id = hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
  if (exp * 1000 < now.getTime()) return over
  const { data, error } = await supabaseAdmin.from('aria_autopilot_actions').select(COLS).eq('id', id).maybeSingle()
  if (error) throw new Error('decision not read: ' + error.message)
  const row = data as Row | null; if (!row) return over
  if (!timingSafeEqual(raw.subarray(20), sign(row, exp))) return over
  const bid = String(row.business_id)
  if (!(await loadPrefs(bid)).approve_links.on) return over // turned off since: links already sent stop too
  if (row.status !== 'pending') return { state: 'answered' }
  if (row.expires_at && Date.parse(String(row.expires_at)) < now.getTime()) return over
  if (needsSignIn(row)) return { state: 'sign_in' }
  const { data: biz, error: e } = await supabaseAdmin.from('businesses').select('user_id, name').eq('id', bid).maybeSingle()
  if (e) throw new Error('business not read: ' + e.message)
  return biz?.user_id ? { state: 'waiting', row, biz: biz as { user_id: string; name: string } } : over
}

/** What the page shows. Changes nothing. */
export async function lookAt(token: string, now = new Date()): Promise<Look> {
  const f = await find(token, now); if (f.state !== 'waiting') return f
  const d = (f.row.action_data ?? {}) as { rows?: unknown; diff?: { before?: string; after?: string } }
  const lines = [...(Array.isArray(d.rows) ? d.rows.slice(0, 40).map(r => Object.values((r ?? {}) as Row).filter(v => typeof v === 'string' || typeof v === 'number').join(', ')) : []), ...(d.diff?.after ? [`${d.diff.before ?? 'Not set'} becomes ${d.diff.after}`] : [])].filter(Boolean)
  return { state: 'waiting', shop: f.biz.name, title: String(f.row.title), detail: (f.row.description as string | null) ?? null, amount_cents: typeof f.row.amount_cents === 'number' ? f.row.amount_cents : null, lines, on_yes: onYes(f.row.kind) }
}

/** The press. */
export async function approveFrom(token: string, now = new Date()): Promise<'approved' | 'over' | 'answered' | 'sign_in'> {
  const f = await find(token, now); if (f.state !== 'waiting') return f.state
  return (await answerDecision({ businessId: String(f.row.business_id), userId: f.biz.user_id, row: f.row, yes: true, note: 'from a link', now })) ? 'approved' : 'answered'
}
