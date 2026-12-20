// PARITY-7 P1 (C6/D6) — re-render one saved version at another print/platform size. No model call:
// the version's own spec.json and ledger.json (the figures it was made with) + the brand kit, through
// the same template and the same deterministic checks.

import type { ArtifactCheckIssue, ArtifactLayout, ArtifactLedger, ArtifactSize, ArtifactSpec } from '../types'
import { renderArtifactHtml } from '../render/html'
import { checkRenderedText, htmlToText } from '../guards'
import { downloadArtifactFile } from '../store'
import { loadBrandKit, type BrandKit } from './brand-kit'
import { freezeReelHtml, viewportFor } from './sizes'

export const SIZEABLE_LAYOUTS: readonly ArtifactLayout[] = ['poster', 'menu', 'reel']

export interface RenderAtSizeDeps {
  download?: typeof downloadArtifactFile
  loadBrandKit?: (businessId: string) => Promise<BrandKit>
  render?: (html: string, view: { width: number; height: number }) => Promise<{ pdf: Buffer; png: Buffer | null }>
}

export type RenderAtSizeResult =
  | { ok: true; html: string; pdf: Buffer; png: Buffer | null; issues: ArtifactCheckIssue[] }
  | { ok: false; status: 404 | 409 | 422; error: string }

/** Pure part: the page for a spec at a size (exported for tests). */
export function sizedHtml(spec: ArtifactSpec, ledger: ArtifactLedger, size: ArtifactSize, brand: BrandKit | null, issues: ArtifactCheckIssue[], tz?: string): string {
  const sized: ArtifactSpec = { ...spec, size }
  const html = renderArtifactHtml(sized, ledger, issues, { brand, tz }).html
  issues.push(...checkRenderedText(htmlToText(html), ledger))
  return spec.layout === 'reel' ? freezeReelHtml(html, 1.2) : html
}

export async function renderAtSize(p: { businessId: string; artifactId: string; versionNo: number; size: ArtifactSize }, deps: RenderAtSizeDeps = {}): Promise<RenderAtSizeResult> {
  const dl = deps.download ?? downloadArtifactFile
  const [specBuf, ledgerBuf] = await Promise.all([
    dl(p.businessId, p.artifactId, p.versionNo, 'spec.json'),
    dl(p.businessId, p.artifactId, p.versionNo, 'ledger.json'),
  ])
  if (!specBuf || !ledgerBuf) return { ok: false, status: 404, error: 'That version has no saved design to resize' }
  let spec: ArtifactSpec, ledger: ArtifactLedger
  try { spec = JSON.parse(specBuf.toString('utf8')) as ArtifactSpec; ledger = JSON.parse(ledgerBuf.toString('utf8')) as ArtifactLedger }
  catch { return { ok: false, status: 409, error: 'That version\'s saved design could not be read' } }
  if (!SIZEABLE_LAYOUTS.includes(spec.layout)) return { ok: false, status: 422, error: 'Only posters, signs, menus and reels come in print and social sizes' }
  let brand: BrandKit | null = null
  try { brand = await (deps.loadBrandKit ?? loadBrandKit)(p.businessId) } catch (e) { console.error('[artifacts/sizes] brand kit:', (e as Error).message) }
  const issues: ArtifactCheckIssue[] = []
  const html = sizedHtml(spec, ledger, p.size, brand, issues, ledger.tz ?? undefined)
  const view = viewportFor({ layout: spec.layout, size: p.size })!
  const render = deps.render ?? (async (h: string, v: { width: number; height: number }) => {
    const { renderHtmlInProcess } = await import('@/lib/aria/deliverable-pdf')
    return renderHtmlInProcess(h, { preferCSSPageSize: true, javaScriptEnabled: false, png: true, viewport: v, margin: { top: '0', bottom: '0', left: '0', right: '0' }, pngMaxHeight: Math.max(400, v.height) })
  })
  const r = await render(html, view)
  return { ok: true, html, pdf: r.pdf, png: r.png, issues }
}
