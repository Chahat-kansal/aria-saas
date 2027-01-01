import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it, vi } from 'vitest'
import { hide, newVault, show } from './personal'
import { prepare, wrap } from './outbound'

/** M29 — personal numbers never reach an AI company, and always come back. The real Anthropic library drives the stream cases. */
const A = 'https://api.anthropic.com/v1/messages'
/** The real library over a pretend network: nothing here can reach a provider, which is what canon-rail-guard's rule is for. */
const library = (f: typeof fetch) => { const { messages } = new Anthropic({ apiKey: 'x', fetch: f, maxRetries: 0 }); return messages }
const reply = (o: unknown, type = 'application/json') => new Response(typeof o === 'string' ? o : JSON.stringify(o), { status: 200, headers: { 'content-type': type, 'content-length': '5', 'request-id': 'r1' } })
const rig = (answer: (sent: string) => Response) => {
  const sent: string[] = []
  const f = vi.fn(async (_u: unknown, i?: RequestInit) => { sent.push(String(i?.body)); return answer(sent[sent.length - 1]) }) as unknown as typeof fetch
  return { sent, fetch: wrap(f) }
}

describe('what is hidden', () => {
  it.each([
    ['call 0412 345 678 or +61 412 345 678', 'call [phone#1] or [phone#2]'],
    ['{"phone":"0412345678","again":"0412345678"}', '{"phone":"[phone#1]","again":"[phone#1]"}'],
    ['(03) 9123 4567, 03 9123 4567, 61412345678, +44 7911 123456, +1 (415) 555-0132', '[phone#1], [phone#2], [phone#3], [phone#4], [phone#5]'],
    ['sam.o+x@shop.com.au wrote', '[email#1] wrote'],
    ['card 4111 1111 1111 1111 ok', 'card [card#1] ok'],
    ['{"bsb":"063-000","bank_account_number":"12345678","tax_file_number":"123 456 782"}', '{"bsb":"[private#1]","bank_account_number":"[private#2]","tax_file_number":"[private#3]"}'],
    ['{\\"bsb\\":\\"063000\\"}', '{\\"bsb\\":\\"[private#1]\\"}'],
  ])('%s', (text, want) => { const v = newVault(); expect(hide(text, v)).toBe(want); expect(show(want, v)).toBe(text) })

  it.each(['A$1,234.56 and 0.0412345678', 'barcode 9300675024235', 'ABN 51 824 753 556', '2027-01-01T06:45:18.071Z', 'id 0412a345-6780-4000-8000-041234567890', 'call 1300 555 123', '4111 1111 1111 1112', 'sold 120 of 340, 12% up', 'POS-0412345678', 'account 12 customers', 'order #0412345678'])('left alone: %s', t => expect(hide(t, newVault())).toBe(t))
  it('a stand-in the model made up is not turned into somebody', () => { const v = newVault(); hide('0412 345 678', v); expect(show('[phone#1] [phone#2]', v)).toBe('0412 345 678 [phone#2]') })
})

