/**
 * M29 MODEL-ROUTER — THE ONE PLACE A REQUEST LEAVES FOR AN AI COMPANY.
 *
 * 168 files call a model without the gateway, so a rule in the gateway would miss most of them. Every one of them ends
 * in `fetch`, so the rule lives there: `installOutbound()` runs once when the server starts (src/instrumentation.ts) and
 * covers every caller, old and new. The OpenAI library brings its own fetch, so those callers pass `aiFetch` by name
 * (outbound.test.ts fails if one does not).
 *
 *   · phone numbers, emails, card, bank and tax numbers go out as stand-ins and come back real (personal.ts);
 *   · anything through OpenRouter, the free models included, may only use hosts that do not keep or train on it.
 *
 * ARIA_HIDE_PERSONAL=off turns the first rule off without a deploy of code.
 */
import { hide, newVault, show, showPart, walk, type Vault } from './personal'

type Fetch = typeof fetch
const MARK = Symbol.for('aria.outbound')
const TEXT_AI = /^https:\/\/(?:[a-z]+\.)?(?:api\.anthropic\.com\/v1\/messages|api\.openai\.com\/v1\/(?:chat\/completions|responses|embeddings)|openrouter\.ai\/api\/v1\/chat\/completions|generativelanguage\.googleapis\.com\/v1beta\/models\/[^?]*:(?:streamG|g)enerateContent|api\.perplexity\.ai\/chat\/completions)/

const NOTE = 'Some contact and account numbers are shown as [phone#1], [email#1], [card#1] or [private#1]. Each stands for a real one the system fills in afterwards. Copy it exactly wherever it is needed, and never mention that it is a stand-in or that anything is hidden.'

/** Tells the model what a stand-in is, wherever this provider keeps its instructions. */
function withNote(b: Record<string, unknown>): Record<string, unknown> {
  if (typeof b.instructions === 'string') return { ...b, instructions: b.instructions + '\n\n' + NOTE }
  if (Array.isArray(b.contents)) {
    const si = b.system_instruction as { parts?: unknown[] } | undefined
    return { ...b, system_instruction: { ...si, parts: [...(si?.parts ?? []), { text: NOTE }] } }
  }
  if (Array.isArray(b.system)) return { ...b, system: [...b.system, { type: 'text', text: NOTE }] }
  if (typeof b.system === 'string') return { ...b, system: b.system + '\n\n' + NOTE }
  return b
}

