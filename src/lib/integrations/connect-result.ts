/**
 * FIX-IMPORT-RESULT-1 (20 Dec 2026) — /pos/import showed "✓ Shopfront_setup_needed connected
 * successfully" because it treated ANY `?connected=` value as a success. The Shopfront connect route
 * sends `connected=shopfront_setup_needed` when its OAuth app is not configured, i.e. nothing was
 * connected. Only a plain provider name is a success; a `*_setup_needed` value is an honest
 * "not available yet"; anything else is shown as unknown, never as success.
 */
export type ConnectResult =
  | { kind: 'none' }
  | { kind: 'success'; label: string }
  | { kind: 'setup_needed'; label: string }
  | { kind: 'unknown' }

const PROVIDER_RE = /^[a-z][a-z0-9-]{1,30}$/

function labelOf(slug: string): string {
  const s = slug.replace(/[_-]+/g, ' ').trim()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function readConnectResult(value: string | null | undefined): ConnectResult {
  if (!value) return { kind: 'none' }
  const v = value.trim().toLowerCase()
  const setup = /^([a-z][a-z0-9-]{1,30})_setup_needed$/.exec(v)
  if (setup) return { kind: 'setup_needed', label: labelOf(setup[1]) }
  if (PROVIDER_RE.test(v)) return { kind: 'success', label: labelOf(v) }
  return { kind: 'unknown' }
}
