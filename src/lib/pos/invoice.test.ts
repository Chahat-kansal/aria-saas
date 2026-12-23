/** POS-1 — every receipt says what a tax invoice must. MUTATION CHECKS: RUN-POS-1.md. */
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from: (t: string) => h.db.from(t), auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'o@x.test' } }, error: null }) } }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/rate-limit', () => ({ limit: async () => ({ ok: true }) }))
import { buildInvoice, cartLines, formatAbn, savedLines } from './invoice'
import { build } from 'esbuild'
import path from 'path'
import { createRequire } from 'module'

/** Vitest leaves JSX alone, so the component is bundled first (as the roster tests do). */
async function loadReceipt() {
  const out = await build({ entryPoints: [path.resolve('src/components/pos/Receipt.tsx')], bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom'], alias: { '@': path.resolve('src') }, logLevel: 'silent' })
  const mod = { exports: {} as Record<string, unknown> }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, createRequire(path.resolve('package.json')))
  return (mod.exports.default ?? mod.exports) as React.ComponentType<Record<string, unknown>>
}
import { printReceiptWithTemplate } from '@/lib/pos-print'
import { POST as EMAIL } from '@/app/api/pos/email-receipt/route'
import { GET as LINK } from '@/app/api/public/receipt/[sale_id]/route'

const seller = { name: 'Corner Store', abn: '51824753556', gst_registered: true, address: '1 High St' }
const sale = { id: 'sale-000001', sale_number: 'POS-0001', created_at: '2026-12-23T01:00:00Z', total_amount: 14, tax_amount: 0.91, discount_amount: 1, payment_method: 'card', tax_free_lines: [0],
  cartSnapshot: [{ product: { name: 'Milk' }, qty: 1, unitPrice: 5 }, { product: { name: 'Magazine <b>' }, qty: 1, unitPrice: 10 }] }
const words = (html: string) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')
const lawful = (t: string) => {
  expect(t).toMatch(/tax invoice/i); expect(t).toContain('51 824 753 556'); expect(t).toContain('Corner Store'); expect(t).toContain('0.91')
  expect(t).toMatch(/Magazine( (<|&lt;)b(>|&gt;))? ?\*(?! Tax)/); expect(t).not.toMatch(/Milk \*/); expect(t).toContain('* Taxable item'); expect(t).toMatch(/Discount/)
}
describe('what the receipt must say', () => {
  const inv = (over: object = {}, s: object = {}, sl: object = {}) => buildInvoice({ seller: { ...seller, ...sl }, sale: { ...sale, ...s }, lines: cartLines(sale.cartSnapshot, sale.tax_free_lines), ...over })
  it('is a tax invoice only with an ABN, GST registration and GST in it', () => {
    expect([inv().title, inv({}, {}, { abn: null }).title, inv({}, {}, { gst_registered: false }).title, inv({}, { tax_amount: 0 }).title, inv({}, { total_amount: -5 }).title]).toEqual(['Tax invoice', 'Receipt', 'Receipt', 'Receipt', 'Refund'])
    expect(inv({}, {}, { gst_registered: false })).toMatchObject({ gst: 0, gstLabel: null, mixed: false })
  })
  it('asks who bought it from $1,000, and stops asking once it knows', () => {
    expect([inv({}, { total_amount: 999.99 }).needsBuyer, inv({}, { total_amount: 1000 }).needsBuyer, inv({ buyer: 'Jo' }, { total_amount: 1000 }).needsBuyer, inv({}, { total_amount: 1000, customer_name: 'Jo' }).needsBuyer]).toEqual([false, true, false, false])
  })
  it('does not guess GST on a mixed bill before the server has answered', () => { expect(inv({}, { tax_amount: null }).gst).toBe(0) })
  it('an ABN is spaced; saved lines know what is GST-free', () => {
    expect(formatAbn('51 824753556')).toBe('51 824 753 556'); expect(savedLines([{ tax_rate: 0 }, { tax_rate: 10 }]).map(l => l.taxable)).toEqual([false, true])
  })
})
describe('on every receipt', () => {
  it('on screen, plain and with the shop\'s own design', async () => {
    const Receipt = await loadReceipt()
    lawful(words(renderToStaticMarkup(React.createElement(Receipt, { sale, settings: { seller }, businessName: 'Corner Store' }))))
    lawful(words(renderToStaticMarkup(React.createElement(Receipt, { sale, settings: { seller }, businessName: 'Corner Store', template: { id: 't', name: 't', elements: [{ id: 'i', type: 'items_table', x: 0, y: 0, width: 300, height: 80 }, { id: 'x', type: 'totals_block', x: 0, y: 90, width: 300, height: 80 }] } }))))
  })
  it('printed from the browser, with or without a header in the design; what was typed is text', async () => {
    for (const components of [[{ type: 'header', config: {} }, { type: 'products', config: {} }, { type: 'tax', config: {} }, { type: 'totals', config: {} }], [{ type: 'text', config: { text: 'Corner Store' } }, { type: 'products', config: {} }, { type: 'tax', config: {} }, { type: 'totals', config: {} }]]) {
      let html = ''
      vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ templates: [{ id: 't', is_default: true, components }] })))
      vi.stubGlobal('window', { open: () => ({ document: { write: (x: string) => { html = x }, close() {} }, focus() {}, print() {}, close() {} }) })
      expect(await printReceiptWithTemplate(sale, 'Corner Store', seller)).toBe(true)
      lawful(words(html)); expect(html).not.toContain('Magazine <b>')
      vi.unstubAllGlobals()
    }
  })
  describe('sent and shared', () => {
    beforeEach(() => {
      h.db = schemaDb({
        user_active_business: [{ user_id: 'u1', business_id: 'b1' }], pos_settings: [],
        businesses: [{ id: 'b1', user_id: 'u1', name: 'Corner Store', abn: '51824753556', gst_registered: true }],
        pos_sales: [{ id: '11111111-1111-4111-8111-111111111111', business_id: 'b1', receipt_token: 'tok', status: 'completed', sale_number: 'POS-0001', total_amount: 14, tax_amount: 0.91, discount_amount: 1, payment_method: 'card', created_at: '2026-12-23T01:00:00Z', customer_name: 'Jo Citizen',
          pos_sale_items: [{ product_name: 'Milk', quantity: 1, unit_price: 5, line_total: 5, tax_rate: 0 }, { product_name: 'Magazine', quantity: 1, unit_price: 10, line_total: 10, tax_rate: 10 }] }],
        pos_sale_items: [{ sale_id: '11111111-1111-4111-8111-111111111111', product_name: 'Milk', quantity: 1, unit_price: 5, line_total: 5, tax_rate: 0 }, { sale_id: '11111111-1111-4111-8111-111111111111', product_name: 'Magazine', quantity: 1, unit_price: 10, line_total: 10, tax_rate: 10 }],
        pos_sale_payments: [], pos_action_log: [],
      })
    })
    it('by email', async () => {
      vi.stubEnv('RESEND_API_KEY', 'x'); let sent = ''
      vi.stubGlobal('fetch', async (_u: string, i: RequestInit) => { sent = JSON.parse(String(i.body)).html; return new Response('{}') })
      const r = await (EMAIL as (r: Request) => Promise<Response>)(new Request('http://x', { method: 'POST', body: JSON.stringify({ sale_id: '11111111-1111-4111-8111-111111111111', email: 'c@x.test' }) }))
      expect(await r.json()).toEqual({ ok: true }); lawful(words(sent)); expect(sent).toContain('12:00')
      vi.unstubAllGlobals(); vi.unstubAllEnvs()
    })
    it('by link; the buyer\'s full name only where the law needs it', async () => {
      const get = async () => (await LINK(new Request('http://x?t=tok'), { params: { sale_id: '11111111-1111-4111-8111-111111111111' } })).json()
      expect((await get()).invoice).toMatchObject({ title: 'Tax invoice', abn: '51 824 753 556', gst: 0.91, mixed: true, taxable: [false, true], buyer: null })
      h.db.tables.pos_sales[0].total_amount = 1200; expect((await get()).invoice.buyer).toBe('Jo Citizen')
    })
  })
})
