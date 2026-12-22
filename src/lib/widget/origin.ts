/**
 * EXTERNAL-1 — which websites may run a business's chat widget. The chat bubble lives on the business's own
 * site and talks to ours, so the browser needs our explicit permission (CORS). The answer is per widget:
 * the address the owner entered, plus the website saved on the business, plus our own site for the preview.
 * Never '*', and never "contains": 'mysite.com' used to let 'mysite.com.evil.io' through.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { publicOrigin } from '@/lib/public/site-url'
import { domainList } from './domains'

export { domainList, normaliseDomain } from './domains'

export function originAllowed(origin: string | null | undefined, domains: string[]): boolean {
  let u: URL
  try { u = new URL(origin ?? '') } catch { return false }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false
  if (u.origin === publicOrigin()) return true
  const host = u.hostname.toLowerCase()
  return domains.some(d => host === d || host.endsWith('.' + d))
}

export type WidgetGate = { ok: boolean; cors: Record<string, string> }

/**
 * `ok` + the headers to send. A request with no Origin does not come from a web page: it is refused when the
 * owner named an address (as before), otherwise left to the token check. Our own phone line calls that way.
 */
export function widgetGate(origin: string | null, domains: string[], ownerNamedOne: boolean, methods: string): WidgetGate {
  const base = { Vary: 'Origin', 'Cache-Control': 'no-store' }
  if (!origin) return { ok: !ownerNamedOne, cors: base }
  if (!originAllowed(origin, domains)) return { ok: false, cors: base }
  return { ok: true, cors: { ...base, 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': methods, 'Access-Control-Allow-Headers': 'Content-Type, x-widget-key', 'Access-Control-Max-Age': '600' } }
}

/** The business's website is only read when the widget has no address of its own that covers this origin. */
export async function gateFor(config: { business_id: string; allowed_domain?: string | null }, origin: string | null, methods: string): Promise<WidgetGate & { domains: string[] }> {
  let domains = domainList(config.allowed_domain)
  if (!origin || originAllowed(origin, domains)) return { ...widgetGate(origin, domains, domains.length > 0, methods), domains }
  const { data, error } = await supabaseAdmin.from('businesses').select('website').eq('id', config.business_id).limit(1).maybeSingle()
  if (error) console.error('[widget] website read failed:', error.message)
  domains = domainList(config.allowed_domain, (data as { website?: string | null } | null)?.website)
  return { ...widgetGate(origin, domains, domains.length > 0, methods), domains }
}

/** Preflight: the browser asks before it posts. The token is in the address, so the answer is per widget too. */
export async function widgetPreflight(token: string | null, origin: string | null, methods: string): Promise<Response> {
  if (!token) return new Response(null, { status: 403, headers: { Vary: 'Origin' } })
  const { data, error } = await supabaseAdmin.from('widget_configs').select('business_id, allowed_domain').eq('chat_token', token).eq('enabled', true).limit(1).maybeSingle()
  if (error) console.error('[widget] preflight read failed:', error.message)
  const gate = data ? await gateFor(data as { business_id: string; allowed_domain: string | null }, origin, methods) : null
  return new Response(null, { status: gate?.ok ? 204 : 403, headers: gate?.cors ?? { Vary: 'Origin' } })
}
