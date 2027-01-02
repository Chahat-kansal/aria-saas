export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { managerBid } from '@/lib/access/manager-bid'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zNumeric, validateQuery } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { freshness, related, toCheck, type FadingMemory } from '@/lib/aria/memory/fade'
import { correctIntoRule } from '@/lib/aria/house-rules'
import { originsOf } from '@/lib/aria/rule-origin'
import { embeddingColumns } from '@/lib/aria/memory/semantic'
import { classifySensitivity } from '@/lib/aria/memory/write-gate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional(), reason: z.string().optional() }).passthrough()

// M21 — a memory the owner adds by hand. The handler keeps its own 'content too short' and its own defaults.
const AddMemoryBody = z.object({
  content: z.string().nullish(),
  kind: z.string().nullish(),
  topic: z.string().nullish(),
  importance: zNumeric.nullish(),
}).passthrough()


async function _GET(_req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bid = await managerBid(user.id)
  if (!bid) return NextResponse.json({ error: 'No active business' }, { status: 400 })

  // PARITY-FEAT-1 P4 — additive fields: sensitivity, owner_edited_at, goal_id, source_conversation_id,
  // and whether it has an embedding (meaning-recall). `paused` is a SEPARATE list (additive) so every
  // existing consumer of `memories` keeps exactly the rows it had.
  const COLS = 'id,kind,content,topic,importance,confidence,source_type,created_at,last_referenced_at,reference_count,sensitivity,owner_edited_at,goal_id,source_conversation_id,embedding_model'
  const [{ data: memories, error: mErr }, { data: paused, error: pErr }] = await Promise.all([
    supabaseAdmin
      .from('aria_business_memory')
      .select(COLS)
      .eq('business_id', bid)
      .eq('is_active', true)
      .is('deleted_at', null)
      .order('importance', { ascending: false })
      .order('created_at', { ascending: false }),
    // Paused by the owner = inactive, not deleted, not superseded (superseded rows are history).
    supabaseAdmin
      .from('aria_business_memory')
      .select(COLS)
      .eq('business_id', bid)
      .eq('is_active', false)
      .is('deleted_at', null)
      .is('superseded_by', null)
      // FEEDBACK-LEARN-1 P2 — a house rule Aria SUGGESTED from repeated 👎s is inactive too, but it was
      // never the owner's to pause: it is listed by /api/aria/memory/proposals with Confirm / Not now,
      // and kept out of "paused" so a Resume tap cannot activate it without the confirm path.
      .or('kind.neq.house_rule,source_type.neq.signal')
      .order('created_at', { ascending: false })
      .limit(200),
  ])
  // A failed read keeps this route's existing 200 + [] answer (status unchanged — the root app is an
  // installable PWA, so an old cached page may be reading it; RULE 20 consumer test), and now ALSO
  // says it failed (`read_error`, additive) so the memory page can show "could not be read", not "none".
  if (mErr) console.error('[memory/get] read failed:', mErr.message)
  if (pErr) console.error('[memory/get] paused read failed:', pErr.message)

  // M35 — the few worth asking about, and which memories are about the same thing. Worked out here; nothing is stored or removed.
  const list = (memories ?? []) as Array<FadingMemory & { id: string }>, now = Date.now()
  // S1-2 — where each house rule came from. Extra: the list is complete without it.
  // S8a — and every other memory.
  const rules = ((memories ?? []) as Array<{ id: string }>).map(m => m.id)
  const origins = rules.length ? await originsOf(bid, rules, user.id).catch((e: Error) => { console.error('[memory/get]', e.message); return {} }) : {}
  return NextResponse.json({ origins, check: toCheck(list, now).map(m => m.id), related: related(list.slice(0, 400)), quiet: list.filter(m => freshness(m, now) <= 0.5).map(m => m.id), memories: memories ?? [], paused: pErr ? null : (paused ?? []), ...(mErr ? { read_error: true } : {}) })
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })
  const reason = searchParams.get('reason') ?? 'owner_deleted'

  const { data: mem } = await supabaseAdmin.from('aria_business_memory').select('business_id').eq('id', id).maybeSingle()
  if (!mem) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: biz } = await supabaseAdmin.from('businesses').select('user_id').eq('id', mem.business_id).maybeSingle()
  if (!biz || (biz as Record<string, unknown>).user_id !== user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // PARITY-FEAT-1 P4 — RULE 7: the error used to be discarded, so a failed "Forget" answered ok.
  const { error: delErr } = await supabaseAdmin.from('aria_business_memory').update({
    deleted_at: new Date().toISOString(),
    deleted_reason: reason.slice(0, 200),
    is_active: false,
  }).eq('id', id).eq('business_id', mem.business_id)
  if (delErr) {
    console.error('[memory/delete] failed:', delErr.message)
    return NextResponse.json({ error: 'Aria could not forget that. Try again.' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bid = await managerBid(user.id)
  if (!bid) return NextResponse.json({ error: 'No active business' }, { status: 400 })

  const parsed = await validateBody(req, AddMemoryBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data

  const content = typeof body.content === 'string' ? body.content.trim() : ''
  if (content.length < 5) return NextResponse.json({ error: 'content too short' }, { status: 422 })

  const VALID_KINDS = ['preference', 'fact', 'tried', 'decision', 'concern', 'goal']
  const VALID_TOPICS = ['pricing', 'staff', 'inventory', 'marketing', 'customers', 'suppliers', 'hours', 'expansion', 'compliance', 'cashflow', null]

  const kind = VALID_KINDS.includes(body.kind as string) ? (body.kind as string) : 'fact'
  const topic = VALID_TOPICS.includes(body.topic as string | null) ? (body.topic as string | null) : null
  const importance = Math.max(1, Math.min(10, Math.round(Number(body.importance) || 7)))

  const { error } = await supabaseAdmin.from('aria_business_memory').insert({
    business_id: bid,
    kind,
    content: content.slice(0, 500),
    topic,
    source_type: 'manual',
    source_id: null,
    confidence: 1.0,
    importance,
    // PARITY-FEAT-1 P4 — the owner typed it, so it is theirs to keep: classified, never refused.
    sensitivity: classifySensitivity(content),
    ...(await embeddingColumns(content.slice(0, 500), bid)),
  })

  if (error) {
    console.error('[memory/post] insert failed:', error.message)
    return NextResponse.json({ error: 'Failed to save' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}

/**
 * PARITY-FEAT-1 P4 (H3–H6) — THE OWNER EDITS WHAT ARIA REMEMBERS.
 *   PATCH { id, content?, kind?, topic?, paused?: boolean, sensitivity?: 'normal'|'sensitive' }
 *     content  → rewritten in the owner's words; owner_edited_at stamped; the embedding is
 *                recomputed for the new words, or CLEARED (both columns) when it cannot be — a stale
 *                vector would recall the old meaning.
 *     paused   → true: Aria stops using it (inactive) without forgetting it; false: back in use.
 *                Only the owner's own pause is undone — superseded history is never revived.
 *     sensitivity → the owner's call overrides the classifier.
 */
const EditBody = z.object({
  id: z.string(),
  content: z.string().optional(),
  kind: z.string().optional(),
  topic: z.string().nullable().optional(),
  paused: z.boolean().optional(),
  /** S8a — what the owner wrote in its place is a rule from now on. */
  as_rule: z.literal(true).optional(),
  /** M35 — the owner says it still holds: its age starts again. */
  still_true: z.literal(true).optional(),
  sensitivity: z.enum(['normal', 'sensitive']).optional(),
}).passthrough()
const EDIT_KINDS = ['preference', 'fact', 'tried', 'decision', 'concern', 'goal', 'pattern', 'house_rule']

async function _PATCH(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, EditBody)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  const { data: mem, error: rErr } = await supabaseAdmin
    .from('aria_business_memory')
    .select('id, is_active, superseded_by, deleted_at, kind, source_type')
    .eq('id', b.id).eq('business_id', bid).is('deleted_at', null)
    .maybeSingle()
  if (rErr) return NextResponse.json({ error: 'That memory could not be read, so nothing changed.' }, { status: 500 })
  if (!mem) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const row = mem as { is_active: boolean; superseded_by: string | null; kind?: string; source_type?: string }
  // FEEDBACK-LEARN-1 P2 — an inactive house rule Aria suggested is a PROPOSAL: it becomes a rule only
  // through the owner's confirm (/api/aria/memory/proposals), never by editing or "resuming" it here.
  if (!row.is_active && row.kind === 'house_rule' && row.source_type === 'signal') {
    return NextResponse.json({ error: 'That is a suggestion — confirm it or say not now.' }, { status: 409 })
  }

  if (b.as_rule) {
    const words = (b.content ?? '').trim()
    if (words.length < 5) return NextResponse.json({ error: 'A rule needs a few words.' }, { status: 422 })
    const r = await correctIntoRule({ businessId: bid, memoryId: b.id, content: words })
    if (!r.ok) { console.error('[memory/patch] not made a rule:', r.error); return NextResponse.json({ error: 'The rule was not saved. Try again.' }, { status: 500 }) }
    return NextResponse.json({ ok: true, memory: { id: r.id, kind: 'house_rule', content: words.slice(0, 500) } })
  }

  const patch: Record<string, unknown> = {}
  if (typeof b.content === 'string') {
    const content = b.content.trim()
    if (content.length < 5) return NextResponse.json({ error: 'A memory needs a few words.' }, { status: 422 })
    if (content.length > 500) return NextResponse.json({ error: 'Keep a memory under 500 characters.' }, { status: 422 })
    patch.content = content
    patch.owner_edited_at = new Date().toISOString()
    const emb = await embeddingColumns(content, bid)
    patch.embedding = emb.embedding ?? null
    patch.embedding_model = emb.embedding_model ?? null
  }
  if (typeof b.kind === 'string') {
    if (!EDIT_KINDS.includes(b.kind)) return NextResponse.json({ error: 'Unknown kind of memory.' }, { status: 422 })
    patch.kind = b.kind
    patch.owner_edited_at = new Date().toISOString()
  }
  if (b.topic !== undefined) { patch.topic = b.topic ? b.topic.slice(0, 60) : null; patch.owner_edited_at = new Date().toISOString() }
  if (b.sensitivity) { patch.sensitivity = b.sensitivity; patch.owner_edited_at = new Date().toISOString() }
  if (b.still_true) patch.owner_edited_at = new Date().toISOString()
  if (typeof b.paused === 'boolean') {
    if (!b.paused && row.superseded_by) return NextResponse.json({ error: 'That memory was replaced by a newer one; it can’t be resumed.' }, { status: 409 })
    patch.is_active = !b.paused
  }
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'nothing to change' }, { status: 400 })

  const { data, error } = await supabaseAdmin
    .from('aria_business_memory')
    .update(patch)
    .eq('id', b.id).eq('business_id', bid).is('deleted_at', null)
    .select('id, kind, content, topic, importance, is_active, sensitivity, owner_edited_at, embedding_model')
    .maybeSingle()
  if (error) {
    console.error('[memory/patch] failed:', error.message)
    return NextResponse.json({ error: 'Your change was not saved. Try again.' }, { status: 500 })
  }
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ ok: true, memory: data })
}

export const GET    = withErrorCapture('aria/memory', _GET)
export const POST   = withErrorCapture('aria/memory', _POST)
export const DELETE = withErrorCapture('aria/memory', _DELETE)
export const PATCH  = withBusinessContext('aria/memory', _PATCH)
