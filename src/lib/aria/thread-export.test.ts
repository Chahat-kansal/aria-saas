import { describe, it, expect } from 'vitest'
import { threadToMarkdown, threadToHtml, exportFilename, escapeHtml } from './thread-export'

const at = new Date('2026-12-20T03:00:00Z')
const input = {
  title: 'Top sellers this week',
  businessName: 'Sip Café',
  exportedAt: at,
  turns: [
    { role: 'user' as const, text: 'What sold best?' },
    { role: 'aria' as const, text: '| Item | Qty |\n|---|---|\n| Latte | 42 |', downloads: [{ filename: 'sales.xlsx', download_url: 'https://x.test/sales.xlsx' }] },
    { role: 'aria' as const, text: '', deliverableTitle: 'Weekly dashboard' },
    { role: 'aria' as const, text: '   ' },
    { role: 'aria' as const, text: 'Half an ans', incomplete: true },
  ],
}

describe('ASK-PARITY-1 P6 — export a conversation', () => {
  it('markdown keeps tables, files, reports and the stopped marker; skips empty turns', () => {
    const md = threadToMarkdown(input)
    expect(md.startsWith('# Top sellers this week\n')).toBe(true)
    expect(md).toContain('Sip Café')
    expect(md).toContain('| Latte | 42 |')
    expect(md).toContain('- [sales.xlsx](https://x.test/sales.xlsx)')
    expect(md).toContain('**Report:** Weekly dashboard')
    expect(md).toContain('_This answer was stopped before it finished._')
    expect((md.match(/^## Aria$/gm) ?? []).length).toBe(3)   // the whitespace-only turn is skipped
  })

  it('html escapes everything and never writes a non-http link', () => {
    const html = threadToHtml({ ...input, title: '<script>x</script>', turns: [
      { role: 'user', text: '<img src=x onerror=alert(1)>' },
      { role: 'aria', text: 'ok', downloads: [{ filename: 'bad', download_url: 'javascript:alert(1)' }, { filename: 'good.csv', download_url: 'https://x.test/g.csv' }] },
    ] })
    expect(html).not.toContain('<script>x')
    expect(html).not.toContain('<img src=x')
    expect(html).not.toContain('javascript:')
    expect(html).toContain('<a href="https://x.test/g.csv">good.csv</a>')
    expect(html).toContain('<li>bad</li>')
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(html).toContain('@page{size:A4')
  })

  it('names files from the title', () => {
    expect(exportFilename('Top sellers this week!', 'md')).toBe('ask-aria-top-sellers-this-week.md')
    expect(exportFilename('', 'html')).toBe('ask-aria-conversation.html')
    expect(escapeHtml('"a" & <b>')).toBe('&quot;a&quot; &amp; &lt;b&gt;')
  })
})
