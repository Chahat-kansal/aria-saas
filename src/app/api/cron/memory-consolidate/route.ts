export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { sameMemory } from '@/lib/aria/memory/fade'

type Memory = {
  id: string
  business_id: string
  kind: string
  content: string
  importance: number
  created_at: string
  source_type: string | null
  owner_edited_at: string | null
}

// Simple word-overlap score between two strings (0–1)
function wordOverlap(a: string, b: string): number {
  const setA = new Set(a.toLowerCase().split(/\s+/).filter(w => w.length > 3))
  const setB = new Set(b.toLowerCase().split(/\s+/).filter(w => w.length > 3))
  if (setA.size === 0 || setB.size === 0) return 0
  let overlap = 0
  for (const w of setA) { if (setB.has(w)) overlap++ }
  return overlap / Math.max(setA.size, setB.size)
}

export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  const cronLogId = crypto.randomUUID()
  await supabaseAdmin.from('cron_logs').insert({
    id: cronLogId,
    job_name: 'memory-consolidate',
    status: 'running',
    started_at: new Date().toISOString(),
  })

  // expired and deleted stay in the answer, and are always 0 now.
  const expired = 0, deleted = 0
  let merged = 0, boosted = 0
  const errors: string[] = []

  try {
    // Fetch all active businesses that have memories
    const { data: bizIds, error: bizErr } = await allRows(supabaseAdmin
      .from('aria_business_memory')
      .select('business_id')
      .eq('is_active', true)
      .is('deleted_at', null).order('id'))
    if (bizErr) throw new Error('memories not read: ' + bizErr.message)

    const uniqueBizIds = [...new Set((bizIds ?? []).map((r: { business_id: string }) => r.business_id))]

    const lastRun = new Date(Date.now() - 7 * 86400000).toISOString()

    for (const bid of uniqueBizIds) {
      try {
        const { data: memories, error: readErr } = await supabaseAdmin
          .from('aria_business_memory')
          .select('id, business_id, kind, content, importance, created_at, source_type, owner_edited_at')
          .eq('business_id', bid)
          .eq('is_active', true)
          .is('deleted_at', null)

        if (readErr) { errors.push(bid + ': ' + readErr.message.slice(0, 100)); continue }
        if (!memories?.length) continue
        const mems = memories as Memory[]

        // ── Step 1 (M35): nothing expires here any more ──
        // This step deleted every memory under importance 6 after 30 days: it asked whether one had been used twice, and nothing ever counted uses.
        // Age is now a lower weight when Aria recalls (lib/aria/memory/fade.ts), and the owner is asked "Still true?". Only the owner forgets.

        // ── Step 2: two rows that say the same thing become one ──
        // The other is kept and marked as replaced, not deleted. The owner's own words win, then the more important, then the newer.
        const kept: Memory[] = []
        const rank = (m: Memory) => (m.source_type === 'manual' || m.source_type === 'owner_stated' || m.owner_edited_at ? 100 : 0) + m.importance
        for (const m of [...mems].sort((a, b) => rank(b) - rank(a) || (a.created_at < b.created_at ? 1 : -1))) {
          const twin = kept.find(k => sameMemory(k, m))
          if (!twin) { kept.push(m); continue }
          const { error: twinErr } = await supabaseAdmin.from('aria_business_memory').update({ is_active: false, superseded_by: twin.id }).eq('id', m.id).eq('business_id', bid)
          if (twinErr) errors.push(bid + ': ' + twinErr.message.slice(0, 100)); else merged++
        }

        // ── Step 3: Boost memories tied to acted-on outcomes ──
        const { data: outcomes } = await supabaseAdmin
          .from('aria_outcomes')
          .select('recommendation_detail')
          .eq('business_id', bid)
          .eq('acted_on', true)
          .not('recommendation_detail', 'is', null)
          .gte('acted_on_at', lastRun) // one week, as often as this runs: thirty days would raise the same memory four times for one thing

        if (outcomes && outcomes.length > 0) {
          const outcomeTexts = (outcomes as Array<{ recommendation_detail: string | null }>)
            .map(o => o.recommendation_detail ?? '')
            .filter(Boolean)

          for (const m of kept) {
            const shouldBoost = outcomeTexts.some(ot => wordOverlap(m.content, ot) >= 0.5)
            if (shouldBoost && m.importance < 10) {
              await supabaseAdmin.from('aria_business_memory')
                .update({ importance: Math.min(10, m.importance + 1) })
                .eq('id', m.id)
              boosted++
            }
          }
        }
      } catch (e) {
        errors.push(bid + ': ' + (e as Error).message.slice(0, 100))
      }
    }

    await supabaseAdmin.from('cron_logs').update({
      status: errors.length > 0 ? 'failed' : 'completed',
      finished_at: new Date().toISOString(),
      businesses_processed: uniqueBizIds.length,
      errors: { expired, deleted, merged, boosted, ...(errors.length > 0 ? { items: errors } : {}) },
    }).eq('id', cronLogId)

    return NextResponse.json({ ok: true, businesses: uniqueBizIds.length, expired, deleted, merged, boosted, errors: errors.length })
  } catch (e) {
    const msg = (e as Error).message
    await supabaseAdmin.from('cron_logs').update({
      status: 'failed',
      finished_at: new Date().toISOString(),
      errors: { message: msg },
    }).eq('id', cronLogId)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
