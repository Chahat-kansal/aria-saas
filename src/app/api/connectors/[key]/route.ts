export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { randomBytes } from 'crypto'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { signOAuthState } from '@/lib/integrations/signed-oauth-state'
import { connectorByKey, missingEnv, type ConnectorTool } from '@/lib/connectors/catalog'
import { buildAuthorizeUrl } from '@/lib/connectors/oauth'
import { clampMode, isPermissionMode } from '@/lib/connectors/permissions'
import { disconnect, getConnection, patchConnectionConfig, saveConnection } from '@/lib/connectors/vault'
import { listCustomMcpTools, toolPrint, type McpToolInfo } from '@/lib/connectors/mcp-client'
import { changedOf, MAX_TOOL_CAP, validToolCap } from '@/lib/connectors/tool-guard'
import { customToolsOf } from '@/lib/connectors/custom-tools'

/**
 * PARITY-11 P1 — one connector, for the caller's OWN business (session-derived; never a body id):
 *   POST   { action: 'connect' }                          → { url } to send the browser to (OAuth)
 *   POST   { action: 'connect', url, label?, token? }     → custom MCP: checks the URL, lists its tools, saves
 *   PATCH  { tool, mode, integration_key? }               → per-tool permission (a write is capped at "ask")
 *   DELETE ?integration_key=                              → disconnect: Vault secrets deleted, row → revoked
 * Responses never contain a credential. A custom server's key goes straight into Vault.
 */
type Params = { params: Promise<{ key: string }> }
type Biz = { businessId: string; userId: string }

const PostBody = z.object({ action: z.unknown().optional(), url: z.unknown().optional(), label: z.unknown().optional(), token: z.unknown().optional() }).passthrough()
const PatchBody = z.object({ tool: z.unknown().optional(), mode: z.unknown().optional(), integration_key: z.unknown().optional(), daily_cap: z.unknown().optional(), accept: z.unknown().optional() }).passthrough()

async function _POST(req: Request, ctx: Params, biz: Biz) {
  const { key } = await ctx.params
  const def = connectorByKey(key)
  if (!def) return NextResponse.json({ error: 'Unknown connector' }, { status: 404 })
  const parsed = await validateBody(req, PostBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  if (body.action !== 'connect') return NextResponse.json({ error: 'Unknown action' }, { status: 400 })

  if (def.connect.kind === 'partner') return NextResponse.json({ error: def.connect.note, state: 'partner_only' }, { status: 409 })
  if (def.connect.kind === 'existing') return NextResponse.json({ error: `${def.name} is connected from Integrations.`, href: def.connect.href }, { status: 409 })

  if (def.connect.kind === 'oauth') {
    const missing = missingEnv(def)
    if (missing.length > 0) return NextResponse.json({ error: `${def.name} needs setup before it can connect.`, state: 'needs_setup' }, { status: 409 })
    const state = signOAuthState(biz.businessId, biz.userId, 'connector:' + def.key)
    return NextResponse.json({ url: buildAuthorizeUrl(def, state) })
  }

  // custom MCP
  const url = typeof body.url === 'string' ? body.url.trim() : ''
  const label = (typeof body.label === 'string' && body.label.trim() ? body.label.trim() : '').slice(0, 60)
  const token = typeof body.token === 'string' && body.token.trim() ? body.token.trim() : null
  if (!url) return NextResponse.json({ error: 'Enter the server URL.' }, { status: 400 })
  let tools
  try { tools = await listCustomMcpTools(url, token) } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 })
  }
  const slug = randomBytes(5).toString('hex')
  const integrationKey = 'mcp_custom_' + slug
  const host = new URL(url).hostname
  try {
    await saveConnection(biz.businessId, integrationKey, {
      tokens: { access_token: token ?? '', refresh_token: null, expires_at: null, scope: null },
      account: { id: null, name: label || host },
      config: { url, label: label || host, tools, trust: 'external_unverified' },
    })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
  return NextResponse.json({ ok: true, integration_key: integrationKey, tools: tools.map(t => ({ name: t.name, read_only: t.read_only })) })
}

