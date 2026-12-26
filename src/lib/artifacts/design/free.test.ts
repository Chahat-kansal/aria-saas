// FREE-DESIGN-1 — a page the model designed is cleaned, filled from the records by code, and changed in place.
import { describe, expect, it, vi } from 'vitest'
import { applyPatch, bindDesign, cleanCss, designCatalogue, DIRECTIONS, PRO_DIRECTIONS, fontLink, fromRecords, pageSize, pickDirections, readPatch, swapInSpec, swapWords, wantsFun, wantsNewLook } from './free'
import { LEDGER } from '../artifacts.test'
import { createArtifact, editArtifact, refreshArtifact, type EngineDeps } from '../engine'
import { resolvePalette } from './tokens'
import type { ArtifactCheckIssue, ArtifactSpec } from '../types'

const SPEC: ArtifactSpec = { version: 1, kind: 'pdf', layout: 'report', title: 'Week 3', theme: { palette: 'aria', density: 'balanced', headline_scale: 'normal' }, gaps: [], blocked: null, blocks: [{ type: 'paragraph', text: 'Our week' }, { type: 'chart', chart: 'bar', table: 'price_list', x: 'product', y: 'price' }] }
const PAGE = '<!DOCTYPE html><html data-look="receipt long tape" data-paper="#FFFFFF" data-ink="#111111" data-primary="#B3261E" data-accent="#1D3FD1" data-fonts="Bebas Neue, Karla, Evil Font"><head><style>h1{color:#B3261E}</style></head><body><h1>Our week</h1><p>We took <b data-fig="revenue_7d"></b></p>'
  + '<article class="it" data-each="price_list" data-where="category=Food"><h3 data-col="product"></h3><em data-col="price"></em><img data-photo><i data-bar="price"></i><u data-index></u></article><table data-table="price_list" data-columns="product,price"></table><div data-chart="0"></div></body></html>'
const bind = (html: string, over: { ownerWords?: string; ledger?: typeof LEDGER } = {}) => { const issues: ArtifactCheckIssue[] = []; return { ...bindDesign(html, SPEC, over.ledger ?? LEDGER, issues, { ownerWords: over.ownerWords }), issues } }

describe('filling a designed page', () => {
  it('prints figures, rows, bars, tables and charts from the records', () => {
    const { html, look, custom, fonts } = bind(PAGE)
    expect(html).toContain('A$4,446.90'); expect(html).toContain('Banana bread'); expect(html).toContain('A$6.50')
    expect((html.match(/class="it"/g) ?? []).length).toBe(LEDGER.tables.price_list!.rows.filter(r => r.category === 'Food').length)
    expect(html).toMatch(/width:100%/); expect(html).toMatch(/<th class="n">Price/); expect(html).toMatch(/<svg/)
    expect(look).toBe('receipt long tape'); expect(custom?.primary).toBe('#B3261E'); expect(fonts).toEqual(['Bebas Neue', 'Karla'])
    expect(html).toMatch(/family=Bebas\+Neue&amp;family=Karla:wght/); expect(html).not.toContain('data-each')
  })
  it('an unknown figure says unknown, never 0; a typed figure is refused unless the owner said it', () => {
    expect(bind('<html><body><b data-fig="labour_cost_7d"></b></body></html>').html).toMatch(/class="unknown">unknown</)
    const typed = '<html><body><p>Now 20% off, was $99</p></body></html>'
    expect(bind(typed).html).toContain('Now unknown off, was unknown')
    expect(bind(typed, { ownerWords: 'a poster saying 20% off' }).html).toContain('Now 20% off, was unknown')
  })
  it('an allergy claim is taken out, and the words around it keep their spaces', () => {
    const { html, issues } = bind('<html><body><p>Baked daily. All gluten-free.</p><p>one <b>two</b> three</p></body></html>')
    expect(html).toContain('Baked daily.'); expect(html).not.toMatch(/gluten/i); expect(html).toContain('one <b>two</b> three'); expect(issues[0]!.code).toBe('allergen_claim')
  })
})

