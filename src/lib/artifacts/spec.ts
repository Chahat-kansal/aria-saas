// BRAIN-8 — the spec: what the model writes. Pure validation/normalisation; no I/O.
//
// The model returns JSON. Nothing it returns is trusted: every field is re-read here into a closed
// shape (unknown block types dropped, strings capped, enums defaulted), so a template never sees a
// value it was not written for. Figures appear ONLY as references — `{{fig:key}}` inline, or a key
// in a kpis/chart/table block — and code substitutes the ledger's value at render time.

import {
  ARTIFACT_KINDS, ARTIFACT_LAYOUTS, isArtifactSize, isDedicatedLayout,
  type ArtifactKind, type ArtifactLayout, type ArtifactSpec, type ArtifactTheme, type SpecBlock, type SpecSlide,
} from './types'
import { PALETTES } from './design/tokens'

const MAX_TEXT = 2000
const MAX_BLOCKS = 60
const MAX_SLIDES = 30
const MAX_ITEMS = 30

/** `{{fig:key}}` — the ONLY way prose may carry a business number. */
export const FIG_RE = /\{\{\s*fig:([a-z][a-z0-9_]{0,63})\s*\}\}/g

export function figureRefs(text: string): string[] {
  return [...String(text ?? '').matchAll(FIG_RE)].map(m => m[1]!)
}

function str(v: unknown, max = MAX_TEXT): string {
  return typeof v === 'string' ? v.replace(/\s+\n/g, '\n').trim().slice(0, max) : ''
}
function oneOf<T extends string>(v: unknown, list: readonly T[], dflt: T): T {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : dflt
}
function keys(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(k)).slice(0, MAX_ITEMS) : []
}

export function normaliseBlock(raw: unknown): SpecBlock | null {
  if (!raw || typeof raw !== 'object') return null
  const b = raw as Record<string, unknown>
  switch (b.type) {
    case 'heading': { const text = str(b.text, 200); if (!text) return null; const lv = Number(b.level); return { type: 'heading', text, level: lv === 1 || lv === 3 ? lv : 2 } }
    case 'paragraph': { const text = str(b.text); return text ? { type: 'paragraph', text } : null }
    case 'bullets': { const items = Array.isArray(b.items) ? b.items.map(i => str(i, 400)).filter(Boolean).slice(0, MAX_ITEMS) : []; return items.length ? { type: 'bullets', items } : null }
    case 'kpis': { const figures = keys(b.figures).slice(0, 8); return figures.length ? { type: 'kpis', figures } : null }
    case 'table': { const table = keys([b.table])[0]; if (!table) return null; const limit = Math.min(200, Math.max(1, Math.floor(Number(b.limit) || 20))); return { type: 'table', table, columns: keys(b.columns), limit, title: str(b.title, 160) || undefined } }
    case 'chart': {
      const chart = oneOf(b.chart, ['bar', 'line', 'pie'] as const, 'bar')
      const table = keys([b.table])[0]
      const figures = keys(b.figures)
      if (!table && figures.length === 0) return null
      return { type: 'chart', chart, title: str(b.title, 160) || undefined, table, x: keys([b.x])[0], y: keys([b.y])[0], figures: figures.length ? figures : undefined }
    }
    case 'callout': { const text = str(b.text, 600); return text ? { type: 'callout', text, tone: oneOf(b.tone, ['info', 'good', 'warn'] as const, 'info') } : null }
    case 'menu_section': { const title = str(b.title, 120); if (!title) return null; return { type: 'menu_section', title, table: keys([b.table])[0], category: str(b.category, 120) || undefined, note: str(b.note, 300) || undefined } }
    case 'quote': { const text = str(b.text, 600); return text ? { type: 'quote', text, by: str(b.by, 120) || undefined } : null }
    case 'divider': return { type: 'divider' }
    case 'signature': return { type: 'signature', name: str(b.name, 120) || undefined, role: str(b.role, 120) || undefined }
    default: return null
  }
}

function normaliseTheme(raw: unknown, layout: ArtifactLayout): ArtifactTheme {
  const t = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const accent = typeof t.accent === 'string' && /^#?[0-9a-f]{6}$/i.test(t.accent.trim()) ? (t.accent.trim().startsWith('#') ? t.accent.trim() : '#' + t.accent.trim()) : undefined
  return {
    palette: oneOf(t.palette, Object.keys(PALETTES) as ArtifactTheme['palette'][], 'aria'),
    accent,
    density: oneOf(t.density, ['airy', 'balanced', 'compact'] as const, layout === 'dashboard' ? 'compact' : 'balanced'),
    headline_scale: oneOf(t.headline_scale, ['normal', 'large', 'xl'] as const, layout === 'poster' ? 'xl' : 'normal'),
  }
}

