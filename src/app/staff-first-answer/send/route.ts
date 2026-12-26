import type { NextRequest } from 'next/server'
import { FIRST_PATH, HOME_PATH, PLAIN } from '@/lib/staff/first-path'

/**
 * TEAM-8 — hands over the very first Home page (the page next to this one), as it comes, with two things a page cannot say for itself in Next:
 *   Vary: *    no browser's Cache.put accepts an answer that says it, so no worker, old or new, can keep one person's shifts. next.config headers do not do this: Next writes its own Vary over them.
 *   no Link    Next names every font of the whole site there, and on a slow line they arrive before the page's own looks.
 * If the page cannot be had, the phone is sent to the plain page, which asks for itself and says so when it cannot.
 */
export const dynamic = 'force-dynamic'
const WAIT_MS = 2_500, PASS = ['cookie', 'accept-language', 'user-agent']
export async function GET(req: NextRequest) {
  const { origin, search } = req.nextUrl, stop = new AbortController(), timer = setTimeout(() => stop.abort(), WAIT_MS)
  try {
    const headers = new Headers({ accept: 'text/html', 'accept-encoding': 'identity' }); for (const h of PASS) { const v = req.headers.get(h); if (v) headers.set(h, v) }
    const page = await fetch(origin + FIRST_PATH + search, { headers, cache: 'no-store', redirect: 'manual', signal: stop.signal })
    if (page.status !== 200 || !page.headers.get('content-type')?.startsWith('text/html')) { void page.body?.cancel(); throw new Error('answered ' + page.status) }
    return new Response(page.body, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-cache, no-store, max-age=0, must-revalidate', Vary: '*' } })
  } catch (e) {
    console.error('[first-answer] the first page could not be had, so the plain one is sent:', (e as Error).message)
    const q = new URLSearchParams(search); q.set(PLAIN, '1')
    return new Response(null, { status: 307, headers: { Location: `${HOME_PATH}?${q}`, 'Cache-Control': 'private, no-store', Vary: '*' } })
  } finally { clearTimeout(timer) }
}
