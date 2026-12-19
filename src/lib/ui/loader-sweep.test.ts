// FIX-SWEEP-B (20 Dec 2026) — the follow-up loader sweep FIX-MOBILE-2 listed: four dashboard pages whose
// reads swallowed failures (RULE 7) into an empty state ("No drafts yet", "No shift reports yet", A$0) or
// a permanent "Loading…". The pages are client components with no render harness here, so this is a
// source rail: each page reads through loadJson, offers Retry, and no longer carries the swallow shapes.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
  // comments mention the old shapes on purpose; strip them before asserting
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')

const PAGES: Array<{ file: string; urls: string[] }> = [
  { file: 'app/dashboard/community/profile/page.tsx', urls: ['/api/community/owner/profile', '/api/community/owner/highlights'] },
  { file: 'app/dashboard/community/marketer/page.tsx', urls: ['/api/community/owner/marketer/plan', '/api/community/owner/marketer/rules'] },
  { file: 'app/dashboard/ad-network/page.tsx', urls: ['/api/pos/ad-campaigns'] },
  { file: 'app/dashboard/social/page.tsx', urls: ["'/api/pos/products'", '`/api/social/posts?business_id=${businessId}`'] },
  { file: 'components/dashboard/social/ContentCalendar.tsx', urls: ['`/api/social/posts?business_id=${businessId}&from=', '`/api/social/posts?business_id=${businessId}&status=draft`'] },
  { file: 'app/dashboard/shift-reports/page.tsx', urls: ['/api/pos/shift-reports?limit=60', '/api/pos/shift-reports/labour-this-week', '/api/pos/shift-reports/staff-hours'] },
]

describe.each(PAGES)('$file', ({ file, urls }) => {
  const src = read(file)
  it('imports the shared loader', () => {
    expect(src).toContain("import { loadJson } from '@/lib/ui/load-json'")
  })
  it.each(urls)('reads %s through loadJson', url => {
    const found = src.indexOf(url)
    expect(found).toBeGreaterThan(-1)
    const i = /^['`]/.test(url) ? found + 1 : found
    // the loadJson( call must open within the 120 chars before the URL literal
    expect(src.slice(Math.max(0, i - 120), i)).toMatch(/loadJson<[^>]*>\(\s*[`']$|loadJson<[\s\S]*>\(\s*[`']$/)
  })
  it('offers Retry on a failed read', () => {
    expect(src).toMatch(/>Retry</)
  })
  it('does not swallow a failed GET into an empty result', () => {
    expect(src).not.toMatch(/\.catch\(\(\) => \{\}\)\s*\n?\s*\.finally/)
    expect(src).not.toMatch(/\.then\(r => r\.json\(\)\)\.then\(d => \{ setStaff/)
    expect(src).not.toMatch(/catch \(e\) \{ console\.error\(e\) \}/)
  })
})

describe('ad network never shows A$0 for revenue it could not read', () => {
  const src = read('app/dashboard/ad-network/page.tsx')
  it('month revenue starts unknown and renders "—" while unknown', () => {
    expect(src).toContain('useState<number | null>(null)')
    expect(src).toMatch(/monthRevenue === null \? '—'/)
  })
})
