import { describe, it, expect, vi } from 'vitest'
import type { ArtifactCheckIssue, ArtifactSpec } from '../types'
import { brandKitFromRows, applyBrandKit, brandFontFamilyParam } from './brand-kit'
import { PALETTES } from './tokens'
import { sizeRules, sizePx, viewportFor, reelSceneCss, sceneWindows, freezeReelHtml, frameTimes, REEL_SECONDS } from './sizes'
import { renderArtifactHtml } from '../render/html'
import { checkRenderedText, htmlToText } from '../guards'
import { detectArtifactRequest, detectArtifactSize } from '../kinds'
import { normaliseSpec } from '../spec'
import { sizedHtml, renderAtSize } from './render-size'
import type { ArtifactLedger } from '../types'

const LEDGER: ArtifactLedger = {
  business_id: 'ff5055a0-c351-4ada-817a-1804961035f3', business_name: 'Sip Café', tz: 'Australia/Melbourne', generated_at: '2026-12-20T03:00:00Z', unknown: [],
  figures: { revenue_7d: { key: 'revenue_7d', label: 'Revenue — last 7 days', value: 4446.9, unit: 'AUD', source_id: 'dashboard', as_of: '2026-12-20' } },
  tables: {
    price_list: {
      key: 'price_list', label: 'Price list (from your products)', source_id: 'pos_products', as_of: '2026-12-20T03:00:00Z',
      columns: [{ key: 'product', label: 'Item', unit: 'text' }, { key: 'category', label: 'Category', unit: 'text' }, { key: 'price', label: 'Price', unit: 'AUD' }, { key: 'allergens', label: 'Allergens', unit: 'text' }],
      rows: [{ product: 'Flat white', category: 'Coffee', price: 5, allergens: null }, { product: 'Banana bread', category: 'Food', price: 6.5, allergens: 'gluten, egg' }],
    },
  },
}

/**
 * PARITY-7 P1 (C6, D6) — the brand kit is applied to every artifact; one design prints at every
 * platform size; prices on a menu or sign come only from pos_products; the model cannot add
 * dietary claims. P2 (C9) timing helpers are pure and tested here too.
 */

const theme = { palette: 'aria', density: 'balanced', headline_scale: 'normal' } as const
const KIT = brandKitFromRows({ name: 'Sip Café', logo_url: 'https://cdn.example.com/sip.png' }, { accent: '#8C3B1F', font: 'Playfair Display', logoEmoji: '☕' })

const POSTER: ArtifactSpec = {
  version: 1, kind: 'image', layout: 'poster', title: 'Flat white Fridays', theme: { ...theme }, gaps: [], blocked: null,
  blocks: [
    { type: 'paragraph', text: 'Every Friday. Only $3 and 100% vegan, gluten free and nut free.' },
    { type: 'menu_section', title: 'Coffee', table: 'price_list', category: 'Coffee' },
  ],
}