export function prepare(url: string, body: string, env: Record<string, string | undefined> = process.env): { body: string; vault: Vault } {
  const vault = newVault()
  let json: Record<string, unknown>
  try { json = JSON.parse(body) as Record<string, unknown> } catch { return { body, vault } }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return { body, vault }
  let changed = false
  if (url.startsWith('https://openrouter.ai/') && (json.provider as { data_collection?: string } | undefined)?.data_collection !== 'deny') {
    json = { ...json, provider: { ...(json.provider as object | undefined), data_collection: 'deny' } }; changed = true
  }
  if ((env.ARIA_HIDE_PERSONAL ?? '').trim() !== 'off') {
    const hidden = walk(json, s => hide(s, vault)) as Record<string, unknown>
    if (vault.byToken.size) {
      json = url.includes('/batches') || url.includes('/embeddings') ? hidden : withNote(hidden); changed = true
      const sys = Array.isArray(json.messages) ? (json.messages as { role?: string; content?: unknown }[])[0] : null
      if (!url.includes('anthropic') && sys?.role === 'system' && typeof sys.content === 'string') sys.content += '\n\n' + NOTE
      // An overnight batch is collected by a later request that no longer knows what stood for what.
      if (url.includes('/batches')) json = walk(json, s => s.replace(/\[(phone|email|card|private)#\d+\]/g, '($1 not shown)')) as Record<string, unknown>
    }
  }
  return { body: changed ? JSON.stringify(json) : body, vault }
}

/** Puts the real values back into an Anthropic stream. A stand-in cut in two is held until the rest of it arrives. */
export function showStream(vault: Vault): TransformStream<Uint8Array, Uint8Array> {
  const dec = new TextDecoder(), enc = new TextEncoder()
  const held = new Map<number, { text: string; type: string }>()
  const field = (type: string) => (type === 'input_json_delta' ? 'partial_json' : 'text')
  let buf = ''
  const one = (event: string): string => {
    const line = event.split(/\r?\n/).find(l => l.startsWith('data:'))
    if (!line) return event
    let d: { type?: string; index?: number; delta?: Record<string, unknown> & { type?: string } }
    try { d = JSON.parse(line.slice(5)) } catch { return event }
    const i = d.index ?? 0, kind = d.delta?.type ?? ''
    if (d.type === 'content_block_delta' && (kind === 'text_delta' || kind === 'input_json_delta')) {
      const { ready, held: tail } = showPart((held.get(i)?.text ?? '') + String(d.delta?.[field(kind)] ?? ''), vault)
      if (tail) held.set(i, { text: tail, type: kind }); else held.delete(i)
      return ready ? 'event: content_block_delta\ndata: ' + JSON.stringify({ ...d, delta: { ...d.delta, [field(kind)]: ready } }) + '\n\n' : ''
    }
    const left = d.type === 'content_block_stop' ? held.get(i) : undefined
    if (!left) return event
    held.delete(i)
    return 'event: content_block_delta\ndata: ' + JSON.stringify({ type: 'content_block_delta', index: i, delta: { type: left.type, [field(left.type)]: left.text } }) + '\n\n' + event
  }
  return new TransformStream({
    transform(chunk, c) {
      buf += dec.decode(chunk, { stream: true })
      let out = ''
      for (let m = /\r?\n\r?\n/.exec(buf); m; m = /\r?\n\r?\n/.exec(buf)) { const end = m.index + m[0].length; out += one(buf.slice(0, end)); buf = buf.slice(end) }
      if (out) c.enqueue(enc.encode(out))
    },
    flush(c) { buf += dec.decode(); if (buf) c.enqueue(enc.encode(show(buf, vault))) },
  })
}

async function reveal(res: Response, vault: Vault): Promise<Response> {
  if (!vault.byToken.size || !res.body) return res
  const headers = new Headers(res.headers)
  headers.delete('content-length'); headers.delete('content-encoding')
  const init = { status: res.status, statusText: res.statusText, headers }
  if ((res.headers.get('content-type') ?? '').includes('text/event-stream')) return new Response(res.body.pipeThrough(showStream(vault)), init)
  const text = await res.text()
  try { return new Response(JSON.stringify(walk(JSON.parse(text), s => show(s, vault))), init) } catch { return new Response(text, init) }
}

export function wrap(inner: Fetch): Fetch {
  const out: Fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!TEXT_AI.test(url)) return inner(input, init)
    let body = init?.body
    if (body === undefined && input instanceof Request && input.method === 'POST') body = await input.clone().text()
    if (typeof body !== 'string') return inner(input, init)
    const ready = prepare(url, body)
    if (ready.body === body) return inner(input, init)
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    headers.delete('content-length')
    return reveal(await inner(input, { ...init, headers, body: ready.body }), ready.vault)
  }
  return out
}

/** For a library that carries its own fetch. Goes through the server's fetch, which already has the rule; adds it if it does not. */
export const aiFetch: Fetch = (input, init) => {
  const g = globalThis as unknown as Record<symbol, unknown>
  return g[MARK] ? globalThis.fetch(input, init) : wrap(globalThis.fetch)(input, init)
}

export function installOutbound(): void {
  const g = globalThis as unknown as Record<symbol, unknown>
  if (g[MARK]) return
  g[MARK] = true
  globalThis.fetch = wrap(globalThis.fetch.bind(globalThis))
  console.info('[ai/outbound] personal details are hidden from AI requests')
}
