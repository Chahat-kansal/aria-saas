import { createClient as create, type SupabaseClient, type SupabaseClientOptions } from '@supabase/supabase-js'
import { laneHook } from '@/lib/db/lane-hook'
import { logRefused } from '@/lib/db/log-refused'

/**
 * MIND-1 (24 Dec 2026) — EVERY DATABASE READ IS FRESH.
 *
 * Next 14 keeps the answer to a plain GET fetch, and a Supabase select is one. In a route that only reads and never
 * touches cookies, it can go on returning the first answer for up to a year, whatever `dynamic` says: a calendar link
 * just switched off still worked, and 20 reads from one run of a scheduled job were found stored. A menu price, a
 * trading hour or a roster read that way is wrong with nothing in any log. So no server client here uses that store.
 */
export const freshFetch: typeof fetch = async (input, init) => {
  // SPEED-2 — a read made by Aria's background work waits its turn (db/slow-lane.ts). Everything else, and every write, goes straight through.
  const reading = !init?.method || init.method === 'GET' || init.method === 'HEAD'
  if (!reading) { const held = laneHook.write(String(typeof input === 'object' && 'url' in input ? input.url : input), init!); if (held) return held }
  const release = reading ? await laneHook.take() : null
  const res = await fetch(input, { ...init, cache: 'no-store' }).finally(() => release?.())
  if (!res.ok) await logRefused(input, init, res)
  // MIND-3 — a full first page of 1,000 with no page asked for is a list cut short, and nothing else says so.
  // ROWS-1 — a HEAD read only counts, so nothing is cut (the onboarding tour raised this on every visit). A read that asks for MORE than 1,000 is cut the same.
  if (init?.method !== 'HEAD' && res.headers?.get?.('content-range')?.startsWith('0-999/')) {
    const url = String(typeof input === 'object' && 'url' in input ? input.url : input)
    const asked = Number(/[?&]limit=(\d+)/.exec(url)?.[1] ?? 0)
    if (asked > 1000 || !/[?&](limit|offset)=/.test(url)) console.error('[db] a read stopped at 1,000 rows and the rest was not read:', url.split('/rest/v1/')[1]?.split('?')[0] ?? '')
  }
  return res
}

/** The same call as @supabase/supabase-js, with fresh reads. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createClient(url: string, key: string, options: SupabaseClientOptions<'public'> = {}): SupabaseClient<any, 'public', any> {
  return create(url, key, { ...options, global: { ...options.global, fetch: freshFetch } })
}
