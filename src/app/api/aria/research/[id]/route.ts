export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext } from '@/lib/api/with-error-capture'

/**
 * PARITY-RESEARCH P3 — one research task, for the progress card in Ask.
 *   GET   → { status, steps, progress_step, output_id, error_message, question }
 *   PATCH { action: 'cancel' } → flips a queued/running task to 'cancelled'. The engine re-reads the
 *         status before every step and stops; whatever it had found is saved as a partial document.
 * Scoped to the caller's own business: another business's task id reads as not found.
 */
type Params = { params: Promise<{ id: string }> }

// WALL 11 — the body has a schema (house rule: passthrough).
const PatchBody = z.object({ action: z.unknown().optional() }).passthrough()

async function load(id: string, businessId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { row: null, error: null }
  const { data, error } = await supabaseAdmin.from('aria_user_tasks')
    .select('id, status, steps, progress_step, output_id, error_message, task_prompt, spec, created_at, completed_at')
    .eq('id', id).eq('business_id', businessId).maybeSingle()
  return { row: data && (data.spec as { kind?: string } | null)?.kind === 'research' ? data : null, error }
}

async function _GET(_req: Request, ctx: Params, biz: { businessId: string }) {
  const { id } = await ctx.params
  const { row, error } = await load(id, biz.businessId)
  if (error) return NextResponse.json({ error: 'Could not read the research task' }, { status: 500 })
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({
    id: row.id, status: row.status, steps: row.steps ?? [], progress_step: row.progress_step ?? 0,
    output_id: row.output_id ?? null, error_message: row.error_message ?? null, question: row.task_prompt,
    created_at: row.created_at, completed_at: row.completed_at ?? null,
  })
}

async function _PATCH(req: Request, ctx: Params, biz: { businessId: string }) {
  const { id } = await ctx.params
  const parsed = await validateBody(req, PatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  if (body.action !== 'cancel') return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  const { row, error } = await load(id, biz.businessId)
  if (error) return NextResponse.json({ error: 'Could not read the research task' }, { status: 500 })
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data, error: upErr } = await supabaseAdmin.from('aria_user_tasks')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', id).eq('business_id', biz.businessId).in('status', ['queued', 'running']).select('id')
  if (upErr) return NextResponse.json({ error: 'Could not cancel: ' + upErr.message }, { status: 500 })
  if ((data ?? []).length === 0) return NextResponse.json({ ok: false, status: row.status, error: 'It had already finished.' }, { status: 409 })
  return NextResponse.json({ ok: true, status: 'cancelled' })
}

export const GET = withBusinessContext('aria/research/[id]', _GET)
export const PATCH = withBusinessContext('aria/research/[id]', _PATCH)
