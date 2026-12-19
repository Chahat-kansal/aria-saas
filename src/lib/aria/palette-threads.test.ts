import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { matchThreadTitles, mergeThreadHits, threadHref, askHref, needsFullLoad, paletteTerms } from './palette-threads'
import { readThreadId } from './thread-session'

const root = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'

const threads = [
  { id: A, title: 'Christmas trading plan', last_message_at: '2026-12-01T00:00:00Z', pinned_at: null },
  { id: B, title: 'Oat milk order — Kirkwood', last_message_at: '2026-12-10T00:00:00Z', pinned_at: null },
  { id: C, title: 'Christmas roster', last_message_at: '2026-11-01T00:00:00Z', pinned_at: '2026-11-02T00:00:00Z' },
  { id: 'not-a-uuid', title: 'Christmas junk', last_message_at: null },
]

describe('PARITY-15A phase 1 · ⌘K finds a past Ask thread', () => {
  it('matches a PARTIAL word in the title — the full-text index cannot', () => {
    const hits = matchThreadTitles(threads, 'christ')
    expect(hits.map(h => h.id)).toEqual([C, A])   // pinned first, then most recent
  })

  it('every term must appear; case-insensitive', () => {
    expect(matchThreadTitles(threads, 'OAT kirk').map(h => h.id)).toEqual([B])
    expect(matchThreadTitles(threads, 'oat christmas')).toEqual([])
  })

  it('under two characters lists nothing rather than everything', () => {
    expect(matchThreadTitles(threads, 'c')).toEqual([])
    expect(matchThreadTitles(threads, '   ')).toEqual([])
    expect(paletteTerms('a bc')).toEqual(['bc'])
  })

  it('a non-UUID id can never become a row (it could not open)', () => {
    expect(matchThreadTitles(threads, 'junk')).toEqual([])
    expect(mergeThreadHits([], [{ id: 'x', title: 't', snippet: 's' }])).toEqual([])
  })

  it('merges title hits with full-text hits, title first, one row per thread', () => {
    const merged = mergeThreadHits(matchThreadTitles(threads, 'christmas'), [
      { id: A, title: 'Christmas trading plan', snippet: 'dup' },
      { id: B, title: 'Oat milk order — Kirkwood', snippet: '…we close for Christmas on the 25th…', pinned: false },
    ])
    expect(merged.map(h => h.id)).toEqual([C, A, B])
    expect(merged[2].detail).toContain('close for Christmas')
    expect(merged[1].detail).toBe('Title match')
  })

  it('the thread link round-trips through the SAME reader the Ask surface restores from', () => {
    const href = threadHref(A)!
    expect(href).toBe(`/dashboard/ask-aria?c=${A}`)
    expect(readThreadId(href.slice(href.indexOf('?')))).toBe(A)
    expect(threadHref('nope')).toBeNull()
  })

  it('"Ask Aria this" goes to the main Ask brain via ?q=, never empty', () => {
    expect(askHref('  what sold best?  ')).toBe('/dashboard/ask-aria?q=' + encodeURIComponent('what sold best?'))
    expect(askHref('   ')).toBeNull()
  })

  it('from the Ask surface itself a thread link needs a full load (restore runs once, on mount)', () => {
    expect(needsFullLoad('/dashboard/ask-aria', threadHref(A)!)).toBe(true)
    expect(needsFullLoad('/dashboard', threadHref(A)!)).toBe(false)
    expect(needsFullLoad('/dashboard/ask-aria', '/dashboard/staff')).toBe(false)
  })
})

describe('PARITY-15A phase 1 · the palette is wired, not just the helpers', () => {
  const BAR = code(read('src/components/aria/AriaCommandBar.tsx'))
  const SHELL = code(read('src/components/dashboard/DashboardShell.tsx'))

  it('reads both existing thread routes (no new thread route)', () => {
    expect(BAR).toContain("fetch('/api/aria/ask/history')")
    expect(BAR).toContain("fetch('/api/aria/ask/search?q=' + encodeURIComponent(q))")
  })

  it('renders thread rows into the list the owner arrows through', () => {
    expect(BAR).toMatch(/\.\.\.threadRows,/)
    expect(BAR).toContain('items.map((r, i)')
    expect(BAR).toContain('const r = items[selectedIdx]')
  })

  it('selecting a thread navigates via go(), which honours needsFullLoad', () => {
    expect(BAR).toMatch(/if \(needsFullLoad\(pathname, href\)\) window\.location\.assign\(href\)/)
    expect(BAR).toContain('go((result as NavResult | ActionResult | ThreadResult | AskResult).href)')
  })

  it('a phone can open the palette — the mobile top bar dispatches the open event the bar listens for', () => {
    expect(SHELL).toContain('new Event(OPEN_COMMAND_EVENT)')
    expect(BAR).toContain('window.addEventListener(OPEN_COMMAND_EVENT, onOpen)')
  })
})
