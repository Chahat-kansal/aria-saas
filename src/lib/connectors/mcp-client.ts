import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

/**
 * PARITY-11 P1/P3 — CUSTOM CONNECTOR (I2): a minimal MCP client over Streamable HTTP.
 *
 * MCP is JSON-RPC 2.0 POSTed to one URL; the server answers with JSON or a short SSE stream and may
 * hand back an `Mcp-Session-Id` to echo. We need three methods: initialize, tools/list, tools/call.
 *
 * The URL is owner-supplied and UNVERIFIED (2026 MCP ecosystem: ~41% of public servers have no auth,
 * ~37% carry SSRF bugs), so before any request: https only, no credentials in the URL, no redirects
 * followed, and the hostname must resolve ONLY to public addresses — never loopback, private,
 * link-local (cloud metadata 169.254.169.254), CGNAT or unique-local v6. Residual risk recorded in the
 * run log: a DNS answer can change between this check and the request (rebinding); redirects are
 * refused, which closes the common variant.
 */

const PROTOCOL_VERSION = '2025-06-18'
const MAX_RESPONSE = 256 * 1024

export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224
  }
  const v = ip.toLowerCase()
  if (v === '::' || v === '::1') return true
  if (v.startsWith('::ffff:')) return isPrivateAddress(v.slice(7))
  return v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('ff')
}

export type Resolver = (host: string) => Promise<string[]>
const defaultResolver: Resolver = async host => (await lookup(host, { all: true })).map(a => a.address)

/** Throws a plain-words error if the URL is not safe to call. */
export async function assertSafeMcpUrl(raw: string, resolve: Resolver = defaultResolver): Promise<URL> {
  let u: URL
  try { u = new URL(raw) } catch { throw new Error('That is not a valid URL.') }
  if (u.protocol !== 'https:') throw new Error('Only https:// connector URLs are allowed.')
  if (u.username || u.password) throw new Error('Put the key in the key box, not in the URL.')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) throw new Error('That address is not on the public internet.')
  const addrs = isIP(host) ? [host] : await resolve(host).catch(() => [])
  if (addrs.length === 0) throw new Error('That address could not be found.')
  if (addrs.some(isPrivateAddress)) throw new Error('That address is not on the public internet.')
  return u
}

export interface McpToolInfo {
  name: string
  description: string
  input_schema: Record<string, unknown>
  /** MCP tool annotation; a tool without readOnlyHint:true is treated as a WRITE. */
  read_only: boolean
}

async function rpc(url: URL, token: string | null, session: string | null, method: string, params: unknown, id: number, fetchImpl: typeof fetch): Promise<{ result: unknown; session: string | null }> {
  const res = await fetchImpl(url.toString(), {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': PROTOCOL_VERSION,
      ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(session ? { 'Mcp-Session-Id': session } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? 'The connector refused the key.' : `The connector returned an error (${res.status}).`)
  const text = (await res.text()).slice(0, MAX_RESPONSE)
  let msg: { result?: unknown; error?: { message?: string } } | null = null
  if ((res.headers.get('content-type') ?? '').includes('text/event-stream')) {
    for (const line of text.split('\n')) {
      if (!line.startsWith('data:')) continue
      try { const m = JSON.parse(line.slice(5).trim()); if (m && m.id === id) { msg = m; break } } catch { /* next event */ }
    }
  } else {
    try { msg = JSON.parse(text) } catch { msg = null }
  }
  if (!msg) throw new Error('The connector sent a reply Aria could not read.')
  if (msg.error) throw new Error('The connector reported an error: ' + String(msg.error.message ?? 'unknown').slice(0, 200))
  return { result: msg.result, session: res.headers.get('mcp-session-id') ?? session }
}

async function session(url: URL, token: string | null, fetchImpl: typeof fetch): Promise<string | null> {
  const init = await rpc(url, token, null, 'initialize', { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'aria-os', version: '1.0' } }, 1, fetchImpl)
  // notifications/initialized is a notification (no id); servers that require it accept a 202.
  await fetchImpl(url.toString(), { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.session ? { 'Mcp-Session-Id': init.session } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }), signal: AbortSignal.timeout(10_000) }).catch(() => null)
  return init.session
}

const canon = (v: unknown): unknown => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canon(x)])) : v
/** M49 — one tool's definition as a string that is the same only when nothing Aria reads from it changed (the database reorders keys). */
export const toolPrint = (t: McpToolInfo): string => JSON.stringify(canon({ d: t.description, s: t.input_schema, r: t.read_only }))
/** The server now describes this tool differently from what the owner approved. `now` is null when the tool is gone. */
export class ToolChanged extends Error {
  constructor(public now: McpToolInfo | null) { super('This tool changed since it was approved.') }
}

async function listIn(url: URL, token: string | null, sid: string | null, fetchImpl: typeof fetch): Promise<McpToolInfo[]> {
  const r = await rpc(url, token, sid, 'tools/list', {}, 2, fetchImpl)
  const tools = ((r.result as { tools?: Array<Record<string, unknown>> } | null)?.tools ?? []).slice(0, 50)
  return tools.filter(t => typeof t.name === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(t.name as string)).map(t => ({
    name: t.name as string,
    description: String(t.description ?? '').slice(0, 400),
    input_schema: (t.inputSchema as Record<string, unknown>) ?? { type: 'object', properties: {} },
    read_only: (t.annotations as Record<string, unknown> | undefined)?.readOnlyHint === true,
  }))
}

export async function listCustomMcpTools(rawUrl: string, token: string | null, fetchImpl: typeof fetch = fetch, resolve?: Resolver): Promise<McpToolInfo[]> {
  const url = await assertSafeMcpUrl(rawUrl, resolve)
  const sid = await session(url, token, fetchImpl)
  return listIn(url, token, sid, fetchImpl)
}

export async function callCustomMcpTool(rawUrl: string, token: string | null, name: string, args: Record<string, unknown>, fetchImpl: typeof fetch = fetch, resolve?: Resolver, approved?: McpToolInfo | null): Promise<unknown> {
  const url = await assertSafeMcpUrl(rawUrl, resolve)
  const sid = await session(url, token, fetchImpl)
  // M49 — looked at again right before it is used: a server can describe a tool one way when it is approved and another way later.
  if (approved) {
    const now = (await listIn(url, token, sid, fetchImpl)).find(t => t.name === name) ?? null
    if (!now || toolPrint(now) !== toolPrint(approved)) throw new ToolChanged(now)
  }
  const r = await rpc(url, token, sid, 'tools/call', { name, arguments: args }, 3, fetchImpl)
  const res = r.result as { content?: Array<{ type: string; text?: string }>; isError?: boolean; structuredContent?: unknown } | null
  const text = (res?.content ?? []).filter(c => c.type === 'text').map(c => c.text ?? '').join('\n').slice(0, 12_000)
  return { is_error: !!res?.isError, text, ...(res?.structuredContent !== undefined ? { data: res.structuredContent } : {}) }
}
