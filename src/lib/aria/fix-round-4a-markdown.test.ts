import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { stripMarkdownToPlainText } from './markdown-lite'

// FIX-ROUND-4A P2 (phone audit T2) — every surface that prints a page-insight / pos-insight /
// sale-insight sentence prints it through the plain-text contract, and the route strips at source.
const code = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

describe('insight surfaces never print raw markdown', () => {
  it('the exact audited string renders without asterisks', () => {
    expect(stripMarkdownToPlainText('**Add your first product to the POS now so transactions can start building that picture.**'))
      .toBe('Add your first product to the POS now so transactions can start building that picture.')
  })
  it('page-insight strips the model text at the source', () => {
    expect(code('src/app/api/aria/page-insight/route.ts')).toMatch(/stripMarkdownToPlainText\(msg\.content\[0\]\.text\.trim\(\)\)/)
  })
  it.each([
    ['src/components/dashboard/AriaSays.tsx', /\{stripMarkdownToPlainText\(result\.insight\)\}/],
    ['src/components/aria/AriaAwarenessBar.tsx', /\{stripMarkdownToPlainText\(insight\.insight\)\}/],
    ['src/components/pos/POSAriaInsight.tsx', /\{stripMarkdownToPlainText\(insight \?\? ''\)\}/],
    ['src/components/pos/SaleDetailDrawer.tsx', /\{stripMarkdownToPlainText\(insight\)\}/],
    ['src/app/pos/dashboard/page.tsx', /\{stripMarkdownToPlainText\(insight\)\}/],
  ])('%s renders the insight through the plain-text contract', (file, re) => {
    expect(code(file)).toMatch(re)
  })
})
