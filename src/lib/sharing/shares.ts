// PARITY-9 (O1–O3, O5, O6, G4) — sharing a chat, an artifact or a goal. PRIVATE BY DEFAULT.
//
// Nothing is shared unless a row exists in aria_shares (live, DDL-PACK 08), and a row is only ever
// written here, from the signed-in owner's own Share action. Every share expires (the table caps it at
// 90 days), revocation is a timestamp read on EVERY request (so it works immediately — no cache), and
// the token is shown once and stored only as its SHA-256.
//
// Two modes, both view-scoped to ONE item:
//   link   — anyone holding the link can VIEW (the table forces role = viewer, no email).
//   invite — a named person (email, sent by Resend) as VIEWER or COMMENTER. 'editor' exists in the
//            table's CHECK but is not offered: an outsider triggering paid AI edits inside the
//            business is an authorisation decision this sprint does not make (PARKED, see run log).
//
// RULE 7: every read/write checks its error; a failed write is never reported as a share.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { isUuid } from '@/lib/sandbox/config'
import { hashShareToken, isShareTokenShape, newShareToken } from './tokens'

type Db = typeof supabaseAdmin

export const SUBJECT_KINDS = ['artifact', 'conversation', 'goal'] as const
export type SubjectKind = (typeof SUBJECT_KINDS)[number]
export type ShareMode = 'link' | 'invite'
export type ShareRole = 'viewer' | 'commenter'
export const EXPIRY_DAYS = [1, 7, 30, 90] as const
/** A subject can carry at most this many live shares — a runaway loop cannot mint thousands. */
export const MAX_LIVE_SHARES_PER_SUBJECT = 25

export function isSubjectKind(v: unknown): v is SubjectKind {
  return typeof v === 'string' && (SUBJECT_KINDS as readonly string[]).includes(v)
}

export function isEmail(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)
}

export class ShareError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export interface ShareRow {
  id: string; business_id: string; subject_kind: SubjectKind; subject_id: string; pinned_version_id: string | null
  mode: ShareMode; role: 'viewer' | 'commenter' | 'editor'; invitee_email: string | null; created_by: string
  created_at: string; expires_at: string; accepted_at: string | null; revoked_at: string | null
  last_accessed_at: string | null; access_count: number
}

const SHARE_COLS = 'id, business_id, subject_kind, subject_id, pinned_version_id, mode, role, invitee_email, created_by, created_at, expires_at, accepted_at, revoked_at, last_accessed_at, access_count'

/**
 * The subject must be THIS business's, and shareable:
 *   conversation — not deleted, not a private (incognito) chat;
 *   goal         — not archived;
 *   artifact     — finished (a 'generating' head has nothing to show yet).
 * Returns what the share should pin (the artifact's current version), or throws 404/409.
 */
export async function checkSubject(businessId: string, kind: SubjectKind, subjectId: string, db: Db = supabaseAdmin): Promise<{ title: string; pinVersionId: string | null }> {
  if (!isUuid(subjectId)) throw new ShareError(404, 'Not found')
  if (kind === 'artifact') {
    const { data, error } = await db.from('aria_task_outputs').select('id, title, status, current_version_id')
      .eq('id', subjectId).eq('business_id', businessId).limit(1).maybeSingle()
    if (error) throw new ShareError(500, 'Could not read the document: ' + error.message)
    if (!data) throw new ShareError(404, 'Not found')
    const row = data as { title: string | null; status: string; current_version_id: string | null }
    if (row.status === 'generating') throw new ShareError(409, 'This document is still being made — share it once it is ready.')
    return { title: row.title || 'Document', pinVersionId: row.current_version_id ?? null }
  }
  if (kind === 'conversation') {
    const { data, error } = await db.from('aria_conversations').select('id, title, is_incognito, deleted_at')
      .eq('id', subjectId).eq('business_id', businessId).limit(1).maybeSingle()
    if (error) throw new ShareError(500, 'Could not read the chat: ' + error.message)
    const row = data as { title: string | null; is_incognito: boolean | null; deleted_at: string | null } | null
    if (!row || row.deleted_at) throw new ShareError(404, 'Not found')
    if (row.is_incognito) throw new ShareError(409, 'Private chats cannot be shared.')
    return { title: row.title || 'Chat with Aria', pinVersionId: null }
  }
  const { data, error } = await db.from('aria_goals').select('id, title, archived_at')
    .eq('id', subjectId).eq('business_id', businessId).limit(1).maybeSingle()
  if (error) throw new ShareError(500, 'Could not read the goal: ' + error.message)
  const row = data as { title: string; archived_at: string | null } | null
  if (!row || row.archived_at) throw new ShareError(404, 'Not found')
  return { title: row.title, pinVersionId: null }
}

