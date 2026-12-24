import { supabaseAdmin } from '@/lib/supabase-admin'

/** MIND-4 — how long a dashboard brief is shown again before a load may pay for a new one. */
export const BRIEF_REUSE_HOURS = 6

/** The page built by this business's newest council brief, when it is recent. Null means: make one. Caller has checked ownership. */
export async function recentBriefPage(businessId: string, now = Date.now()): Promise<Record<string, unknown> | null> {
  const { data, error } = await supabaseAdmin.from('council_runs').select('confidence_map, created_at')
    .eq('business_id', businessId).eq('mode', 'briefing').gte('created_at', new Date(now - BRIEF_REUSE_HOURS * 3600_000).toISOString())
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (error) { console.error('[briefing] last brief read failed:', error.message); return null }
  const page = (data?.confidence_map as { run_meta?: { page?: unknown } } | null)?.run_meta?.page
  return page && typeof page === 'object' && typeof (page as { briefing?: unknown }).briefing === 'string' ? page as Record<string, unknown> : null
}
