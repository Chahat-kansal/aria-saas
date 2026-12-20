import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { dropBlocksEchoingAnswer, isAnswerEcho } from './block-content'
import { markdownToPlainLines, stripMarkdownToPlainText } from './markdown-lite'
import type { AskBlock } from './ask-types'

/**
 * ASK-SETUP-FIX bug 1 — "the answer appears TWICE". Live on www.ariaos.site, 19 Dec: the setup
 * coach's markdown answer, then underneath it the same paragraph again (a `lead` block), the step
 * titles as bare paragraphs, and lines printed as raw "[Ring up your first sale](/pos/terminal) — …".
 */

const LEAD = "Sip Café hasn't recorded a sale in Aria yet (you opened your account 3 days ago), so there's no trading to review — a $0 day is expected right now. Next: add your products."
const ANSWER = `${LEAD}\n\n**Your next steps**\n1. [Add your products](/pos/products) — Aria can only track sales for products it knows about.\n2. [Ring up your first sale](/pos/terminal) — Your first completed sale turns on revenue.`

describe('markdownToPlainLines — a plain-text block never shows markdown syntax', () => {
  it('a link keeps its words and loses its syntax', () => {
    expect(markdownToPlainLines('[Ring up your first sale](/pos/terminal) — Your first completed sale turns on revenue.'))
      .toBe('Ring up your first sale — Your first completed sale turns on revenue.')
  })
  it('keeps one line per line (the text block draws a paragraph per line)', () => {
    expect(markdownToPlainLines('**Bold** first\n- [A](/a) item\n2. [B](https://x.y/b "t") item').split('\n'))
      .toEqual(['Bold first', 'A item', 'B item'])
  })
  it('FIX-HONESTY-1: rules and blockquotes never print as syntax (BAS accountant summary)', () => {
    const md = '## BAS Handover Notes\n**Period:** 1 Oct – 31 Dec\n---\n> Confirm super rate\n***'
    expect(markdownToPlainLines(md).split('\n')).toEqual(['BAS Handover Notes', 'Period: 1 Oct – 31 Dec', 'Confirm super rate'])
  })
  it('snake_case survives (italic stripping only at word edges)', () => {
    expect(stripMarkdownToPlainText('pos_sales_total and _really_ this')).toBe('pos_sales_total and really this')
  })
  it('never leaves "](" in output for any link shape', () => {
    for (const s of ['[x](/a)', '![alt](https://i/x.png)', 'see [here](/p?q=1) now']) {
      expect(markdownToPlainLines(s)).not.toMatch(/\]\(|\[/)
    }
  })
})

describe('dropBlocksEchoingAnswer — a block that repeats the answer is not drawn twice', () => {
  it('drops the live duplicates: the lead paragraph and the raw-markdown step lines', () => {
    const blocks: AskBlock[] = [
      { type: 'lead', content: LEAD },
      { type: 'text', content: '[Add your products](/pos/products) — Aria can only track sales for products it knows about.\n[Ring up your first sale](/pos/terminal) — Your first completed sale turns on revenue.' },
    ]
    expect(dropBlocksEchoingAnswer(blocks, ANSWER)).toEqual([])
  })
  it('the "lead = whole response" fallback several lanes build is an echo too', () => {
    expect(isAnswerEcho({ type: 'lead', content: ANSWER }, ANSWER)).toBe(true)
  })
  it('a text block that ADDS a line is kept whole', () => {
    const b: AskBlock = { type: 'text', content: 'Your first completed sale turns on revenue.\nAlso: your roster is empty for Saturday.' }
    expect(dropBlocksEchoingAnswer([b], ANSWER)).toEqual([b])
  })
  it('non-text blocks are never judged', () => {
    const chart = { type: 'chart', title: 'Add your products', values: [1], labels: ['a'] } as unknown as AskBlock
    expect(dropBlocksEchoingAnswer([chart], ANSWER)).toEqual([chart])
  })
  it('no answer text → nothing is dropped', () => {
    const b: AskBlock = { type: 'lead', content: LEAD }
    expect(dropBlocksEchoingAnswer([b], '')).toEqual([b])
    expect(dropBlocksEchoingAnswer(null, ANSWER)).toEqual([])
  })
})

describe('wiring — both Ask surfaces filter echoes; both renderers strip markdown from plain blocks', () => {
  const root = join(__dirname, '..', '..', '..')
  const read = (p: string) => readFileSync(join(root, p), 'utf8')
  it('AskAriaTransition and the classic page draw dropBlocksEchoingAnswer(...), not the raw blocks', () => {
    expect(read('src/components/ask-aria-ax/AskAriaTransition.tsx')).toMatch(/dropBlocksEchoingAnswer\(t\.blocks, live\)\.map/)
    expect(read('src/app/dashboard/ask-aria/classic/page.tsx')).toMatch(/dropBlocksEchoingAnswer\(m\.blocks, m\.content\)\.map/)
  })
  it('dashboard and aria BlockRenderer pass lead/text through markdownToPlainLines', () => {
    const dash = read('src/components/dashboard/BlockRenderer.tsx')
    expect(dash.match(/markdownToPlainLines\(/g)?.length ?? 0).toBeGreaterThanOrEqual(4)
    const aria = read('src/components/aria/BlockRenderer.tsx')
    expect(aria.match(/markdownToPlainLines\(block\.content/g)?.length ?? 0).toBe(2)
  })
})
