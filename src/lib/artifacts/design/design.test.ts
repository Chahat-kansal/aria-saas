import { describe, it, expect } from 'vitest'
import { PALETTES, contrastRatio, resolvePalette, AA_BODY, AA_LARGE } from './tokens'
import { formatAud, formatDateAu, formatValue, UNKNOWN_TEXT } from './format'
import { chartFromTable, renderChartSvg } from './charts'
import { LEGACY_FONT_IMPORT, LEGACY_THEME_CSS } from '@/lib/aria/deliverables'

/**
 * BRAIN-8 P2 — the design system holds its promises: legible (WCAG AA) in every palette, Australian
 * formats, honest charts, and the legacy deliverable views re-skinned without touching their logic.
 */

describe('accessibility — every palette clears WCAG AA', () => {
  for (const p of Object.values(PALETTES)) {
    it(p.name + ': body, secondary text and text-on-primary', () => {
      expect(contrastRatio(p.ink, p.paper)!).toBeGreaterThanOrEqual(AA_BODY)
      expect(contrastRatio(p.ink, p.surface)!).toBeGreaterThanOrEqual(AA_BODY)
      expect(contrastRatio(p.muted, p.paper)!).toBeGreaterThanOrEqual(AA_BODY)
      expect(contrastRatio(p.primary, p.paper)!).toBeGreaterThanOrEqual(AA_LARGE) // headlines are large text
      expect(contrastRatio(p.onPrimary, p.primary)!).toBeGreaterThanOrEqual(AA_BODY) // cover / title-slide text
      expect(contrastRatio(p.warn, p.paper)!).toBeGreaterThanOrEqual(AA_BODY) // "unknown" must be readable
    })
  }
  it('a model-chosen accent that fails 3:1 on the page is refused, and the refusal is reported', () => {
    const r = resolvePalette({ palette: 'aria', accent: '#FFFF66' })
    expect(r.palette.accent).toBe(PALETTES.aria.accent)
    expect(r.accentRejected).toMatch(/contrast/)
    expect(resolvePalette({ palette: 'aria', accent: '#8C3B1F' }).palette.accent).toBe('#8C3B1F')
  })
})

describe('Australian formats', () => {
  it('A$ with separators and cents; dd/mm/yyyy; unknown is a word, never 0', () => {
    expect(formatAud(1234.5)).toBe('A$1,234.50')
    expect(formatAud(-5)).toBe('-A$5.00')
    expect(formatDateAu('2026-12-20T03:00:00Z')).toBe('20/12/2026')
    expect(formatValue(null, 'AUD')).toBe(UNKNOWN_TEXT)
    expect(formatValue(12.345, 'percent')).toBe('12.35%')
  })
})

describe('charts are server-rendered SVG of ledger values only', () => {
  const t = { key: 't', label: 'Revenue by day', source_id: 's', as_of: null, columns: [{ key: 'date', label: 'Day', unit: 'date' as const }, { key: 'revenue', label: 'Revenue', unit: 'AUD' as const }], rows: [{ date: '2026-12-19', revenue: 901.35 }, { date: '2026-12-20', revenue: null }] }
  it('a null is a gap, not a zero; an all-unknown series is not drawn', () => {
    const c = chartFromTable(t, 'bar')!
    expect(c.values).toEqual([901.35, null])
    expect(c.labels).toEqual(['19/12', '20/12'])
    const svg = renderChartSvg(c, PALETTES.aria, { width: 400, height: 200 })!
    expect(svg.startsWith('<svg')).toBe(true)
    expect(svg).not.toContain('A$') // axis unit is "AUD" so the page check never sees an unledgered money token
    expect(renderChartSvg({ ...c, values: [null, null] }, PALETTES.aria, { width: 400, height: 200 })).toBeNull()
  })
})

describe('legacy deliverable views — the new look, their logic untouched', () => {
  it('the font import leads the stylesheet (an @import anywhere else is ignored)', () => {
    expect(LEGACY_FONT_IMPORT.startsWith("@import url('https://fonts.googleapis.com/")).toBe(true)
  })
  it('every text colour the layer sets clears AA on the surface it sits on', () => {
    const pairs: [string, string, number][] = [
      ['#17231C', '#FBFAF6', AA_BODY], ['#17231C', '#FFFFFF', AA_BODY], ['#17231C', '#F6F8F4', AA_BODY],
      ['#4A5A50', '#FFFFFF', AA_BODY], ['#4A5A50', '#FBFAF6', AA_BODY], ['#5B6B61', '#FBFAF6', AA_BODY],
      ['#2D5240', '#FFFFFF', AA_BODY], ['#2D5240', '#F1F4EF', AA_BODY], ['#8A4B08', '#FFFFFF', AA_BODY], ['#FFFFFF', '#17231C', AA_BODY],
    ]
    for (const [fg, bg, min] of pairs) {
      expect(LEGACY_THEME_CSS.toUpperCase()).toContain(fg.toUpperCase())
      expect(contrastRatio(fg, bg)!, fg + ' on ' + bg).toBeGreaterThanOrEqual(min)
    }
  })
  it('no dark-theme text colour survives the layer', () => {
    for (const dark of ['color:#f0f0f5', 'color:#7FB897', 'color:rgba(255,255,255,0.2)']) expect(LEGACY_THEME_CSS).toContain('[style*="' + dark)
  })
})
