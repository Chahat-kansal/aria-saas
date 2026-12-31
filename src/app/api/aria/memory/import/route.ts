export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { candidateMemories, holdsPrivateNumber, IMPORT_MAX } from '@/lib/aria/memory/import-memories'
import { classifySensitivity } from '@/lib/aria/memory/write-gate'
import { embeddingColumns } from '@/lib/aria/memory/semantic'

/**
 * GAPS-1 (H8) — bring memory in, in two steps so nothing is kept unseen.
 *   POST { text }          → { items: [{ content, sensitive, already }], skipped_private } — saves nothing
 *   POST { keep: [text] }  → { saved, already } — exactly the lines the owner ticked
 */
const Body = z.object({ text: z.string().max(200_000).optional(), keep: z.array(z.string()).max(IMPORT_MAX).optional() }).passthrough()
const norm = (s: string) => s.toLowerCase().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').slice(0, 120)

async function _POST(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const b = await validateBody(req, Body)
  if ('error' in b) return b.error
  const { data, error } = await allRows(supabaseAdmin.from('aria_business_memory').select('content').eq('business_id', bid).eq('is_active', true).is('deleted_at', null).order('id'))
  if (error) { console.error('[memory/import] read failed:', error.message); return NextResponse.json({ error: 'Your current memory could not be read, so nothing was imported.' }, { status: 500 }) }
  const have = new Set((data ?? []).map(r => norm(String((r as { content: string }).content))))

  if (b.data.keep) {
    const all = [...new Set(b.data.keep.map(s => s.trim().slice(0, 500)))].filter(s => s.length >= 5 && !holdsPrivateNumber(s))
    const fresh = all.filter(s => !have.has(norm(s)))
    if (fresh.length === 0) return NextResponse.json({ ok: true, saved: 0, already: all.length })
    const rows = await Promise.all(fresh.map(async content => ({
      business_id: bid, kind: 'fact', content, source_type: 'manual', confidence: 1, importance: 6, is_active: true,
      sensitivity: classifySensitivity(content), ...(await embeddingColumns(content, bid)),
    })))
    // Rows with and without an embedding are sent separately: one insert must name the same columns throughout.
    for (const part of [rows.filter(r => 'embedding' in r), rows.filter(r => !('embedding' in r))]) {
      if (part.length === 0) continue
      const { error: insErr } = await supabaseAdmin.from('aria_business_memory').insert(part)
      if (insErr) { console.error('[memory/import] insert failed:', insErr.message); return NextResponse.json({ error: 'Not everything was saved. Check the list below and try the rest again.' }, { status: 500 }) }
    }
    return NextResponse.json({ ok: true, saved: fresh.length, already: all.length - fresh.length })
  }

  const found = candidateMemories(b.data.text ?? '')
  const safe = found.filter(s => !holdsPrivateNumber(s))
  if (safe.length === 0) return NextResponse.json({ error: found.length ? 'Those lines hold account, card or ID numbers, which Aria doesn’t keep.' : 'No separate facts were found. Paste one per line.' }, { status: 422 })
  return NextResponse.json({ items: safe.map(content => ({ content, sensitive: classifySensitivity(content) === 'sensitive', already: have.has(norm(content)) })), skipped_private: found.length - safe.length })
}
export const POST = withBusinessContext('aria/memory/import', _POST)