export interface CreateShareInput {
  businessId: string; userId: string; kind: SubjectKind; subjectId: string
  mode: ShareMode; role?: string | null; email?: string | null; expiresDays?: number | null
}

/** Create one share. Returns the row and the RAW token — the only time the token exists in clear. */
export async function createShare(p: CreateShareInput, db: Db = supabaseAdmin, now: Date = new Date()): Promise<{ share: ShareRow; token: string; title: string }> {
  if (!isSubjectKind(p.kind)) throw new ShareError(400, 'Unknown item type')
  if (p.mode !== 'link' && p.mode !== 'invite') throw new ShareError(400, 'mode must be link or invite')
  if (p.mode === 'invite' && p.role != null && p.role !== 'viewer' && p.role !== 'commenter') {
    throw new ShareError(400, 'Editing by invitees is not available yet — invite as a viewer or commenter.')
  }
  const role: ShareRole = p.mode === 'invite' && p.role === 'commenter' ? 'commenter' : 'viewer'
  let email: string | null = null
  if (p.mode === 'invite') {
    email = (p.email ?? '').trim().toLowerCase()
    if (!isEmail(email)) throw new ShareError(400, 'A valid email address is needed to invite someone.')
  }
  const days = (EXPIRY_DAYS as readonly number[]).includes(Number(p.expiresDays)) ? Number(p.expiresDays) : 30

  const subject = await checkSubject(p.businessId, p.kind, p.subjectId, db)

  const { count, error: cErr } = await db.from('aria_shares').select('id', { count: 'exact', head: true })
    .eq('business_id', p.businessId).eq('subject_kind', p.kind).eq('subject_id', p.subjectId)
    .is('revoked_at', null).gt('expires_at', now.toISOString())
  if (cErr) throw new ShareError(500, 'Could not count existing shares: ' + cErr.message)
  if ((count ?? 0) >= MAX_LIVE_SHARES_PER_SUBJECT) throw new ShareError(409, 'This item already has ' + MAX_LIVE_SHARES_PER_SUBJECT + ' live shares. Revoke one first.')

  const token = newShareToken()
  // One minute inside the table's 90-day cap: expires_at is computed here, created_at by the database.
  const expires = new Date(now.getTime() + days * 86_400_000 - 60_000).toISOString()
  const { data, error } = await db.from('aria_shares').insert({
    business_id: p.businessId, subject_kind: p.kind, subject_id: p.subjectId,
    pinned_version_id: p.kind === 'artifact' ? subject.pinVersionId : null,
    mode: p.mode, role, token_sha256: hashShareToken(token), invitee_email: email,
    created_by: p.userId, expires_at: expires,
  }).select(SHARE_COLS).single()
  if (error || !data) throw new ShareError(500, 'Could not create the share: ' + (error?.message ?? 'no row returned'))
  return { share: data as unknown as ShareRow, token, title: subject.title }
}

