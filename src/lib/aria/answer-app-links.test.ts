import { describe, it, expect } from 'vitest'
import { linkifyAppPaths, isAppPath, appPathLabel } from './answer-app-links'

describe('linkifyAppPaths (ASK-MOBILE-3 B)', () => {
  it('turns the three live raw paths into labelled links', () => {
    const live = 'Add your range (/pos/products), ring a sale on the till (/pos/terminal) and import history (/dashboard/import-data).'
    expect(linkifyAppPaths(live)).toBe(
      'Add your range ([open Products](/pos/products)), ring a sale on the till ([open POS Terminal](/pos/terminal)) and import history ([open Import data](/dashboard/import-data)).')
  })
  it('leaves no bare "(/app/path)" behind', () => {
    const out = linkifyAppPaths('See (/pos/products) and ( /dashboard/import-data )')
    expect(out).not.toMatch(/(?<!\])\(\s*\/(pos|dashboard)\/[a-z-]+\s*\)/)
  })
  it('never touches an existing markdown link, code, or non-app brackets', () => {
    const keep = [
      '[Products](/pos/products)',
      'run `curl (/pos/products)` here',
      '```\nGET (/pos/products)\n```',
      'Oat milk is $4.50 (/L) and $40 (/wk)',
      'Contains (gluten-free) and ($12.50)',
      'see (/api/aria/ask)',
      'odd (//evil.example/x)',
    ]
    for (const k of keep) expect(linkifyAppPaths(k)).toBe(k)
  })
  it('is idempotent', () => {
    const once = linkifyAppPaths('go (/pos/products)')
    expect(linkifyAppPaths(once)).toBe(once)
  })
})

describe('isAppPath / appPathLabel', () => {
  it('accepts app roots only', () => {
    expect(isAppPath('/pos/products')).toBe(true)
    expect(isAppPath('/dashboard/import-data')).toBe(true)
    expect(isAppPath('/api/aria/ask')).toBe(false)
    expect(isAppPath('//evil.example')).toBe(false)
    expect(isAppPath('https://x.y/pos')).toBe(false)
    expect(isAppPath(undefined)).toBe(false)
    // FIX-ROUND-5 P1 — a plain ?key=value lands a setup step on its control; richer queries are still refused
    expect(isAppPath('/dashboard/settings?guide=set_hours')).toBe(true)
    expect(isAppPath('/dashboard/settings?guide=a%2Fb')).toBe(false)
    expect(isAppPath('/dashboard/settings?next=https://evil.example')).toBe(false)
    expect(isAppPath('/api/aria/ask?x=1')).toBe(false)
  })
  it('labels from the product map, else humanises', () => {
    expect(appPathLabel('/pos/products')).toBe('Products')
    expect(appPathLabel('/dashboard/import-data')).toBe('Import data')
  })
})

describe('wiring', () => {
  it('the Ask Aria answer renderer runs every answer through linkifyAppPaths and treats app links in-place', async () => {
    const { readFileSync } = await import('fs')
    const src = readFileSync('src/components/ask-aria-ax/AnswerMarkdown.tsx', 'utf8')
    expect(src).toContain('linkifyAppPaths(toClipboardMarkdown(text))')
    expect(src).toContain('isAppPath(href)')
  })
})
