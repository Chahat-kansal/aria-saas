import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

// M209 — the crawler, the checks and the three timed jobs, against a pretend website. Nothing leaves this machine.
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
const { crawlSite, readPage } = await import('./crawler')
const { analyzePage, computeHealthScore, crossPageIssues, fixState } = await import('./audit')
const { extractKeywords } = await import('./keywords')

const html = (o: { title?: string; desc?: string; h1?: string; body?: string } = {}) => `<html><head><meta name="viewport" content="w"><link rel="canonical" href="x"><script type="application/ld+json">{}</script>${o.title === undefined ? '<title>Flat whites and brunch in Altona, Sip Cafe</title>' : o.title ? `<title>${o.title}</title>` : ''}<meta name="description" content="${o.desc ?? 'x'.repeat(130)}"></head><body><h1>${o.h1 ?? 'Coffee and brunch'}</h1>${o.body ?? '<p>' + 'word '.repeat(200) + '</p>'}</body></html>`
type Site = Record<string, { status?: number; body?: string; to?: string; type?: string } | 'down'>
let asked: string[]
function serve(site: Site) {
  asked = []
  vi.stubGlobal('fetch', async (u: string) => {
    asked.push(u)
    const p = site[u] ?? { status: 404, body: 'no' }
    if (p === 'down') throw new Error('ECONNREFUSED')
    return new Response(p.body ?? '', { status: p.to ? 301 : p.status ?? 200, headers: { 'content-type': p.type ?? 'text/html', ...(p.to ? { location: p.to } : {}) } })
  })
}
const S = 'https://sip.example'
afterEach(() => vi.unstubAllGlobals())
const crawl = (u = S) => crawlSite(u, { delayMs: 0 })

describe('the crawl', () => {
  it('follows its own links once, keeps robots.txt, and leaves files and other sites alone', async () => {
    serve({ [S + '/robots.txt']: { body: 'User-agent: *\nDisallow: /secret', type: 'text/plain' }, [S + '/']: { body: html({ body: '<a href="/menu?page=2">m</a><a href="/menu#top">m</a><a href="/secret/x">s</a><a href="/a' + '.pdf">p</a><a href="https://other.example/">o</a>' }) }, [S + '/menu']: { body: html() } })
    const r = await crawl()
    expect(r.pages.map(p => p.url)).toEqual([S + '/', S + '/menu']); expect(r.robotsFound).toBe(true)
    expect(asked.some(u => /secret|pdf|other/.test(u))).toBe(false)
  })
  it('never visits this server or a private network, typed or sent there by a page', async () => {
    serve({ [S + '/']: { to: 'http://169.254.169.254/latest/meta-data' } })
    for (const u of ['http://localhost:3000', '127.0.0.1', 'http://192.168.1.1/', 'file:///etc/passwd']) expect((await crawl(u)).pages).toEqual([])
    const r = await crawl(); expect(r.pages[0].httpStatus).toBe(0)
    expect(asked.every(u => u.startsWith(S))).toBe(true)
  })
  it('a page that is down is a finding, and is the only one for that page', async () => {
    serve({ [S + '/']: 'down' }); expect(analyzePage((await crawl()).pages[0]).map(i => i.issue_type)).toEqual(['broken_page'])
  })
})
describe('the checks', () => {
  const look = async (body: string) => { serve({ [S + '/']: { body } }); return analyzePage((await crawl()).pages[0]).map(i => i.issue_type) }
  it('a good page has nothing wrong; each fault is named', async () => {
    expect(await look(html())).toEqual([])
    expect(await look(html({ title: '' }))).toEqual(['missing_title']); expect(await look(html({ title: 'x'.repeat(70) }))).toEqual(['title_too_long'])
    expect(await look(html({ desc: 'x'.repeat(170) }))).toEqual(['meta_description_long'])
    expect(await look(html({ body: '<h4>deep</h4><img src=a><p>' + 'word '.repeat(200) }))).toEqual(['heading_skip', 'missing_alt_text'])
  })
  it('a title used twice, the score, and the words', async () => {
    serve({ [S + '/']: { body: html({ body: '<a href="/b">menu</a> sourdough pizza sourdough pizza' }) }, [S + '/b']: { body: html() } })
    const { pages } = await crawl()
    expect(crossPageIssues(pages).filter(i => i.issue_type === 'duplicate_title')).toHaveLength(2)
    expect(computeHealthScore([{ severity: 'critical' }, { severity: 'warning' }, { severity: 'info' }])).toBe(86); expect(computeHealthScore(Array(20).fill({ severity: 'critical' }))).toBe(0)
    expect(extractKeywords(pages).map(k => k.keyword)).toContain('sourdough pizza')
  })
  it('is the fix there? fixed, still, or not known: a page that is down proves nothing', async () => {
    serve({ [S + '/ok']: { body: html() }, [S + '/bad']: { body: html({ desc: 'x'.repeat(170) }) }, [S + '/err']: { status: 500, body: '' } })
    const [ok, bad, err] = await Promise.all(['/ok', '/bad', '/err'].map(p => readPage(S + p)))
    expect([fixState('missing_alt_text', ok), fixState('meta_too_long', bad), fixState('missing_alt_text', err), fixState('broken_link', err), fixState('broken_link', ok), fixState('duplicate_title', ok), fixState('thin_content', null)]).toEqual(['fixed', 'still', 'unknown', 'still', 'fixed', 'unknown', 'unknown'])
  })
})

