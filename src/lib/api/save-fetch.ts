// PHONE-PASS P3 — `fetch` for a button that saves, sends or deletes.
// About 270 buttons in the dashboard sent their write and never looked at the answer: when the server refused it
// (or the phone dropped off the wifi) the button simply did nothing, which reads as a dead button.
// Same arguments and same Response as fetch, so the caller is unchanged. The difference: a refusal is shown to the
// owner as a toast with the server's own reason, and a dropped connection comes back as a failed Response instead
// of throwing, so a "Saving…" label is always cleared.
// A page that shows its own inline error should keep plain fetch, or the owner reads the same thing twice.
import { API_ERROR_EVENT } from './client'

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

export async function saveFetch(url: string | URL, init?: RequestInit): Promise<Response> {
  const tell = (message: string) => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(API_ERROR_EVENT, { detail: { message } }))
  }
  let res: Response
  try { res = await fetch(url, init) } catch (e) {
    if ((e as { name?: string } | null)?.name === 'AbortError') throw e
    tell(LOST)
    return new Response(JSON.stringify({ error: LOST }), { status: 503, headers: { 'Content-Type': 'application/json' } })
  }
  if (!res.ok) {
    const body = await res.clone().json().catch(() => null) as { error?: unknown } | null
    tell(refusalText(res.status, body?.error))
  } else if (/json/.test(res.headers?.get?.('content-type') ?? '')) {
    // Part of it saved. The server names what did not (lib/db/saved.ts), and the owner should hear it.
    const body = await res.clone().json().catch(() => null) as { not_saved?: unknown } | null
    if (Array.isArray(body?.not_saved) && body.not_saved.length) tell('Saved, except for: ' + body.not_saved.slice(0, 5).map(String).join(', ') + '. Please check these.')
  }
  return res
}