describe('the door', () => {
  it('a plain call: hidden on the way out, real on the way back, and the model is told what a stand-in is', async () => {
    const r = rig(() => reply({ id: 'm', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'Text [phone#1] now' }], usage: { input_tokens: 1, output_tokens: 1 } }))
    const c = library(r.fetch)
    const m = await c.create({ model: 'claude-haiku-5-5', max_tokens: 9, system: 'Be brief', messages: [{ role: 'user', content: 'Sam is on 0412 345 678' }] })
    expect((m.content[0] as { text: string }).text).toBe('Text 0412 345 678 now')
    expect(r.sent[0]).not.toContain('0412'); expect(JSON.parse(r.sent[0]).system).toMatch(/^Be brief\n\nSome contact/)
  })
  it('a tool round: the tool gets the real number, and the second request hides it again under the same stand-in, signed thinking untouched', () => {
    const think = { type: 'thinking', thinking: 'use [phone#1] 0412 345 678', signature: 's0412345678' }
    const { body } = prepare(A, JSON.stringify({ tools: [{ description: 'e.g. 0412 345 678' }], messages: [{ role: 'user', content: 'text 0412 345 678' }, { role: 'assistant', content: [think, { type: 'tool_use', id: '0412345678', input: { to: '0412 345 678' } }] }, { role: 'user', content: [{ type: 'image', source: { data: '0412 345 678' } }] }] }))
    const j = JSON.parse(body)
    expect(j.messages[0].content).toBe('text [phone#1]'); expect(j.messages[1].content[0]).toEqual(think)
    expect(j.messages[1].content[1]).toMatchObject({ id: '0412345678', input: { to: '[phone#1]' } })
    expect(j.tools[0].description).toContain('0412'); expect(j.messages[2].content[0].source.data).toContain('0412')
  })
  it('a stream cut at every possible place reads the same', async () => {
    const say = 'Ring [phone#1] [or] [x', call = '{"to":"[phone#1]"}'
    for (const size of [1, 2, 3, 5, 7, 50]) {
      const pieces = (s: string) => Array.from({ length: Math.ceil(s.length / size) }, (_, i) => s.slice(i * size, i * size + size))
      const ev = (d: { type: string }) => 'event: ' + d.type + '\ndata: ' + JSON.stringify(d) + '\n\n'
      const sse = ev({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 1, output_tokens: 1 } } } as never)
        + ev({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } as never) + pieces(say).map(t => ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } } as never)).join('') + ev({ type: 'content_block_stop', index: 0 } as never)
        + ev({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't', name: 'send', input: {} } } as never) + pieces(call).map(t => ev({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: t } } as never)).join('') + ev({ type: 'content_block_stop', index: 1 } as never)
        + ev({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 2 } } as never) + ev({ type: 'message_stop' })
      const bytes = new TextEncoder().encode(sse)
      const r = rig(() => new Response(new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 37) c.enqueue(bytes.slice(i, i + 37)); c.close() } }), { headers: { 'content-type': 'text/event-stream; charset=utf-8' } }))
      const c = library(r.fetch)
      let seen = ''
      const m = await c.stream({ model: 'claude-haiku-5-5', max_tokens: 9, messages: [{ role: 'user', content: '0412 345 678' }] }).on('text', t => { seen += t }).finalMessage()
      expect(seen, 'size ' + size).toBe('Ring 0412 345 678 [or] [x')
      expect(m.content[1]).toMatchObject({ input: { to: '0412 345 678' } })
    }
  })
  it('each other provider is told too, and an overnight batch never shows a bare stand-in', () => {
    const p = (u: string, b: unknown) => prepare(u, JSON.stringify(b)).body
    expect(p('https://api.openai.com/v1/responses', { instructions: 'i', input: 'a@b.co' })).toMatch(/Copy it exactly.*\[email#1\]/)
    expect(p('https://api.openai.com/v1/chat/completions', { messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'a@b.co' }] })).toContain('Copy it exactly')
    expect(p('https://generativelanguage.googleapis.com/v1beta/models/g:generateContent', { contents: [{ parts: [{ text: 'a@b.co' }] }] })).toContain('Copy it exactly')
    expect(p(A + '/batches', { requests: [{ params: { messages: [{ content: 'a@b.co' }] } }] })).toContain('(email not shown)')
  })
  it('OpenRouter may only use hosts that keep nothing, the free models included', () => {
    const u = 'https://openrouter.ai/api/v1/chat/completions'
    expect(JSON.parse(prepare(u, '{"messages":[]}').body).provider).toEqual({ data_collection: 'deny' })
    expect(JSON.parse(prepare(u, '{"provider":{"only":["x"],"data_collection":"allow"}}').body).provider).toEqual({ only: ['x'], data_collection: 'deny' })
  })
  it('nothing to hide, another website, or the switch off: the request and reply are not touched', async () => {
    const same = reply({ a: 1 }), r = rig(() => same), b = '{"messages":[{"content":"hi"}]}'
    expect(await r.fetch(A, { method: 'POST', body: b })).toBe(same); expect(r.sent[0]).toBe(b)
    await r.fetch('https://texts.example.com/send', { method: 'POST', body: '{"to":"0412 345 678"}' }); expect(r.sent[1]).toContain('0412 345 678')
    expect(prepare(A, '{"m":"0412 345 678"}', { ARIA_HIDE_PERSONAL: 'off' }).body).toContain('0412')
  })
})

describe('no way round it', () => {
  const files = (readdirSync('src', { recursive: true }) as string[]).filter(f => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map(f => [f, readFileSync(join('src', f), 'utf8')] as const)
  it('the OpenAI library brings its own fetch, so every client is given ours', () => {
    const made = files.flatMap(([f, t]) => [...t.matchAll(/new OpenAI\(([^)]*)\)/g)].map(m => [f, m[1]]))
    expect(made.length).toBeGreaterThan(2)
    expect(made.filter(([, a]) => !a.includes('fetch: aiFetch')).map(([f]) => f)).toEqual([])
  })
  it('no Anthropic client is given a fetch of its own, and the rule is switched on at start-up', () => {
    expect(files.filter(([, t]) => /new Anthropic\(\{[^}]*fetch/.test(t)).map(([f]) => f)).toEqual([])
    expect(readFileSync('src/instrumentation.ts', 'utf8')).toMatch(/=== 'nodejs'\) \{[^}]*installOutbound\(\)/)
    // The edge gate is left alone, so nothing that runs there may call a model.
    expect(files.filter(([f, t]) => (f === 'middleware.ts' || /runtime ?= ?'edge'/.test(t)) && /anthropic|openai|callModel/i.test(t)).map(([f]) => f)).toEqual([])
    expect(readFileSync('next.config.mjs', 'utf8')).toMatch(/^\s*instrumentationHook: true/m)
  })
})