export const LAYOUT_FOR_KIND: Record<ArtifactKind, ArtifactLayout> = {
  document: 'report', pdf: 'report', slides: 'deck', spreadsheet: 'dashboard', chart: 'dashboard',
  mini_app: 'mini_app', image: 'poster', menu: 'menu', other: 'one_pager',
}

/** Re-read whatever the model returned into a closed ArtifactSpec. Never throws. */
export function normaliseSpec(raw: unknown, fallback: { kind: ArtifactKind; layout?: ArtifactLayout; title: string }): ArtifactSpec {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const kind = oneOf(s.kind, ARTIFACT_KINDS, fallback.kind)
  const wanted = oneOf(s.layout, ARTIFACT_LAYOUTS, fallback.layout ?? LAYOUT_FOR_KIND[kind])
  // PARITY-7/8 — the board / live-numbers / tool-app layouts have their own pipelines; a spec may not
  // switch itself into one (or out of one) — the caller's layout stands.
  const layout = isDedicatedLayout(wanted) && wanted !== fallback.layout ? (fallback.layout ?? LAYOUT_FOR_KIND[kind]) : wanted
  const blocks = (Array.isArray(s.blocks) ? s.blocks : []).map(normaliseBlock).filter((b): b is SpecBlock => !!b).slice(0, MAX_BLOCKS)
  const slides: SpecSlide[] = (Array.isArray(s.slides) ? s.slides : []).slice(0, MAX_SLIDES).map(r => {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>
    return {
      title: str(o.title, 160),
      subtitle: str(o.subtitle, 240) || undefined,
      blocks: (Array.isArray(o.blocks) ? o.blocks : []).map(normaliseBlock).filter((b): b is SpecBlock => !!b).slice(0, 8),
      notes: str(o.notes, 1200) || undefined,
    }
  }).filter(sl => sl.title || sl.blocks.length)
  const gaps = Array.isArray(s.gaps) ? s.gaps.map(g => str(g, 300)).filter(Boolean).slice(0, 10) : []
  let blocked: ArtifactSpec['blocked'] = null
  if (s.blocked && typeof s.blocked === 'object') {
    const bl = s.blocked as Record<string, unknown>
    const reason = str(bl.reason, 600)
    if (reason) blocked = { status: oneOf(bl.status, ['needs_input', 'unable'] as const, 'needs_input'), reason }
  }
  return {
    version: 1,
    kind,
    layout,
    title: str(s.title, 160) || fallback.title,
    subtitle: str(s.subtitle, 300) || undefined,
    audience: str(s.audience, 160) || undefined,
    theme: normaliseTheme(s.theme, layout),
    blocks,
    slides: layout === 'deck' ? slides : undefined,
    size: isArtifactSize(s.size) && (layout === 'poster' || layout === 'menu' || layout === 'reel') ? s.size : undefined,
    gaps,
    blocked,
  }
}

/** Every ledger key a spec references (inline and structural). */
export function specFigureKeys(spec: ArtifactSpec): { figures: string[]; tables: string[] } {
  const figures = new Set<string>(), tables = new Set<string>()
  const walk = (blocks: SpecBlock[]) => {
    for (const b of blocks) {
      if (b.type === 'kpis') b.figures.forEach(k => figures.add(k))
      if (b.type === 'chart') { b.figures?.forEach(k => figures.add(k)); if (b.table) tables.add(b.table) }
      if (b.type === 'table' && b.table) tables.add(b.table)
      if (b.type === 'menu_section' && b.table) tables.add(b.table)
      const texts = b.type === 'paragraph' || b.type === 'callout' || b.type === 'quote' || b.type === 'heading' ? [b.text] : b.type === 'bullets' ? b.items : []
      texts.forEach(t => figureRefs(t).forEach(k => figures.add(k)))
    }
  }
  walk(spec.blocks)
  for (const sl of spec.slides ?? []) { walk(sl.blocks); figureRefs(sl.title).forEach(k => figures.add(k)) }
  figureRefs(spec.title).forEach(k => figures.add(k))
  if (spec.subtitle) figureRefs(spec.subtitle).forEach(k => figures.add(k))
  return { figures: [...figures], tables: [...tables] }
}
