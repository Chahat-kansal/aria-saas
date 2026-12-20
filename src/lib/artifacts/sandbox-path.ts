// BRAIN-8 — the SEALED path: model-written HTML, rendered by Chromium inside the BRAIN-7 sandbox.
// Inert unless ARIA_SANDBOX=1 (isSandboxEnabled). When off, the engine uses the fixed templates.
//
// The model writes free-form HTML for full design freedom, but it never types a business number:
// it places <span data-fig="key">, <table data-table="key"> and <div data-chart="i"> markers, and
// bindModelHtml() (below, pure, tested) fills them from the ledger SERVER-SIDE before the page goes
// into the VM. Typed money/% in its text are replaced with "unknown". Scripts are removed unless the
// layout is a mini-app; external URLs are removed (the VM is deny-all anyway — belt and braces).

import { isSandboxEnabled } from '@/lib/sandbox/config'
import { renderHtmlInSandbox } from '@/lib/sandbox/render'
import type { LedgerEntry } from '@/lib/sandbox/ledger'
import type { ArtifactCheckIssue, ArtifactLedger, ArtifactSpec, SpecBlock } from './types'
import { esc, formatFigure, todayAu, UNKNOWN_TEXT } from './design/format'
import { resolvePalette } from './design/tokens'
import { blockHtml, type RenderContext } from './render/html'
import { scrubDietaryClaims, scrubModelText } from './guards'

export { isSandboxEnabled }

/** Fill markers, strip scripts (non-mini-app) and external refs, scrub typed figures. Pure. */
export function bindModelHtml(html: string, spec: ArtifactSpec, ledger: ArtifactLedger, issues: ArtifactCheckIssue[]): string {
  let out = String(html ?? '')
  if (spec.layout !== 'mini_app') out = out.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
  out = out.replace(/\s(src|href)\s*=\s*("|')\s*(https?:|\/\/)[^"']*\2/gi, '')
  out = out.replace(/@import\s+url\([^)]*\)\s*;?/gi, '')

  // Scrub typed figures and dietary claims in TEXT nodes only (never inside tags or style/script).
  out = out.replace(/(<(style|script)[\s\S]*?<\/\2>)|>([^<]+)</gi, (m, block: string | undefined, _t: string | undefined, text: string | undefined) => {
    if (block) return m
    const a = scrubDietaryClaims(text ?? '')
    for (const r of a.removed) issues.push({ code: 'allergen_claim', detail: 'removed a dietary/allergen claim from the design: "' + r.slice(0, 120) + '"' })
    const b = scrubModelText(a.text)
    for (const r of b.removed) issues.push({ code: 'unverified_figure', detail: 'removed a typed figure "' + r + '" from the design' })
    return '>' + b.text + '<'
  })

  const ctx: RenderContext = { ledger, issues, palette: resolvePalette(spec.theme).palette, businessName: ledger.business_name, dateText: todayAu(ledger.tz ?? undefined) }
  out = out.replace(/<span\b[^>]*\bdata-fig\s*=\s*"([a-z][a-z0-9_]{0,63})"[^>]*>[\s\S]*?<\/span>/gi, (_m, key: string) => {
    const f = ledger.figures[key]
    if (!f) { issues.push({ code: 'unknown_key', detail: 'the design referenced a figure that does not exist: ' + key }); return '<span class="fig unknown">' + UNKNOWN_TEXT + '</span>' }
    if (f.value === null) issues.push({ code: 'unknown_figure', detail: f.label + ' is unknown (no verified figure)' })
    return '<span class="fig' + (f.value === null ? ' unknown' : '') + '" data-fig="' + esc(key) + '">' + esc(formatFigure(f)) + '</span>'
  })
  out = out.replace(/<table\b[^>]*\bdata-table\s*=\s*"([a-z][a-z0-9_]{0,63})"[^>]*>[\s\S]*?<\/table>/gi, (_m, key: string) => {
    if (!ledger.tables[key]) { issues.push({ code: 'unknown_key', detail: 'the design referenced a table that does not exist: ' + key }); return '' }
    return blockHtml({ type: 'table', table: key, limit: 40 }, ctx)
  })
  const charts = spec.blocks.concat((spec.slides ?? []).flatMap(s => s.blocks)).filter((b): b is Extract<SpecBlock, { type: 'chart' }> => b.type === 'chart')
  out = out.replace(/<div\b[^>]*\bdata-chart\s*=\s*"(\d{1,2})"[^>]*>[\s\S]*?<\/div>/gi, (_m, i: string) => {
    const b = charts[Number(i)]
    if (!b) { issues.push({ code: 'unknown_key', detail: 'the design referenced chart ' + i + ', which the spec does not have' }); return '' }
    return blockHtml(b, ctx, { chartW: 720, chartH: 300 })
  })
  return out
}

/** The ledger as the BRAIN-7 sandbox's ledger.json (window.ledger inside the VM). */
export function sandboxLedgerEntries(ledger: ArtifactLedger): LedgerEntry[] {
  return Object.values(ledger.figures)
    .filter(f => typeof f.value !== 'string' || f.value.length <= 2000)
    .map(f => ({ key: f.key, value: f.value, unit: f.unit, source: f.source_id, asOf: f.as_of ?? undefined }))
}

export interface SandboxRender { ok: boolean; pdf: Buffer | null; png: Buffer | null; error: string | null; cost_usd: number | null }

export async function renderBoundHtmlInSandbox(businessId: string, html: string, ledger: ArtifactLedger, spec: ArtifactSpec): Promise<SandboxRender> {
  const landscape = spec.layout === 'dashboard'
  const r = await renderHtmlInSandbox({
    businessId, html, ledger: sandboxLedgerEntries(ledger),
    options: { format: spec.layout === 'poster' ? 'A3' : 'A4', landscape, width: spec.layout === 'deck' ? 1280 : 1000, height: 3500, fullPage: false },
  })
  const cost = r.run?.cost ? r.run.cost.usd : null
  return { ok: r.status === 'ok', pdf: r.pdf, png: r.png, error: r.status === 'ok' ? null : (r.error ?? r.status), cost_usd: cost }
}
