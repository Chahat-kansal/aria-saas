// PHONE-PASS P3 — `fetch` for a button that saves, sends or deletes.
// About 270 buttons in the dashboard sent their write and never looked at the answer: when the server refused it
// (or the phone dropped off the wifi) the button simply did nothing, which reads as a dead button.
// Same arguments and same Response as fetch, so the caller is unchanged. The difference: a refusal is shown to the
// owner as a toast with the server's own reason, and a dropped connection comes back as a failed Response instead
// of throwing, so a "Saving…" label is always cleared.
// M23 — a yes from the server also tells every screen that shows data to read it again (lib/query/changed.ts).
// A page that shows its own inline error passes `inline: true`: no toast, and the page still sees the refusal.
// `alone: true` is for the few that change nothing any screen shows (a brief closed for today, a thumbs-up): nobody is told.
import { API_ERROR_EVENT } from './client'
import { dataChanged } from '@/lib/query/changed'

export const UNDO_EVENT = 'aria:undo'
const LOST = 'That did not go through: the connection dropped. Check your internet and try again.'

/** The sentence an owner sees. A server message is used only when it reads like one, never a raw database error. */
export function refusalText(status: number, serverError: unknown): string {
  if (status === 401) return 'You have been signed out, so that was not saved. Sign in and try again.'
  const said = typeof serverError === 'string' ? serverError.trim() : ''
  const technical = /violates|constraint|column|relation|schema cache|syntax|undefined|null value|JSON|_/.test(said)
  if (said && !technical && said.length <= 220 && status !== 500) return 'That was not saved: ' + said
  if (status === 403) return 'That was not saved: your login is not allowed to change it.'
  if (status === 404 && !said) return 'That was not saved: this button is not connected to anything yet.'
  if (status === 429) return 'That was not saved: too many tries at once. Wait a minute and try again.'
  return 'That was not saved. Please try again. If it keeps happening, contact support.'
}

export async function saveFetch(url: string | URL, options?: RequestInit & { inline?: boolean; alone?: boolean }): Promise<Response> {
  const { inline = false, alone = false, ...init } = options ?? {}
  const tell = (message: string, signIn = false) => {
    if (!inline && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(API_ERROR_EVENT, { detail: { message, signIn } }))
  }
  let res: Response
  try { res = await fetch(url, options ? init : undefined) } catch (e) {
    if ((e as { name?: string } | null)?.name === 'AbortError') throw e
    tell(LOST)
    return new Response(JSON.stringify({ error: LOST }), { status: 503, headers: { 'Content-Type': 'application/json' } })
  }
  if (!res.ok) {
    const body = await res.clone().json().catch(() => null) as { error?: unknown } | null
    tell(refusalText(res.status, body?.error), res.status === 401)
    return res
  }
  if (/json/.test(res.headers?.get?.('content-type') ?? '')) {
    // Part of it saved. The server names what did not (lib/db/saved.ts), and the owner should hear it.
    const body = await res.clone().json().catch(() => null) as { not_saved?: unknown; undo_id?: unknown; undo_what?: unknown; undo_for?: unknown } | null
    // M90 — the server wrote down how to put this back. UndoBar offers it, and the same change stays in Aria's list for the hour.
    if (typeof body?.undo_id === 'string' && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(UNDO_EVENT, { detail: { id: body.undo_id, what: String(body.undo_what ?? ''), for: body.undo_for } }))
    if (Array.isArray(body?.not_saved) && body.not_saved.length) tell('Saved, except for: ' + body.not_saved.slice(0, 5).map(String).join(', ') + '. Please check these.')
  }
  if (!alone && (init.method ?? 'GET').toUpperCase() !== 'GET') await dataChanged()
  return res
}