async function _PATCH(req: Request, ctx: Params, biz: Biz) {
  const { key } = await ctx.params
  const def = connectorByKey(key)
  if (!def) return NextResponse.json({ error: 'Unknown connector' }, { status: 404 })
  const parsed = await validateBody(req, PatchBody)
  if ('error' in parsed) return parsed.error
  const { tool: toolName, mode } = parsed.data
  const { daily_cap: cap, accept } = parsed.data
  if (typeof toolName !== 'string' || (!isPermissionMode(mode) && cap === undefined && accept === undefined)) return NextResponse.json({ error: 'tool and mode (always | ask | never) are required' }, { status: 400 })
  const integrationKey = def.connect.kind === 'custom_mcp' ? String(parsed.data.integration_key ?? '') : def.integrationKey
  if (def.connect.kind === 'custom_mcp' && !/^mcp_custom_[a-z0-9]{1,24}$/.test(integrationKey)) return NextResponse.json({ error: 'integration_key required' }, { status: 400 })
  const conn = await getConnection(biz.businessId, integrationKey)
  if (!conn) return NextResponse.json({ error: 'Connect it first.' }, { status: 404 })
  const tools: ConnectorTool[] = def.connect.kind === 'custom_mcp' ? customToolsOf(conn) : def.tools
  const tool = tools.find(t => t.name === toolName)
  if (!tool) return NextResponse.json({ error: 'Unknown tool' }, { status: 404 })
  // M49 — how often a day Aria may use it. Null takes the limit off.
  if (cap !== undefined) {
    if (cap !== null && !validToolCap(cap)) return NextResponse.json({ error: 'A daily limit is a whole number from 1 to ' + MAX_TOOL_CAP + '.' }, { status: 400 })
    const caps = { ...((conn.config?.tool_caps as Record<string, number> | undefined) ?? {}) }
    if (cap === null) delete caps[tool.name]; else caps[tool.name] = cap as number
    try { await patchConnectionConfig(biz.businessId, integrationKey, { tool_caps: caps }) } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }) }
    return NextResponse.json({ ok: true, tool: tool.name, daily_cap: cap })
  }
  // M49 — the owner looked at the new definition and takes it. `accept` is the definition they were shown: if it changed again since, they look again.
  if (accept !== undefined) {
    const changed = { ...changedOf(conn.config) }, was = changed[tool.label]
    if (!was?.now) return NextResponse.json({ error: was ? 'This tool is no longer on that server.' : 'Nothing to look at.' }, { status: 409 })
    if (toolPrint(was.now) !== accept) return NextResponse.json({ error: 'It has changed again. Have another look.' }, { status: 409 })
    delete changed[tool.label]
    const perms = { ...((conn.config?.tool_permissions as Record<string, string> | undefined) ?? {}) }
    delete perms[tool.name] // a new tool starts again at "Ask each time"
    const kept = ((conn.config?.tools as McpToolInfo[] | undefined) ?? []).map(t => (t.name === tool.label ? was.now! : t))
    try { await patchConnectionConfig(biz.businessId, integrationKey, { tools: kept, changed_tools: changed, tool_permissions: perms }) } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }) }
    return NextResponse.json({ ok: true, tool: tool.name })
  }
  if (!isPermissionMode(mode)) return NextResponse.json({ error: 'mode required' }, { status: 400 })
  const stored = clampMode(tool, mode)
  const perms = { ...((conn.config?.tool_permissions as Record<string, string> | undefined) ?? {}), [tool.name]: stored }
  try { await patchConnectionConfig(biz.businessId, integrationKey, { tool_permissions: perms }) } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
  return NextResponse.json({ ok: true, tool: tool.name, mode: stored, ...(stored !== mode ? { note: 'Anything that sends or changes something always asks you first.' } : {}) })
}

async function _DELETE(req: Request, ctx: Params, biz: Biz) {
  const { key } = await ctx.params
  const def = connectorByKey(key)
  if (!def) return NextResponse.json({ error: 'Unknown connector' }, { status: 404 })
  if (def.connect.kind === 'existing') return NextResponse.json({ error: `Disconnect ${def.name} from Integrations.`, href: def.connect.href }, { status: 409 })
  if (def.connect.kind === 'partner') return NextResponse.json({ error: 'Not connected' }, { status: 404 })
  const integrationKey = def.connect.kind === 'custom_mcp' ? String(new URL(req.url).searchParams.get('integration_key') ?? '') : def.integrationKey
  if (def.connect.kind === 'custom_mcp' && !/^mcp_custom_[a-z0-9]{1,24}$/.test(integrationKey)) return NextResponse.json({ error: 'integration_key required' }, { status: 400 })
  const conn = await getConnection(biz.businessId, integrationKey)
  if (!conn) return NextResponse.json({ error: 'Not connected' }, { status: 404 })
  try {
    const r = await disconnect(biz.businessId, integrationKey)
    return NextResponse.json({ ok: true, secrets_deleted: r.secretsDeleted })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

export const POST = withBusinessContext('connectors/[key]', _POST)
export const PATCH = withBusinessContext('connectors/[key]', _PATCH)
export const DELETE = withBusinessContext('connectors/[key]', _DELETE)
