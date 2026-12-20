// PARITY-9 — what a shared link actually shows. The ONLY function that turns a share into content.
//
// Leak rule: a viewer gets the one item and nothing else. Each builder below selects named columns
// and returns a closed DTO — no business name, no ids beyond what the page needs, no other rows:
//   artifact     — title, kind, date, and the HTML of the version that was current when it was shared
//                  (pinned_version_id). A later edit does not leak into an old link.
//   conversation — the visible thread AS IT WAS when shared: only messages stamped at or before the
//                  share's created_at, superseded branches dropped (renderPathWithVersions), role +
//                  text only (no provenance, downloads, pending actions or private-chat rows).
//   goal         — the goal's own fields.
// The subject is re-checked on every view: a chat deleted or made private, a goal archived or an
// artifact deleted after sharing is "not available", not served from a stale copy.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { renderPathWithVersions, type ThreadMessage } from '@/lib/aria/conversation-branch'
import { stripDeliverableSentinels } from '@/lib/aria/turn-outputs'
import { downloadArtifactFile } from '@/lib/artifacts/store'
import { resolveShare, type ShareRow } from './shares'

type Db = typeof supabaseAdmin

export type SharedView =
  | { kind: 'artifact'; title: string; created_at: string; html: string | null; interactive: boolean; version_no: number | null }
  | { kind: 'conversation'; title: string; as_of: string; messages: { role: 'user' | 'assistant'; text: string }[] }
  | { kind: 'goal'; title: string; instructions: string | null; target_metric: string | null; target_value: number | null; target_unit: string | null; period_start: string | null; period_end: string | null; status: string }

/** The messages a shared chat shows. Pure — exported for the leak tests. */
export function sharedMessages(raw: unknown, sharedAt: string, cap = 200): { role: 'user' | 'assistant'; text: string }[] {
  const cut = new Date(sharedAt).getTime()
  const live = renderPathWithVersions((Array.isArray(raw) ? raw : []) as ThreadMessage[])
  const out: { role: 'user' | 'assistant'; text: string }[] = []
  for (const m of live) {
    if (m.role !== 'user' && m.role !== 'assistant') continue
    if (!m.ts || !(new Date(m.ts).getTime() <= cut)) continue
    const text = stripDeliverableSentinels(typeof m.content === 'string' ? m.content : '')
    if (!text) continue
    out.push({ role: m.role, text: text.slice(0, 20_000) })
  }
  return out.slice(-cap)
}

export interface ViewDeps { download?: typeof downloadArtifactFile }

export async function buildSharedView(share: ShareRow, db: Db = supabaseAdmin, deps: ViewDeps = {}): Promise<SharedView | null> {
  const bid = share.business_id
  if (share.subject_kind === 'artifact') {
    const { data, error } = await db.from('aria_task_outputs').select('id, title, output_kind, status, current_version_id, render_html, created_at')
      .eq('id', share.subject_id).eq('business_id', bid).limit(1).maybeSingle()
    if (error) throw new Error('Could not read the shared document: ' + error.message)
    const head = data as { title: string | null; output_kind: string; status: string; current_version_id: string | null; render_html: string | null; created_at: string } | null
    if (!head) return null
    let html: string | null = null
    let versionNo: number | null = null
    if (share.pinned_version_id) {
      const { data: v, error: vErr } = await db.from('aria_artifact_versions').select('id, version_no')
        .eq('id', share.pinned_version_id).eq('business_id', bid).eq('artifact_id', share.subject_id).limit(1).maybeSingle()
      if (vErr) throw new Error('Could not read the shared version: ' + vErr.message)
      if (!v) return null
      versionNo = (v as { version_no: number }).version_no
      if (share.pinned_version_id === head.current_version_id) html = head.render_html
      else {
        const buf = await (deps.download ?? downloadArtifactFile)(bid, share.subject_id, versionNo, 'artifact.html', db)
        html = buf ? buf.toString('utf8') : null
      }
    } else {
      html = head.render_html
    }
    return { kind: 'artifact', title: head.title || 'Document', created_at: head.created_at, html, interactive: head.output_kind === 'mini_app', version_no: versionNo }
  }
  if (share.subject_kind === 'conversation') {
    const { data, error } = await db.from('aria_conversations').select('id, title, messages, is_incognito, deleted_at')
      .eq('id', share.subject_id).eq('business_id', bid).limit(1).maybeSingle()
    if (error) throw new Error('Could not read the shared chat: ' + error.message)
    const c = data as { title: string | null; messages: unknown; is_incognito: boolean | null; deleted_at: string | null } | null
    if (!c || c.deleted_at || c.is_incognito) return null
    return { kind: 'conversation', title: c.title || 'Chat with Aria', as_of: share.created_at, messages: sharedMessages(c.messages, share.created_at) }
  }
  if (share.subject_kind === 'goal') {
    const { data, error } = await db.from('aria_goals').select('id, title, instructions, target_metric, target_value, target_unit, period_start, period_end, status, archived_at')
      .eq('id', share.subject_id).eq('business_id', bid).limit(1).maybeSingle()
    if (error) throw new Error('Could not read the shared goal: ' + error.message)
    const g = data as { title: string; instructions: string | null; target_metric: string | null; target_value: number | string | null; target_unit: string | null; period_start: string | null; period_end: string | null; status: string; archived_at: string | null } | null
    if (!g || g.archived_at) return null
    return {
      kind: 'goal', title: g.title, instructions: g.instructions, target_metric: g.target_metric,
      target_value: g.target_value == null ? null : Number(g.target_value), target_unit: g.target_unit,
      period_start: g.period_start, period_end: g.period_end, status: g.status,
    }
  }
  return null
}

/** The shared page's metadata: never indexed, never followed, no referrer (the token is in the URL). */
export const SHARED_PAGE_METADATA = {
  title: 'Shared from Aria',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: 'no-referrer' as const,
}

/**
 * The page's whole data path: a live share and its view, or Next's notFound() (a real HTTP 404) for
 * every unknown / revoked / expired / no-longer-shareable case. Read fresh on every request.
 */
export async function loadSharedPage(token: unknown, notFound: () => never, db: Db = supabaseAdmin): Promise<{ share: ShareRow; view: SharedView }> {
  const share = await resolveShare(token, db, new Date(), { touch: true })
  if (!share) notFound()
  const view = await buildSharedView(share, db)
  if (!view) notFound()
  return { share, view }
}
