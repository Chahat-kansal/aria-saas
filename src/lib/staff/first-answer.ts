/**
 * TEAM-8 — what the server puts in the very first Home page: this person's own Home, through the same identity check and the same function as /api/staff/portal/home.
 * null = nothing is put in it, and the page asks for itself as it always has: no login, a login switched off or signed out everywhere, a failed or a slow read.
 * Server only.
 */
import { resolvePortalIdentity } from './portal'
import { loadHome, type HomeData } from './portal-home'

type Cookie = { name: string; value: string }
/** The sign-in client renews a login this close to its end, or past it. */
const RENEWS_MS = 100_000
/**
 * Is there a login that can be read without renewing it? A page cannot store a renewed login: the phone would be left holding a used-up one, and be signed out. So a login near its end
 * is left to the page's own code. This only decides whether to look; who they are is decided by resolvePortalIdentity.
 */
export function canRead(cookies: Cookie[], now = Date.now()): boolean {
  const own = cookies.filter(c => /^sb-.+-auth-token(\.\d+)?$/.test(c.name)).sort((a, b) => Number(a.name.split('.').pop()) - Number(b.name.split('.').pop()) || 0)
  if (!own.length) return false
  try {
    const all = own.map(c => c.value).join(''), text = all.startsWith('base64-') ? Buffer.from(all.slice(7), 'base64url').toString('utf8') : decodeURIComponent(all)
    const until = Number((JSON.parse(text) as { expires_at?: unknown }).expires_at)
    return Number.isFinite(until) && until * 1000 - now > RENEWS_MS
  } catch { return false }
}
/** Longer than this and the page's own code asks instead: nobody waits on a slow database with nothing to press. */
export const FIRST_WAIT_MS = 3_000
export async function firstAnswer(cookies: Cookie[], waitMs = FIRST_WAIT_MS): Promise<HomeData | null> {
  if (!canRead(cookies)) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  const read = (async () => { const me = await resolvePortalIdentity(); return me ? await loadHome(me) : null })()
  try { return await Promise.race([read, new Promise<null>(r => { timer = setTimeout(() => r(null), waitMs) })]) } catch (e) {
    console.error('[first-answer] Home was not put in the page, so the page asks for itself:', (e as Error).message); return null
  } finally { clearTimeout(timer); read.catch(() => undefined) }
}
