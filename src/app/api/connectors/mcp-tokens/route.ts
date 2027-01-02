export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { createMcpToken, listMcpTokens, revokeMcpToken } from '@/lib/connectors/mcp-server'
import { mcpUse } from '@/lib/connectors/mcp-usage'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { oauthRedirectOrigin } from '@/lib/integrations/oauth-redirect-uri'

/**
 * PARITY-11 P4 — the owner's keys for "Use Aria from Claude / ChatGPT" (caller's own business only).
 *   GET    → { endpoint, tokens: [{ id, name, hint, created_at, last_used_at, revoked }] }
 *   POST   { name } → { token, ... } — the ONLY time the key is ever shown
 *   DELETE ?id=    → revoke
 */
const PostBody = z.object({ name: z.unknown().optional() }).passthrough()

async function _GET(_req: Request, _ctx: unknown, biz: { businessId: string }) {
  try {
    const tokens = await listMcpTokens(biz.businessId)
    // M51 — how much each key that still works is used.
    const use = await mcpUse(biz.businessId, tokens.filter(t => !t.revoked).map(t => t.id), await resolveBusinessTimezone(biz.businessId))
    return NextResponse.json({ endpoint: oauthRedirectOrigin() + '/api/public/mcp', tokens: tokens.map(t => ({ ...t, use: use[t.id] ?? null })) })
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }) }
}

async function _POST(req: Request, _ctx: unknown, biz: { businessId: string }) {
  const parsed = await validateBody(req, PostBody)
  if ('error' in parsed) return parsed.error
  try {
    const r = await createMcpToken(biz.businessId, typeof parsed.data.name === 'string' ? parsed.data.name.trim() : '')
    return NextResponse.json({ token: r.token, key: r.view, endpoint: oauthRedirectOrigin() + '/api/public/mcp' }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }) }
}

async function _DELETE(req: Request, _ctx: unknown, biz: { businessId: string }) {
  const id = new URL(req.url).searchParams.get('id') ?? ''
  if (!/^[0-9a-f]{16}$/.test(id)) return NextResponse.json({ error: 'id required' }, { status: 400 })
  try {
    const ok = await revokeMcpToken(biz.businessId, id)
    return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }) }
}

export const GET = withBusinessContext('connectors/mcp-tokens', _GET)
export const POST = withBusinessContext('connectors/mcp-tokens', _POST)
export const DELETE = withBusinessContext('connectors/mcp-tokens', _DELETE)
