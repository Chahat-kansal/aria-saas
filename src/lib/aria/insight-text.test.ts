import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { finishInsight, completeSentences } from './insight-text'
import { stripMarkdownToPlainText } from './markdown-lite'
import { insightAction } from '@/lib/ui/insight-link'

// FIX-ROUND-5 P5 — phone audit 4, U1 (major): the Cash flow card's exact reply.
const AUDIT_U1 = "My Business hasn't recorded a sale yet, so the first sale can be rung up. `**Do that now: add your products at ariaos.site/menu/my"

describe('finishInsight — a truncated, unpaired-markdown reply never ships', () => {
  it('the audit reply: keeps the complete sentence, drops the cut-off, unpaired-bold, URL-bearing fragment', () => {
    const out = finishInsight(AUDIT_U1)
    expect(out).toBe("My Business hasn't recorded a sale yet, so the first sale can be rung up.")
    expect(out).not.toMatch(/\*|`|ariaos\.site|menu\//)
  })
  it('nothing complete left → null (the card shows no insight, not a fragment)', () => {
    expect(finishInsight('**Do that now: add your products at ariaos.site/menu/my')).toBeNull()
    expect(finishInsight('Your cash position is')).toBeNull()
    expect(finishInsight('')).toBeNull()
  })
  it('a full two-sentence answer with money figures survives intact', () => {
    const t = 'Revenue was A$1,200 (≈A$40/day) against A$52/day of fixed costs. Defer the A$400 supplier order to Friday.'
    expect(finishInsight(t)).toBe(t)
    expect(finishInsight('Takings are A$4.20 today.')).toBe('Takings are A$4.20 today.')
  })
  it('a sentence carrying a model-written link or app path is dropped; the rest stays', () => {
    expect(finishInsight('Stock is low on 3 items. Reorder at /dashboard/reorder/ now.')).toBe('Stock is low on 3 items.')
    expect(finishInsight('Reply to reviews at https://g.page/x. 4 reviews wait.')).toBe('4 reviews wait.')
  })
  it('completeSentences returns nothing for a trailing fragment', () => {
    expect(completeSentences('One. Two! Three')).toEqual(['One.', 'Two!'])
  })
})

describe('stripMarkdownToPlainText — unpaired markers too (audit U1 b)', () => {
  it('drops an unclosed ** / __, a lone * hugging a word, and stray backticks', () => {
    expect(stripMarkdownToPlainText('rung up. `**Do that now')).toBe('rung up. Do that now')
    expect(stripMarkdownToPlainText('__Heads up: stock')).toBe('Heads up: stock')
    expect(stripMarkdownToPlainText('*Note the dip')).toBe('Note the dip')
    expect(stripMarkdownToPlainText('the dip* today')).toBe('the dip today')
  })
  it('still keeps snake_case and paired spans behave as before', () => {
    expect(stripMarkdownToPlainText('pos_sales_total is **up**')).toBe('pos_sales_total is up')
  })
})

describe('the route and the card', () => {
  const route = readFileSync(join(process.cwd(), 'src/app/api/aria/page-insight/route.ts'), 'utf8')
  it('page-insight has room for a full insight and finishes every reply', () => {
    expect(route).toContain('max_tokens: 200,')
    expect(route).not.toContain('max_tokens: 80,')
    expect(route).toContain('finishInsight(block.text)')
  })
  it('the cash-flow card action is the route link via insightAction, not a model URL', () => {
    expect(route).toContain("return NextResponse.json({ insight, priority, link: '/dashboard/cash-flow' }")
    const a = insightAction('/dashboard/cash-flow', '/dashboard/cash-flow', finishInsight(AUDIT_U1))
    expect(a?.href.startsWith('/dashboard/ask-aria?q=')).toBe(true)
    expect(decodeURIComponent(a!.href)).not.toMatch(/\*|ariaos\.site/)
  })
  it('business context says what menu_url is and where products are added (RULE 19)', () => {
    const ctx = readFileSync(join(process.cwd(), 'src/lib/aria/get-business-context.ts'), 'utf8')
    expect(ctx).toMatch(/menu_url_note: 'menu_url is the PUBLIC page customers see[^']*Products \(\/pos\/products\)/)
  })
})
