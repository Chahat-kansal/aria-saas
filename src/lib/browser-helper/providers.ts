/**
 * PARITY-14+15 P3 (L1) — REMOTE BROWSER PROVIDERS, provider-agnostic and INERT until a key is set.
 *
 *   ARIA_BROWSER_PROVIDER = browserbase | steel   (optional; otherwise the first one with a key)
 *   BROWSERBASE_API_KEY (+ optional BROWSERBASE_PROJECT_ID)   ·   STEEL_API_KEY
 *
 * Read from the providers' docs on 21 Dec 2026:
 *   Browserbase — POST https://api.browserbase.com/v1/sessions (X-BB-API-Key) → { id, connectUrl };
 *                 GET /v1/sessions/{id}/debug → { debuggerFullscreenUrl, debuggerUrl, pages, wsUrl }.
 *   Steel       — POST https://api.steel.dev/v1/sessions (steel-api-key) → { id, websocketUrl, debugUrl,
 *                 sessionViewerUrl }. websocketUrl carries its own session token.
 * Ending a session is best-effort (UNVERIFIED REST paths, from the SDKs' shape): a failed end call
 * is logged, and the session still ends at its own timeout.
 *
 * The session is created with a 30-minute life so the OWNER can open the live view and finish the
 * checkout themselves after Aria has stopped.
 */
export type BrowserProviderId = 'browserbase' | 'steel'
type Env = Record<string, string | undefined>

export interface RemoteSession { provider: BrowserProviderId; id: string; connectUrl: string; liveViewUrl: string | null }

export const SESSION_SECONDS = 1800

export function resolveBrowserProvider(env: Env = process.env): BrowserProviderId | null {
  const want = (env.ARIA_BROWSER_PROVIDER ?? '').trim().toLowerCase()
  if (want === 'browserbase') return env.BROWSERBASE_API_KEY ? 'browserbase' : null
  if (want === 'steel') return env.STEEL_API_KEY ? 'steel' : null
  if (env.BROWSERBASE_API_KEY) return 'browserbase'
  if (env.STEEL_API_KEY) return 'steel'
  return null
}

export const NOT_CONNECTED = 'The supplier website helper needs a remote browser account. Connect Browserbase (BROWSERBASE_API_KEY) or Steel (STEEL_API_KEY) to turn it on.'

export async function createRemoteSession(env: Env = process.env, fetchImpl: typeof fetch = fetch): Promise<RemoteSession> {
  const p = resolveBrowserProvider(env)
  if (!p) throw new Error(NOT_CONNECTED)
  if (p === 'browserbase') {
    const key = env.BROWSERBASE_API_KEY as string
    const body: Record<string, unknown> = { keepAlive: true, timeout: SESSION_SECONDS }
    if (env.BROWSERBASE_PROJECT_ID) body.projectId = env.BROWSERBASE_PROJECT_ID
    const r = await fetchImpl('https://api.browserbase.com/v1/sessions', { method: 'POST', headers: { 'X-BB-API-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!r.ok) throw new Error('Browserbase would not start a browser (' + r.status + ')')
    const s = await r.json() as { id?: string; connectUrl?: string }
    if (!s.id || !s.connectUrl) throw new Error('Browserbase returned no session')
    let live: string | null = null
    const d = await fetchImpl('https://api.browserbase.com/v1/sessions/' + encodeURIComponent(s.id) + '/debug', { headers: { 'X-BB-API-Key': key } }).catch(() => null)
    if (d?.ok) live = ((await d.json()) as { debuggerFullscreenUrl?: string }).debuggerFullscreenUrl ?? null
    return { provider: p, id: s.id, connectUrl: s.connectUrl, liveViewUrl: live }
  }
  const key = env.STEEL_API_KEY as string
  const r = await fetchImpl('https://api.steel.dev/v1/sessions', { method: 'POST', headers: { 'steel-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ timeout: SESSION_SECONDS * 1000 }) })
  if (!r.ok) throw new Error('Steel would not start a browser (' + r.status + ')')
  const s = await r.json() as { id?: string; websocketUrl?: string; debugUrl?: string; sessionViewerUrl?: string }
  if (!s.id || !s.websocketUrl) throw new Error('Steel returned no session')
  return { provider: p, id: s.id, connectUrl: s.websocketUrl, liveViewUrl: s.debugUrl ?? s.sessionViewerUrl ?? null }
}

/** Best-effort end (used only when the run failed before the owner could take over). */
export async function endRemoteSession(s: RemoteSession, env: Env = process.env, fetchImpl: typeof fetch = fetch): Promise<void> {
  try {
    if (s.provider === 'browserbase') {
      await fetchImpl('https://api.browserbase.com/v1/sessions/' + encodeURIComponent(s.id), {
        method: 'POST', headers: { 'X-BB-API-Key': env.BROWSERBASE_API_KEY ?? '', 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'REQUEST_RELEASE', ...(env.BROWSERBASE_PROJECT_ID ? { projectId: env.BROWSERBASE_PROJECT_ID } : {}) }),
      })
    } else {
      await fetchImpl('https://api.steel.dev/v1/sessions/' + encodeURIComponent(s.id) + '/release', { method: 'POST', headers: { 'steel-api-key': env.STEEL_API_KEY ?? '' } })
    }
  } catch (e) {
    console.warn('[browser-helper] session end failed (it times out on its own):', (e as Error).message)
  }
}
