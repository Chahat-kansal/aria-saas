// PARITY-9 P4 (O4, cheap — aria_share_comments is LIVE from DDL-PACK 08) — comments on a shared item.
//
// Who can write:   the owner (share_id NULL, author "Owner"), and an INVITE whose role is commenter
//                  (share_id = that invite, author = the invitee's email). A viewer — and every public
//                  link, which the table forces to viewer — gets a 403 and never even sees comments.
// Who can read:    the owner sees every comment on the item. A commenter sees the owner's comments and
//                  their OWN — never another invitee's (two accountants invited separately do not read
//                  each other).
// RULE 7: every read/write checks its error.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { checkSubject, isLive, ShareError, type ShareRow, type SubjectKind } from './shares'

type Db = typeof supabaseAdmin

export const MAX_COMMENTS_PER_SHARE = 200

export interface CommentView { id: string; author: string; body: string; created_at: string; mine: boolean; from_owner: boolean }

interface CommentRow { id: string; share_id: string | null; author_label: string; body: string; created_at: string; deleted_at: string | null }

const COLS = 'id, share_id, author_label, body, created_at, deleted_at'

export function cleanBody(raw: unknown): string {
  const b = typeof raw === 'string' ? raw.replace(/\r\n/g, '\n').trim() : ''
  if (b.length < 1) throw new ShareError(400, 'Write a comment first.')
  if (b.length > 4000) throw new ShareError(400, 'Comments can be up to 4,000 characters.')
  return b
}

function view(r: CommentRow, me: string | null): CommentView {
  return { id: r.id, author: r.share_id ? r.author_label : 'Owner', body: r.body, created_at: r.created_at, mine: r.share_id === me, from_owner: !r.share_id }
}

async function subjectComments(businessId: string, kind: SubjectKind, subjectId: string, db: Db): Promise<CommentRow[]> {
  const { data, error } = await db.from('aria_share_comments').select(COLS)
    .eq('business_id', businessId).eq('subject_kind', kind).eq('subject_id', subjectId).is('deleted_at', null)
    .order('created_at', { ascending: true }).limit(500)
  if (error) throw new ShareError(500, 'Could not read comments: ' + error.message)
  return (data ?? []) as unknown as CommentRow[]
}

/* ── owner side ───────────────────────────────────────────────────────────────────────────────── */

export async function listOwnerComments(businessId: string, kind: SubjectKind, subjectId: string, db: Db = supabaseAdmin): Promise<CommentView[]> {
  await checkSubject(businessId, kind, subjectId, db)
  return (await subjectComments(businessId, kind, subjectId, db)).map(r => view(r, null))
}

export async function addOwnerComment(businessId: string, userId: string, kind: SubjectKind, subjectId: string, body: unknown, db: Db = supabaseAdmin): Promise<CommentView> {
  const text = cleanBody(body)
  const subject = await checkSubject(businessId, kind, subjectId, db)
  const { data, error } = await db.from('aria_share_comments').insert({
    business_id: businessId, share_id: null, subject_kind: kind, subject_id: subjectId,
    version_id: kind === 'artifact' ? subject.pinVersionId : null,
    author_user_id: userId, author_label: 'Owner', body: text,
  }).select(COLS).single()
  if (error || !data) throw new ShareError(500, 'Could not save the comment: ' + (error?.message ?? 'no row returned'))
  return view(data as unknown as CommentRow, null)
}

/* ── invitee side (the share token has already been resolved to a LIVE share) ────────────────── */

export function canComment(share: Pick<ShareRow, 'mode' | 'role' | 'revoked_at' | 'expires_at'>, now: Date = new Date()): boolean {
  return isLive(share, now) && share.mode === 'invite' && share.role === 'commenter'
}

export async function listShareComments(share: ShareRow, db: Db = supabaseAdmin): Promise<CommentView[] | null> {
  if (!canComment(share)) return null
  const rows = await subjectComments(share.business_id, share.subject_kind, share.subject_id, db)
  return rows.filter(r => r.share_id === null || r.share_id === share.id).map(r => view(r, share.id))
}

export async function addShareComment(share: ShareRow, body: unknown, db: Db = supabaseAdmin): Promise<CommentView> {
  if (!canComment(share)) throw new ShareError(403, 'This link is view-only.')
  const text = cleanBody(body)
  const { count, error: cErr } = await db.from('aria_share_comments').select('id', { count: 'exact', head: true })
    .eq('business_id', share.business_id).eq('share_id', share.id)
  if (cErr) throw new ShareError(500, 'Could not count comments: ' + cErr.message)
  if ((count ?? 0) >= MAX_COMMENTS_PER_SHARE) throw new ShareError(409, 'This invite has reached its comment limit.')
  const { data, error } = await db.from('aria_share_comments').insert({
    business_id: share.business_id, share_id: share.id, subject_kind: share.subject_kind, subject_id: share.subject_id,
    version_id: share.pinned_version_id, author_user_id: null,
    author_label: (share.invitee_email ?? 'Invited guest').slice(0, 120), body: text,
  }).select(COLS).single()
  if (error || !data) throw new ShareError(500, 'Could not save the comment: ' + (error?.message ?? 'no row returned'))
  return view(data as unknown as CommentRow, share.id)
}
