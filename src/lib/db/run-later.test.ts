// The whole point: a Supabase query is lazy. `void query` sends nothing; runLater does.
import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { runLater } from './run-later'

it('sends the write that `void` never sent, and logs a refusal', async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ message: 'refused' }), { status: 400 }))
  const sb = createClient('http://db', 'k', { global: { fetch } })
  void sb.from('t').insert({ a: 1 })
  await new Promise(r => setTimeout(r, 5))
  expect(fetch).not.toHaveBeenCalled()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  runLater(sb.from('t').insert({ a: 1 }), 'x')
  await vi.waitFor(() => expect(log).toHaveBeenCalledWith('[x] write refused:', 'refused'))
  expect(fetch).toHaveBeenCalledOnce()
})

it('no customer-facing route goes back to the line that does nothing', () => {
  for (const f of ['app/api/public/place-order/[business_id]/route.ts', 'app/api/invoices/public/[id]/route.ts', 'app/api/pos/online-orders/[id]/route.ts', 'app/api/webhooks/stripe-orders/route.ts', 'lib/payments/paid-event.ts', 'lib/notify-ready.ts', 'app/quote/[token]/page.tsx', 'app/[slug]/page.tsx']) {
    expect(readFileSync('src/' + f, 'utf8'), f).not.toMatch(/void (supabaseAdmin|sb)\s*\.from/)
  }
})
