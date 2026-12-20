export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { authenticateMcpToken, handleMcpMessage } from '@/lib/connectors/mcp-server'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

const RpcMessage = z.object({ jsonrpc: z.unknown().optional(), id: z.unknown().optional(), method: z.unknown().optional(), params: z.unknown().optional() }).passthrough()
const RpcBody = z.union([RpcMessage, z.array(RpcMessage).max(20)])

/**
 * PARITY-11 P4 — Aria's MCP endpoint (Streamable HTTP, JSON responses). Add it to Claude / ChatGPT /
 * any MCP client as a custom connector with the URL https://<site>/api/public/mcp and the header
 * `Authorization: Bearer aria_mcp_…` (a key the owner made in Settings › Connections).
 *
 * Under /api/public/ so the middleware's per-IP limit applies; a second, per-key limit (60/min) is
 * enforced here, fail-closed. No session cookie is read: the key alone decides the business, and the
 * tools are read-only except propose_action, which only creates a proposal.
 */
export async function POST(req: Request) {
  const auth = req.headers.get('authorization') ?? ''
  const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : null
  let who
  try { who = await authenticateMcpToken(token) } catch (e) {
    console.error('[mcp] auth lookup failed:', (e as Error).message)
    return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Server error' } }, { status: 500 })
  }
  if (!who) return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Invalid or revoked Aria key' } }, { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="aria-mcp"' } })

  const rl = await rateLimit('mcp:' + who.tokenId, 60, 60, { failClosed: true })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)

  // WALL 11 — the body has a schema: one JSON-RPC message or a batch of them (house rule: passthrough).
  const parsed = await validateBody(req, RpcBody)
  if ('error' in parsed) return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 })
  const body: unknown = parsed.data
  const msgs = Array.isArray(body) ? body.slice(0, 20) : [body]
  const out: Record<string, unknown>[] = []
  for (const m of msgs) {
    const r = await handleMcpMessage(who.businessId, who.tokenId, (m ?? {}) as never)
    if (r) out.push(r)
  }
  if (out.length === 0) return new NextResponse(null, { status: 202 })
  return NextResponse.json(Array.isArray(body) ? out : out[0])
}

/** No server-initiated stream is offered. */
export async function GET() {
  return NextResponse.json({ error: 'Use POST (MCP Streamable HTTP, JSON responses).' }, { status: 405, headers: { Allow: 'POST' } })
}