describe('brand kit — read from the owner\'s own settings, unusable values dropped', () => {
  it('keeps an https logo, a real hex and a Menu Builder font; names each source', () => {
    expect(KIT).toMatchObject({ name: 'Sip Café', logoUrl: 'https://cdn.example.com/sip.png', accent: '#8C3B1F', font: 'Playfair Display', logoEmoji: '☕' })
    expect(KIT.sources).toHaveLength(3)
  })
  it('drops an http/javascript logo, a non-colour accent and an unknown font', () => {
    const k = brandKitFromRows({ name: '  ', logo_url: 'javascript:alert(1)' }, { accent: 'red', font: 'Comic Sans' })
    expect(k).toMatchObject({ name: null, logoUrl: null, accent: null, font: null })
    expect(brandKitFromRows({ logo_url: 'http://x.example/a.png' }, null).logoUrl).toBeNull()
    // Sip's live logo is an app-relative path (read 21 Dec 2026): resolved against the app's https base only.
    expect(brandKitFromRows({ logo_url: '/cx/sip-logo.png' }, null, 'https://ariaos.site/').logoUrl).toBe('https://ariaos.site/cx/sip-logo.png')
    expect(brandKitFromRows({ logo_url: '/cx/sip-logo.png' }, null, null).logoUrl).toBeNull()
    expect(brandKitFromRows({ logo_url: '/' + '/evil.example/x' + '.png' }, null, 'https://ariaos.site').logoUrl).toBeNull()
    expect(brandKitFromRows({ logo_url: '/cx/../../etc' }, null, 'https://ariaos.site').logoUrl).toBeNull()
  })
  it('applies the accent only when it clears 3:1 on the page, and says why when it does not', () => {
    const ok = applyBrandKit(PALETTES.aria, KIT)
    expect(ok.palette.accent).toBe('#8C3B1F'); expect(ok.notes).toEqual([])
    expect(ok.palette.displayFont).toMatch(/Playfair Display/)
    const pale = applyBrandKit(PALETTES.aria, { ...KIT, accent: '#FAFAF0' })
    expect(pale.palette.accent).toBe(PALETTES.aria.accent); expect(pale.notes[0]).toMatch(/too light/)
    expect(applyBrandKit(PALETTES.aria, KIT, '#1D3FD1').palette.accent).toBe(PALETTES.aria.accent) // the owner's asked-for look wins
  })
  it('loads the brand font from Google Fonts only for a Menu Builder font that is not already loaded', () => {
    expect(brandFontFamilyParam('Playfair Display')).toBe('family=Playfair+Display:ital,wght@0,400..700;1,400..700')
    expect(brandFontFamilyParam('Inter')).toBeNull(); expect(brandFontFamilyParam('Evil"Font')).toBeNull()
  })
  it('every rendered page carries the logo, the brand accent and the brand font', () => {
    const issues: ArtifactCheckIssue[] = []
    const html = renderArtifactHtml(POSTER, LEDGER, issues, { brand: KIT }).html
    expect(html).toContain('<img class="mlogo" src="https://cdn.example.com/sip.png"')
    expect(html).toContain('#8C3B1F'); expect(html).toContain('Playfair+Display')
    const menu = renderArtifactHtml({ ...POSTER, kind: 'menu', layout: 'menu' }, LEDGER, [], { brand: KIT }).html
    expect(menu).toContain('class="menu-logo"')
    const noBrand = renderArtifactHtml(POSTER, LEDGER, [], {}).html
    expect(noBrand).not.toContain('mlogo"'); expect(noBrand).not.toContain('#8C3B1F')
  })
})

describe('signage and menus — prices only from pos_products, no model dietary claims', () => {
  it('a sign prints the product price from price_list and replaces the model\'s typed $3 / 100% with "unknown"', () => {
    const issues: ArtifactCheckIssue[] = []
    const html = renderArtifactHtml(POSTER, LEDGER, issues, { brand: KIT }).html
    const text = htmlToText(html)
    expect(text).toContain('Flat white'); expect(text).toContain('A$5.00')
    expect(text).not.toContain('$3'); expect(text).not.toContain('100%')
    expect(text).not.toMatch(/vegan|gluten free|nut free/i)
    expect(checkRenderedText(text, LEDGER).filter(i => i.code === 'unverified_figure')).toEqual([])
    expect(issues.map(i => i.code)).toEqual(expect.arrayContaining(['allergen_claim']))
  })
})

