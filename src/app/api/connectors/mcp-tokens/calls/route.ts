export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { ARIA_MCP_TOOLS, listMcpTokens } from '@/lib/connectors/mcp-server'
import { recentMcpCalls } from '@/lib/connectors/mcp-usage'
import { oauthRedirectOrigin } from '@/lib/integrations/oauth-redirect-uri'

// M51 — GET ?key=<key id> → the last 50 calls, for the developer page. The caller's own business only. No key and no value is in it.
async function _GET(req: Request, _ctx: unknown, biz: { businessId: string }) {
  const q = validateQuery(req, z.object({ key: z.string().regex(/^[0-9a-f]{16}$/).optional() }))
  if ('error' in q) return q.error
  const key = q.data.key ?? null
  try {
    const [calls, keys] = await Promise.all([recentMcpCalls(biz.businessId, key), listMcpTokens(biz.businessId)])
    return NextResponse.json({
      endpoint: oauthRedirectOrigin() + '/api/public/mcp', calls, keys: keys.map(k => ({ id: k.id, name: k.name, hint: k.hint, revoked: k.revoked })),
      tools: ARIA_MCP_TOOLS.map(t => ({ name: t.name, title: t.title, description: t.description, takes: Object.keys(t.inputSchema.properties), needs: 'required' in t.inputSchema ? [...t.inputSchema.required] : [] })),
    })
  } catch (e) { console.error('[mcp] developer page:', (e as Error).message); return NextResponse.json({ error: 'The calls could not be read just now. Try again.' }, { status: 503 }) }
}
export const GET = withBusinessContext('connectors/mcp-tokens/calls', _GET)