describe('nothing in a designed page can run or reach out', () => {
  it('drops scripts, handlers, frames, links and web addresses, and locks the page', () => {
    const { html } = bind('<html><head><link rel="stylesheet" href="https://evil.example/x.css"><meta http-equiv="refresh" content="0;url=https://evil.example"><style>@import "https://evil.example/a.css";b{background:url(https://evil.example/p.png);mask:url(#m)}</style></head><body onload="x()"><script>fetch("/")</script><iframe src="https://evil.example"></iframe><img src="https://evil.example/t.gif" srcset="//evil.example/t.gif 2x"><a href="javascript:alert(1)">hi</a><svg><image xlink:href="https://evil.example/i.png"/><foreignObject><p>x</p></foreignObject></svg><form action="https://evil.example"><input></form></body></html>')
    expect(html).not.toMatch(/evil\.example|<script|<iframe|<form|<input|onload|javascript:|foreignObject|http-equiv="refresh"/i)
    expect(html).toContain('url(#m)')
    expect(html).toMatch(/<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'/)
  })
  it('cleanCss cannot close the style element', () => { expect(cleanCss('a{}</style><script>x</script>')).not.toMatch(/<\/?(style|script)/i) })
  it('an item photo is allowed only from its own host', () => {
    const ledger = structuredClone(LEDGER); ledger.tables.price_list!.rows[1]!.photo = 'https://images.unsplash.com/photo-1?w=4000'
    const { html } = bind(PAGE, { ledger })
    expect(html).toContain('https://images.unsplash.com/photo-1?w=480'); expect(html).toMatch(/img-src data: https:\/\/images\.unsplash\.com;/)
    expect((html.match(/<img /g) ?? []).length).toBe(1) // rows without a photo lose the empty frame
  })
})

describe('no two files alike', () => {
  it('skips looks used lately and changes with the seed', () => {
    const recent = PRO_DIRECTIONS.slice(0, 6).map(d => d.id + ' something')
    for (const s of [1, 2, 99]) { const got = pickDirections(recent, s).map(d => d.id); expect(new Set(got).size).toBe(4); expect(got.some(id => recent.some(r => r.includes(id)))).toBe(false) }
    expect(pickDirections([], 1).map(d => d.id)).not.toEqual(pickDirections([], 2).map(d => d.id))
  })
  // Founder, 26 Dec 2026: professional by default and still different each time; the fun ones only when the owner asks.
  it('is professional unless the owner asks for fun', () => {
    const pro = new Set(PRO_DIRECTIONS.map(d => d.id)), playful = new Set(DIRECTIONS.map(d => d.id))
    for (let s = 1; s < 40; s++) { expect(pickDirections([], s).every(d => pro.has(d.id))).toBe(true); expect(pickDirections([], s, 4, true).every(d => playful.has(d.id))).toBe(true) }
    for (const t of ['make a best sellers report', 'a poster for our fun run', 'our vintage wine list', 'Christmas trading hours sign', 'price list as a pdf']) expect(wantsFun(t), t).toBe(false)
    for (const t of ['a fun poster for Friday', 'chalkboard menu', 'something retro', '80s style flyer', 'be more creative with it']) expect(wantsFun(t), t).toBe(true)
    expect(wantsFun('a fun poster', 'make it more professional')).toBe(false); expect(wantsFun('sales report', 'make it playful')).toBe(true)
  })
  it('sizes, fonts, and colours that follow into Word and charts', () => {
    expect(pageSize({ layout: 'deck' })).toMatchObject({ width: 1280, height: 720 }); expect(pageSize({ layout: 'poster', size: 'ig_post' })).toMatchObject({ width: 1080, height: 1350 })
    expect(fontLink(['Nope'])).toBe('')
    const p = resolvePalette({ palette: 'aria', custom: { paper: '#FFFFFF', ink: '#111111', primary: '#F2B705', accent: '#1D3FD1', display: 'Anton', body: 'Karla' } }).palette
    expect(p).toMatchObject({ primary: '#F2B705', onPrimary: '#111111', officeFaces: { display: 'Anton', body: 'Karla' } })
  })
  it('knows a new look from a small change', () => {
    for (const s of ['Give it a completely new design. Keep what it says.', 'I don’t like the design'.replace('’', "'"), 'redesign it', 'a different style please']) expect(wantsNewLook(s), s).toBe(true)
    for (const s of ['bigger headline', 'change the design week heading to Friday', 'autumn colours']) expect(wantsNewLook(s), s).toBe(false)
  })
})

describe('changing words', () => {
  it('puts the owner’s words in the innermost place, and they may hold a figure', () => {
    const next = swapWords(PAGE, 'Our  week', 'Only $5 this week')!
    expect(next).toMatch(/<h1 data-owner="1">Only \$5 this week<\/h1>/); expect(bind(next).html).toContain('Only $5 this week')
  })
  it('will not write over a live figure or a record', () => {
    expect(swapWords(PAGE, 'We took', 'x')).toBeNull(); expect(swapWords(PAGE, 'Banana bread', 'x')).toBeNull()
    expect(fromRecords(LEDGER, 'Banana bread')).toBe(true); expect(fromRecords(LEDGER, 'A$4,446.90')).toBe(true); expect(fromRecords(LEDGER, 'Our week')).toBe(false)
  })
  it('a patch says what it really did', () => {
    const r = applyPatch(PAGE, readPatch({ edits: [{ find: 'Our week', replace: 'Hi' }, { find: 'not there', replace: 'x' }, 'junk'], css: 'h1{font-size:90px}' }))
    expect(r).toMatchObject({ applied: 2, missed: 1 }); expect(r.html).toContain('<style>h1{font-size:90px}</style></body>')
    expect(applyPatch(PAGE, readPatch({}))).toMatchObject({ applied: 0 })
  })
  it('the Word and Excel plan gets the same words', () => { expect(swapInSpec(SPEC, 'Our week', 'Hello')).toMatchObject({ hits: 1, spec: { blocks: [{ text: 'Hello' }, { table: 'price_list' }] } }) })
})

describe('the whole way through', () => {
  const AID = '11111111-1111-4111-8111-111111111111', BID = LEDGER.business_id
  const rig = (over: Partial<EngineDeps> = {}) => {
    const files: Record<string, Buffer> = {}, versions: Record<string, unknown>[] = []; let head: Record<string, unknown> = {}
    const deps: EngineDeps = {
      ledgerSources: { dashboard: async () => ({ rev7: 4446.9, rev30: 15000, revPrev7: 3954, revPrev30: 14000, txCount7: 212, lowStock: 0, daily: [], topProducts: [] }), products: async () => [{ id: 'p', name: 'Banana bread', price: 6.5, category: 'Food', allergens: null }] } as never,
      writeSpec: vi.fn(async () => ({ spec: { ...SPEC }, error: null })), critiquePage: vi.fn(async () => ({ ok: true, issues: [], checked: true })),
      writeDesign: vi.fn(async () => ({ html: PAGE, error: null })), patchDesign: vi.fn(async () => ({ patch: { edits: [], css: 'h1{font-size:90px}' }, error: null })), recentLooks: async () => ['swiss-grid red'],
      renderInProcess: vi.fn(async () => ({ pdf: Buffer.from('%PDF'), png: Buffer.from([1]) })), sandboxEnabled: () => false, freeDesign: () => true, persistLedger: async () => 'stored' as const,
      loadBrandKit: async () => ({ name: 'Sip', logoUrl: null, logoEmoji: null, accent: null, font: null, sources: [] }),
      store: { createHead: async () => AID, nextVersionNo: async () => versions.length + 1, readVersion: async () => ({ id: 'v-' + versions.length, version_no: versions.length }) as never,
        readHead: async () => ({ id: AID, business_id: BID, title: 't', task_prompt: 'make me a report', output_kind: 'pdf', status: 'ready', conversation_id: null, current_version_id: 'v', data_snapshot: null, ...head }) as never,
        uploadVersionFiles: async (_b, _a, n, fs) => fs.map(f => { files['v' + n + '/' + f.name] = f.bytes; return { name: f.name, path: 'p', bytes: f.bytes.length, sha256: '', mime: f.mime } }),
        insertVersion: async r => { versions.push(r); return 'v-' + r.version_no }, updateHead: async (_b, _a, p) => { head = { ...head, ...p } }, downloadArtifactFile: async (_b, _a, n, name) => files['v' + n + '/' + name] ?? null }, ...over,
    }
    return { deps, files, versions, head: () => head }
  }
  const make = (deps: EngineDeps) => createArtifact({ businessId: BID, userId: null, conversationId: null, request: 'make me a report', kind: 'pdf', title: 'R' }, deps)
  const edit = (deps: EngineDeps, instruction: string, swap?: { find: string; text: string; nth?: number }) => editArtifact({ businessId: BID, userId: null, artifactId: AID, instruction, swap }, deps)

  it('designs the page, remembers the look, and sends the size it is drawn at', async () => {
    const r = rig(), o = await make(r.deps)
    expect(o.status).toBe('ready'); expect(o.html).toContain('A$4,446.90')
    expect(r.head().data_snapshot).toMatchObject({ design: 'receipt long tape' })
    expect((r.deps.writeDesign as ReturnType<typeof vi.fn>).mock.calls[0]![0].recent).toEqual(['swiss-grid red'])
    expect((r.deps.renderInProcess as ReturnType<typeof vi.fn>).mock.calls[0]![2]).toMatchObject({ width: 794 })
    expect(String(r.files['v1/design.json'])).toContain('data-each')
  })
  it('new words need no model; a change is a small patch; a new look is a new page', async () => {
    const r = rig(); await make(r.deps)
    const a = await edit(r.deps, 'x', { find: 'Our week', text: 'Big week' })
    expect(a.ok && a.outcome.html).toContain('Big week'); expect(r.deps.patchDesign).not.toHaveBeenCalled(); expect(a.ok && a.outcome.spend.calls).toBe(0)
    const b = await edit(r.deps, 'bigger headline')
    expect(b.ok && b.outcome.html).toContain('font-size:90px'); expect(b.ok && b.outcome.html).toContain('Big week'); expect(r.deps.writeDesign).toHaveBeenCalledTimes(1)
    await edit(r.deps, 'Give it a completely new design. Keep what it says.')
    expect(r.deps.writeDesign).toHaveBeenCalledTimes(2); expect(r.deps.writeSpec).toHaveBeenCalledTimes(1)
    expect((r.deps.writeDesign as ReturnType<typeof vi.fn>).mock.calls[1]![0].recent[0]).toBe('receipt long tape')
  })
  it('refresh keeps the design and calls no model', async () => {
    const r = rig(); await make(r.deps)
    const o = await refreshArtifact({ businessId: BID, userId: null, artifactId: AID }, r.deps)
    expect(o.ok && o.outcome.html).toContain('A$4,446.90'); expect(r.deps.writeDesign).toHaveBeenCalledTimes(1); expect(r.deps.critiquePage).toHaveBeenCalledTimes(1)
  })
  // TYPE-OVER — this asserted a refusal ("those words come from your own records"). The founder typed over a row number twice
  // on 26 Dec 2026 and nothing changed. What the owner types on their own document now always lands.
  it('words that came from the records can be typed over, with no model, and stay after a refresh', async () => {
    const r = rig(); await make(r.deps)
    const o = await edit(r.deps, 'x', { find: 'Banana bread', text: 'Toast', nth: 1 })
    expect(o.ok && o.outcome.status).toBe('ready'); expect(r.deps.patchDesign).not.toHaveBeenCalled(); expect(o.ok && o.outcome.spend.calls).toBe(0)
    const page = o.ok ? o.outcome.html! : ''
    expect(page.match(/Banana bread/g)).toHaveLength(2); /* its card and its chart label */ expect(page).toMatch(/<h3[^>]*>Banana bread<\/h3>/); expect(page).toMatch(/<td data-owner="1">Toast<\/td>/)
    expect(o.ok && o.outcome.statusNote).toMatch(/Excel copies still show your recorded figures/)
    const f = await refreshArtifact({ businessId: BID, userId: null, artifactId: AID }, r.deps)
    expect(f.ok && f.outcome.html).toMatch(/Toast<\/td>/); expect(f.ok && f.outcome.html).toContain('A$4,446.90')
  })
  it('a figure can be typed over, and typed over again', async () => {
    const r = rig(); await make(r.deps)
    await edit(r.deps, 'x', { find: 'A$4,446.90', text: '$5,000' })
    const o = await edit(r.deps, 'x', { find: '$5,000', text: '$6,000' })
    expect(o.ok && o.outcome.html).toContain('$6,000'); expect(o.ok && o.outcome.html).not.toMatch(/4,446\.90|\$5,000/)
    const f = await refreshArtifact({ businessId: BID, userId: null, artifactId: AID }, r.deps)
    expect(f.ok && f.outcome.html).toContain('$6,000'); expect(f.ok && f.outcome.issues.filter(i => i.code === 'unverified_figure')).toEqual([])
  })
  it('"change X to Y" is done by code; a wish about looks still goes to the designer, told where the tapped words are', async () => {
    const r = rig(); await make(r.deps)
    const o = await edit(r.deps, 'Change Our week to Our best week')
    expect(o.ok && o.outcome.html).toContain('Our best week'); expect(r.deps.patchDesign).not.toHaveBeenCalled()
    await editArtifact({ businessId: BID, userId: null, artifactId: AID, instruction: 'make this bigger', tapped: { words: 'A$4,446.90', nth: 0 } }, r.deps)
    expect((r.deps.patchDesign as ReturnType<typeof vi.fn>).mock.calls[0]![0].instruction).toContain('<b data-fig="revenue_7d">')
  })
  it('no designer → the template, and the note says so', async () => {
    const r = rig({ writeDesign: vi.fn(async () => ({ html: null, error: 'busy' })) }), o = await make(r.deps)
    expect(o.html).toContain('class="cover"'); expect(o.statusNote).toMatch(/standard templates/); expect(r.files['v1/design.json']).toBeUndefined()
  })
  it('one look, one small fix, one more look: the page is never written twice', async () => {
    const r = rig({ critiquePage: vi.fn(async () => ({ ok: false, issues: ['cut off'], checked: true })) }); await make(r.deps)
    expect(r.deps.critiquePage).toHaveBeenCalledTimes(2); expect(r.deps.patchDesign).toHaveBeenCalledTimes(1); expect(r.deps.writeDesign).toHaveBeenCalledTimes(1)
  })
  it('when the cheap designer\'s page still looks wrong after its fix, Claude draws it, once, knowing why (DESIGN-ROUTER-1)', async () => {
    const writeDesign = vi.fn(async (p: { strong?: boolean }) => ({ html: p.strong ? PAGE.replace('Our week', 'Drawn again') : PAGE, error: null, by: (p.strong ? 'strong' : 'cheap') as 'strong' | 'cheap' }))
    const r = rig({ writeDesign: writeDesign as never, critiquePage: vi.fn(async () => ({ ok: false, issues: ['cut off'], checked: true })) }), o = await make(r.deps)
    expect(writeDesign).toHaveBeenCalledTimes(2)
    expect(writeDesign.mock.calls[1]![0]).toMatchObject({ strong: true, problems: ['cut off'] })
    expect(o.html).toContain('Drawn again')
  })
})

describe('what the outside designer is told (DESIGN-ROUTER-1)', () => {
  it('names every figure and table, and carries no amount and no product row', () => {
    const c = designCatalogue(LEDGER)
    expect(c).toContain('revenue_7d'); expect(c).toContain('price_list'); expect(c).toContain('rows per category')
    expect(c).not.toMatch(/4,?446|Banana bread|6\.50?/)
    for (const f of Object.values(LEDGER.figures)) if (typeof f.value === 'number' && Math.abs(f.value) >= 100) expect(c).not.toContain(String(f.value))
  })
})