describe('one design, every size (D6)', () => {
  it('names the canvas and zooms the design to it', () => {
    expect(sizeRules({ layout: 'poster', size: 'ig_story' })).toContain('@page{size:1080px 1920px;margin:0}')
    expect(sizeRules({ layout: 'poster', size: 'a_frame' })).toContain('@page{size:594mm 841mm;margin:0}')
    expect(sizeRules({ layout: 'poster' })).toBe('')
    expect(sizeRules({ layout: 'report', size: 'ig_story' })).toBe('') // documents keep their own page
    expect(sizeRules({ layout: 'reel' })).toContain('1080px 1920px') // reels default to a story canvas
    expect(sizePx('a4')).toEqual({ width: 794, height: 1123 })
    expect(viewportFor({ layout: 'menu', size: 'table_talker' })).toEqual({ width: 559, height: 794 })
  })
  it('the same saved design + saved figures render at any size with no model call', async () => {
    const spec = normaliseSpec({ ...POSTER }, { kind: 'image', layout: 'poster', title: 'x' })
    const render = vi.fn(async () => ({ pdf: Buffer.from('%PDF'), png: Buffer.from([0x89]) }))
    const files: Record<string, Buffer> = { 'spec.json': Buffer.from(JSON.stringify(spec)), 'ledger.json': Buffer.from(JSON.stringify(LEDGER)) }
    const out = await renderAtSize({ businessId: LEDGER.business_id, artifactId: 'a', versionNo: 1, size: 'ig_post' }, { download: async (_b, _a, _v, n) => files[n] ?? null, loadBrandKit: async () => KIT, render })
    expect(out.ok).toBe(true)
    expect(render).toHaveBeenCalledWith(expect.stringContaining('1080px 1350px'), { width: 1080, height: 1350 })
    if (out.ok) expect(htmlToText(out.html)).toContain('A$5.00')
    const deck = await renderAtSize({ businessId: LEDGER.business_id, artifactId: 'a', versionNo: 1, size: 'ig_post' }, { download: async (_b, _a, _v, n) => n === 'spec.json' ? Buffer.from(JSON.stringify({ ...spec, layout: 'deck' })) : files[n]!, loadBrandKit: async () => KIT, render })
    expect(deck).toMatchObject({ ok: false, status: 422 })
  })
  it('sizedHtml applies the size even when the saved spec had none', () => {
    expect(sizedHtml(POSTER, LEDGER, 'fb_post', KIT, [])).toContain('1200px 630px')
  })
})

describe('"make me a …" — signage and sizes', () => {
  it('claims A-frames, table talkers and shop signs as laid-out posters', () => {
    expect(detectArtifactRequest('make me an A-frame sign for our Christmas hours')).toMatchObject({ kind: 'image', layout: 'poster' })
    expect(detectArtifactRequest('can you design a table talker for the flat white deal')).toMatchObject({ layout: 'poster' })
    expect(detectArtifactRequest('make a specials board for this week')?.layout).toBe('menu')
    expect(detectArtifactRequest('Make me a poster for our sale')).toBeNull() // still the image fast-path
  })
  it('reads the size the owner named', () => {
    expect(detectArtifactSize('A-frame for the footpath')).toBe('a_frame')
    expect(detectArtifactSize('make it an instagram story')).toBe('ig_story')
    expect(detectArtifactSize('for our IG feed')).toBe('ig_post')
    expect(detectArtifactSize('make a poster for the window')).toBeNull()
    expect(detectArtifactSize('an instagram post please')).toBe('ig_post')
    expect(detectArtifactSize('print it A3')).toBe('a3')
  })
  it('the spec keeps a size only on poster/menu/reel', () => {
    expect(normaliseSpec({ layout: 'poster', size: 'ig_story' }, { kind: 'image', layout: 'poster', title: 't' }).size).toBe('ig_story')
    expect(normaliseSpec({ layout: 'report', size: 'ig_story' }, { kind: 'pdf', layout: 'report', title: 't' }).size).toBeUndefined()
    expect(normaliseSpec({ layout: 'poster', size: 'billboard' }, { kind: 'image', layout: 'poster', title: 't' }).size).toBeUndefined()
  })
  it('the writer cannot switch a document into a dedicated pipeline layout', () => {
    expect(normaliseSpec({ layout: 'board' }, { kind: 'pdf', layout: 'report', title: 't' }).layout).toBe('report')
  })
})

