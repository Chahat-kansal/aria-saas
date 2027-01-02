export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'

const BIZ_CAP = 10

/** M209 — 'unknown' (Google did not answer, or answered with no results page) is not 'below 100'. Both were null, so a blocked check read as having dropped out. */
async function checkGoogleRank(keyword: string, domain: string): Promise<number | null | 'unknown'> {
  try {
    const q = encodeURIComponent(keyword)
    const res = await fetch(`https://www.google.com/search?q=${q}&num=100`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-AU,en;q=0.9',
      },
      signal: AbortSignal.timeout(12000),
    })
    if (!res.ok) return 'unknown'
    const html = await res.text()
    const pattern = /href="\/url\?q=(https?:\/\/[^"&]+)/g
    let pos = 0
    let m: RegExpExecArray | null
    while ((m = pattern.exec(html)) !== null) {
      try {
        const resultHost = new URL(decodeURIComponent(m[1])).hostname.replace(/^www\./, '')
        const target = domain.replace(/^www\./, '')
        pos++
        if (resultHost === target || resultHost.endsWith('.' + target)) return pos
        if (pos >= 100) break
      } catch { /* skip */ }
    }
    return pos === 0 ? 'unknown' : null
  } catch { return 'unknown' }
}

export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  // Load distinct businesses with keywords
  // M209 — longest unchecked first. Sorted by shop, the first ten were the only ones ever checked.
  const { data: rows, error: rowsErr } = await supabaseAdmin
    .from('seo_keywords')
    .select('business_id')
    .order('last_checked_at', { ascending: true, nullsFirst: true })
    .limit(BIZ_CAP * 20)
  if (rowsErr) return NextResponse.json({ ok: false, error: rowsErr.message }, { status: 500 })

  const bizIds = [...new Set((rows ?? []).map((r: { business_id: string }) => r.business_id))].slice(0, BIZ_CAP)
  if (bizIds.length === 0) return NextResponse.json({ ok: true, processed: 0 })

  // Load website for each business
  const { data: bizRows } = await supabaseAdmin
    .from('businesses')
    .select('id, website')
    .in('id', bizIds)
    .not('website', 'is', null)

  const bizMap = new Map((bizRows ?? []).map((b: { id: string; website: string }) => [b.id, b.website as string]))

  let keywords_checked = 0, unknown = 0

  for (const bizId of bizIds) {
    const website = bizMap.get(bizId)
    if (!website) continue
    let domain: string
    // An address typed without https:// is still an address; it was skipped.
    try { domain = new URL(/^https?:\/\//i.test(website) ? website : 'https://' + website).hostname } catch { continue }

    const { data: keywords } = await supabaseAdmin
      .from('seo_keywords')
      .select('id, keyword, current_rank')
      .eq('business_id', bizId)

    for (const kw of keywords ?? []) {
      const newRank = await checkGoogleRank(kw.keyword, domain)
      if (newRank === 'unknown') {
        // The last place we know stays. Only the time moves, so the next run starts with somebody else.
        const { error } = await supabaseAdmin.from('seo_keywords').update({ last_checked_at: new Date().toISOString() }).eq('id', kw.id)
        if (error) console.error('[seo-keyword-check] not saved:', error.message)
        unknown++; continue
      }
      const { error: upErr } = await supabaseAdmin.from('seo_keywords').update({
        previous_rank: kw.current_rank,
        current_rank: newRank,
        last_checked_at: new Date().toISOString(),
      }).eq('id', kw.id)
      if (upErr) { console.error('[seo-keyword-check] not saved:', upErr.message); continue }

      if (newRank !== null) {
        try {
          await supabaseAdmin.from('seo_keyword_history').insert({
            keyword_id: kw.id, business_id: bizId, keyword: kw.keyword, rank: newRank,
          })
        } catch (e) { console.error('[non-fatal]', e) }
      }
      keywords_checked++
    }
  }

  return NextResponse.json({ ok: true, businesses_processed: bizIds.length, keywords_checked, unknown })
}
