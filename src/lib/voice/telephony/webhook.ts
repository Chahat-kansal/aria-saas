import type { WebhookInput } from './types'

/**
 * VOICE-1 PHASE 4 — read a carrier webhook into what signature verification needs.
 *
 * The signed URL is the one the carrier called. Behind Vercel `req.url` is that public URL; if the
 * app's canonical origin (NEXT_PUBLIC_APP_URL) differs, both candidates are offered and either may
 * verify — the signature still has to match one exactly.
 */
export async function readWebhook(req: Request): Promise<{ inputs: WebhookInput[]; params: Record<string, string> }> {
  const params: Record<string, string> = {}
  if (req.method === 'POST') {
    const text = await req.text()
    new URLSearchParams(text).forEach((v, k) => { params[k] = v })
  }
  const urls = new Set<string>([req.url])
  const canon = process.env.NEXT_PUBLIC_APP_URL
  if (canon) {
    try {
      const u = new URL(req.url)
      urls.add(new URL(u.pathname + u.search, canon).toString())
    } catch { /* bad canon env: req.url alone */ }
  }
  const method = req.method === 'GET' ? 'GET' : 'POST'
  return { params, inputs: [...urls].map(url => ({ method, url, params, headers: req.headers })) }
}

/** The public origin to build callback URLs from (the carrier must be able to reach it). */
export function publicOrigin(req: Request): string {
  const canon = process.env.NEXT_PUBLIC_APP_URL
  if (canon) { try { return new URL(canon).origin } catch { /* fall through */ } }
  return new URL(req.url).origin
}

export const xmlResponse = (xml: string, status = 200) =>
  new Response(xml, { status, headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' } })