describe('reel timing (P2) — pure CSS on --t', () => {
  it('splits 15 s across the scenes; the last holds to the end', () => {
    const w = sceneWindows(5)
    expect(w[0]).toEqual({ start: 0, end: 3 }); expect(w[4]!.end).toBe(REEL_SECONDS + 1)
    expect(reelSceneCss(3)).toContain('.scene.s2{opacity:clamp(0, min(calc((var(--t) - 10) / .4)')
  })
  it('freezes a reel at a time for stills and frames; frame times cover 15 s', () => {
    expect(freezeReelHtml('<html><head></head><body></body></html>', 2)).toContain('<style id="aria-reel-freeze">:root{animation:none!important;--t:2.000}</style></head>')
    const ft = frameTimes(10)
    expect(ft).toHaveLength(150); expect(ft.at(-1)).toBe(14.9)
  })
})

describe('engine — the brand kit on a real run', () => {
  it('a brand colour too light to read is not used, and the note says so (status unchanged)', async () => {
    const { createArtifact } = await import('../engine')
    const heads: Record<string, Record<string, unknown>> = {}
    const o = await createArtifact({ businessId: LEDGER.business_id, userId: null, conversationId: null, request: 'make me an A-frame sign', kind: 'image', layout: 'poster', title: 'Sign' }, {
      ledgerSources: { products: async () => [{ id: 'p1', name: 'Flat white', price: 5, category: 'Coffee', allergens: null }] },
      writeSpec: async () => ({ spec: { ...POSTER, blocks: [{ type: 'menu_section', title: 'Coffee', table: 'price_list', category: 'Coffee' }] }, error: null }),
      critiquePage: async () => ({ ok: true, issues: [], checked: true }),
      renderInProcess: vi.fn(async () => ({ pdf: Buffer.from('%PDF'), png: Buffer.from([0x89]) })),
      sandboxEnabled: () => false, freeDesign: () => false, persistLedger: async () => 'stored',
      loadBrandKit: async () => brandKitFromRows({ name: 'Sip Café' }, { accent: '#1d9bf0', font: 'Inter' }), // Sip's live accent: 2.87:1
      store: {
        createHead: async () => 'a', nextVersionNo: async () => 1,
        uploadVersionFiles: async (_b, _a, n, fs) => fs.map(f => ({ name: f.name, path: 'x/' + f.name, bytes: f.bytes.length, sha256: 'a'.repeat(64), mime: f.mime })),
        insertVersion: async () => 'v1', updateHead: async (_b, _a, p) => { heads.a = { ...p } },
      },
    })
    expect(o.status).toBe('ready')
    expect(o.statusNote).toMatch(/brand colour #1d9bf0 is too light/)
    expect(o.html).not.toContain('#1d9bf0')
    expect(o.html).toContain('A$5.00')
  })
  it('the size the owner named is applied when the writer chose none', async () => {
    const { createArtifact } = await import('../engine')
    const render = vi.fn(async (_h: string, _l: string, _v?: { width: number; height: number } | null) => ({ pdf: Buffer.from('%PDF'), png: Buffer.from([0x89]) }))
    const o = await createArtifact({ businessId: LEDGER.business_id, userId: null, conversationId: null, request: 'make me an A-frame sign for coffee', kind: 'image', layout: 'poster', title: 'Sign' }, {
      ledgerSources: {}, writeSpec: async () => ({ spec: { ...POSTER, blocks: [{ type: 'paragraph', text: 'Open 7am' }] }, error: null }),
      critiquePage: async () => ({ ok: true, issues: [], checked: true }), renderInProcess: render, sandboxEnabled: () => false, freeDesign: () => false, persistLedger: async () => 'stored',
      loadBrandKit: async () => KIT,
      store: { createHead: async () => 'a', nextVersionNo: async () => 1, uploadVersionFiles: async (_b, _a, _n, fs) => fs.map(f => ({ name: f.name, path: 'x/' + f.name, bytes: 1, sha256: 'a'.repeat(64), mime: f.mime })), insertVersion: async () => 'v1', updateHead: async () => undefined },
    })
    expect(o.html).toContain('@page{size:594mm 841mm;margin:0}')
    expect(render.mock.calls[0]![2]).toEqual({ width: 2245, height: 3179 })
  })
})