/** The owner's view of who an item is shared with (live and past), newest first. Never returns tokens. */
export async function listShares(businessId: string, kind: SubjectKind, subjectId: string, db: Db = supabaseAdmin): Promise<ShareRow[]> {
  if (!isUuid(subjectId)) return []
  const { data, error } = await db.from('aria_shares').select(SHARE_COLS)
    .eq('business_id', businessId).eq('subject_kind', kind).eq('subject_id', subjectId)
    .order('created_at', { ascending: false }).limit(50)
  if (error) throw new ShareError(500, 'Could not read shares: ' + error.message)
  return (data ?? []) as unknown as ShareRow[]
}

/** Revoke. Scoped to the business, so another business's share id is a 404. Idempotent. */
export async function revokeShare(businessId: string, userId: string, shareId: string, db: Db = supabaseAdmin, now: Date = new Date()): Promise<ShareRow> {
  if (!isUuid(shareId)) throw new ShareError(404, 'Not found')
  const { data: cur, error: rErr } = await db.from('aria_shares').select(SHARE_COLS)
    .eq('id', shareId).eq('business_id', businessId).limit(1).maybeSingle()
  if (rErr) throw new ShareError(500, 'Could not read the share: ' + rErr.message)
  if (!cur) throw new ShareError(404, 'Not found')
  if ((cur as { revoked_at: string | null }).revoked_at) return cur as unknown as ShareRow
  const { data, error } = await db.from('aria_shares').update({ revoked_at: now.toISOString(), revoked_by: userId })
    .eq('id', shareId).eq('business_id', businessId).select(SHARE_COLS).single()
  if (error || !data) throw new ShareError(500, 'Could not revoke the share: ' + (error?.message ?? 'no row returned'))
  return data as unknown as ShareRow
}

export function isLive(s: Pick<ShareRow, 'revoked_at' | 'expires_at'>, now: Date = new Date()): boolean {
  return !s.revoked_at && new Date(s.expires_at).getTime() > now.getTime()
}

/**
 * The public side: token → the live share, or null. null covers every failure an outsider may see
 * (bad shape, unknown, revoked, expired) — the page shows one "not available" state, a 404.
 * A database ERROR is thrown, not reported as "not found" (RULE 7).
 */
export async function resolveShare(token: unknown, db: Db = supabaseAdmin, now: Date = new Date(), opts: { touch?: boolean } = {}): Promise<ShareRow | null> {
  if (!isShareTokenShape(token)) return null
  const { data, error } = await db.from('aria_shares').select(SHARE_COLS)
    .eq('token_sha256', hashShareToken(token)).limit(1).maybeSingle()
  if (error) throw new Error('Could not read the share: ' + error.message)
  const s = data as unknown as ShareRow | null
  if (!s || !isLive(s, now)) return null
  if (opts.touch) {
    const patch: Record<string, unknown> = { last_accessed_at: now.toISOString(), access_count: (s.access_count ?? 0) + 1 }
    if (s.mode === 'invite' && !s.accepted_at) patch.accepted_at = now.toISOString()
    const { error: tErr } = await db.from('aria_shares').update(patch).eq('id', s.id).is('revoked_at', null)
    // Access counting is bookkeeping: a failure is logged loudly but never blocks the viewer.
    if (tErr) console.error('[sharing] access count not recorded for share ' + s.id + ':', tErr.message)
  }
  return s
}

/** What the owner's panel sees for one share. Never the token or its hash. */
export function publicShare(s: ShareRow, now: Date = new Date()) {
  return {
    id: s.id, mode: s.mode, role: s.role, invitee_email: s.invitee_email, created_at: s.created_at,
    expires_at: s.expires_at, revoked_at: s.revoked_at, accepted_at: s.accepted_at,
    last_accessed_at: s.last_accessed_at, access_count: s.access_count, live: isLive(s, now),
  }
}

/** The link the owner copies. Built from the configured app URL, never from the request's Host header. */
export function shareUrl(token: string): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_URL ?? 'https://www.ariaos.site').replace(/\/+$/, '')
  return base + '/share/v/' + token
}