describe('the timed jobs', () => {
  const req = new Request('http://x')
  beforeEach(() => { h.db = schemaDb({ seo_issues: [], seo_audits: [], seo_pages: [], seo_keywords: [], seo_keyword_history: [], businesses: [] } as never); vi.spyOn(console, 'log').mockImplementation(() => {}) })
  const applied = (id: string, issue_type: string, page_url: string, business_id = 'b1') => ({ id, business_id, issue_type, page_url, severity: 'warning', title: 't', detail: 'd', state: 'applied', applied_at: '2020-01-01T00:00:00Z' })
  const states = () => Object.fromEntries(h.db.tables.seo_issues.map(i => [i.id, i.state]))

  it('verify: what the page shows, and nothing it does not', async () => {
    serve({ [S + '/a']: { body: html() }, [S + '/c']: { status: 503 } })
    h.db.tables.seo_issues = [applied('fixed', 'missing_alt_text', S + '/a'), applied('still', 'missing_title', S + '/b'), applied('down', 'missing_alt_text', S + '/c'), applied('twice', 'duplicate_title', S + '/a')]
    const { GET } = await import('@/app/api/cron/seo-verify-fixes/route')
    expect(await (await GET(req)).json()).toMatchObject({ verified: 1, unknown: 3 })
    expect(states()).toEqual({ fixed: 'verified', still: 'applied', down: 'applied', twice: 'applied' }) // /b is a 404: whether it has a title is not known
  })
  it('crawl: every shop gets its turn, and a site that is down verifies nothing', async () => {
    const shops = Array.from({ length: 7 }, (_, i) => ({ id: 'b' + i, name: 'n', website: `https://s${i}.example`, is_active: true }))
    serve(Object.fromEntries(shops.map(s => [s.website + '/', s.id === 'b0' ? 'down' as const : { body: html() }])))
    h.db.tables.businesses = shops; h.db.tables.seo_issues = [applied('x', 'missing_alt_text', 'https://s0.example/', 'b0'), applied('y', 'missing_alt_text', 'https://s1.example/', 'b1')]
    const { GET } = await import('@/app/api/cron/seo-crawl/route')
    await GET(req); expect(states()).toMatchObject({ x: 'applied', y: 'verified' })
    await GET(req); expect(new Set(h.db.tables.seo_audits.map(a => a.business_id)).size).toBe(7)
  })
  it('a fault that came back after it was verified is said again', async () => {
    serve({ [S + '/']: { body: html({ title: '' }) } }); h.db.tables.businesses = [{ id: 'b1', website: S, is_active: true }]
    h.db.tables.seo_issues = [{ ...applied('old', 'missing_title', S + '/'), state: 'verified' }]
    await (await import('@/app/api/cron/seo-crawl/route')).GET(req)
    expect(h.db.tables.seo_issues.filter(i => i.issue_type === 'missing_title' && i.state === 'open')).toHaveLength(1)
  })
  it('place on Google: blocked is "not known" and the last place stays; really not there is not there', async () => {
    h.db.tables.businesses = [{ id: 'b1', website: 'sip.example' }]
    h.db.tables.seo_keywords = [{ id: 'k', business_id: 'b1', keyword: 'coffee altona', current_rank: 4, previous_rank: 6, last_checked_at: null }]
    const { GET } = await import('@/app/api/cron/seo-keyword-check/route'), g = (body: string, status = 200) => vi.stubGlobal('fetch', async () => new Response(body, { status }))
    g('', 429); expect(await (await GET(req)).json()).toMatchObject({ unknown: 1, keywords_checked: 0 }); expect(h.db.tables.seo_keywords[0]).toMatchObject({ current_rank: 4, previous_rank: 6 })
    g('<html>Before you continue</html>'); await GET(req); expect(h.db.tables.seo_keywords[0].current_rank).toBe(4)
    g('<a href="/url?q=https://a.example/&x"><a href="/url?q=https://www.sip.example/menu&x">'); await GET(req); expect(h.db.tables.seo_keywords[0]).toMatchObject({ current_rank: 2, previous_rank: 4 })
    g('<a href="/url?q=https://a.example/&x">'); await GET(req); expect(h.db.tables.seo_keywords[0].current_rank).toBeNull()
  })
})
