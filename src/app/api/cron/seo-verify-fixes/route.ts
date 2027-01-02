export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { readPage } from '@/lib/seo/crawler'
import { fixState } from '@/lib/seo/audit'

const MAX_ISSUES = 30

// M209 — this had its own ten checks with their own names for things. What it had no check for it called fixed, and a page that was
// down counted as fixed too. The page is now read and judged by the code that found the problem (lib/seo/audit.ts fixState).
export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const { data: issues, error } = await supabaseAdmin
    .from('seo_issues')
    .select('id, page_url, issue_type, detail')
    .eq('state', 'applied')
    .lte('applied_at', cutoff)
    .order('applied_at', { ascending: true })
    .limit(MAX_ISSUES)
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })

  if (!issues || issues.length === 0) {
    return NextResponse.json({ ok: true, checked: 0, verified: 0, still_present: 0 })
  }

  // Fetch each unique URL once
  const pageCache = new Map<string, Awaited<ReturnType<typeof readPage>>>()
  let verified = 0
  let still_present = 0, unknown = 0
  const today = new Date().toISOString().slice(0, 10)

  for (const issue of issues) {
    const url = issue.page_url as string
    if (!pageCache.has(url)) {
      pageCache.set(url, await readPage(url))
    }
    const page = pageCache.get(url)!
    const state = fixState(issue.issue_type as string, page)
    if (state === 'unknown') { unknown++; continue } // it stays "applied", and the next full crawl may settle it

    if (state === 'fixed') {
      const { error: upErr } = await supabaseAdmin.from('seo_issues')
        .update({ state: 'verified', verified_at: new Date().toISOString() })
        .eq('id', issue.id)
      if (upErr) { console.error('[seo-verify-fixes] not saved:', upErr.message); continue }
      verified++
    } else {
      const note = `\n[Re-crawl ${today}: issue still detected — check your deployment.]`
      const { error: upErr } = await supabaseAdmin.from('seo_issues')
        .update({ state: 'unverified', detail: ((issue.detail as string | null) ?? '') + note })
        .eq('id', issue.id)
      if (upErr) { console.error('[seo-verify-fixes] not saved:', upErr.message); continue }
      still_present++
    }
  }

  return NextResponse.json({ ok: true, checked: issues.length, verified, still_present, unknown })
}
