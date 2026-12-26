// BRAIN-8 P1 — THE ARTIFACT ENGINE. One pipeline for every "make me a …":
//
//   plan  → the writer model turns the request into a SPEC (structured JSON), shown only ledger keys
//   ledger→ every figure from the typed helpers, each with a source_id (data-ledger.ts), stored in
//           aria_evidence_ledger under one turn id = the version's evidence_turn_id
//   source→ SANDBOX ON:  the designer model writes free-form HTML; markers are bound to ledger values
//           by code; Chromium inside the sealed VM prints PDF + PNG (BRAIN-7)
//           SANDBOX OFF: fixed, tested templates render the spec (render/html.ts); the existing
//           in-process Chromium prints PDF + PNG with page JavaScript OFF — no model-written code runs
//   check → deterministic checks on the rendered text (raw tokens; every money/% on the page is in
//           the ledger) — final, never overruled by a model
//   look  → a vision pass judges layout/readability only (never numbers); the writer fixes the spec
//           (or the HTML); up to 3 rounds
//   files → DOCX / PPTX / XLSX / CSV in-process from the same spec + ledger (fixed templates)
//   save  → version row + private files under <business_id>/…; head row points at it
//   status→ ready / partial / unable / needs_input / failed, with a plain note whenever not ready
//
// The engine never throws to its caller for an artifact problem: every outcome is SAVED with an
// honest status. It throws only when it cannot even record the outcome (DB down) — RULE 7.

import type {
  ArtifactCheckIssue, ArtifactFormat, ArtifactKind, ArtifactLayout, ArtifactLedger, ArtifactSpec, ArtifactStatus, SourceKind,
} from './types'
import { FORMAT_MIME } from './types'
import { buildArtifactLedger, ledgerCatalogue, persistArtifactLedger, type LedgerSources } from './data-ledger'
import { renderArtifactHtml } from './render/html'
import { checkRenderedText, htmlToText } from './guards'
import { formatFigure } from './design/format'
import { specFigureKeys, LAYOUT_FOR_KIND } from './spec'
import { formatsFor, detectArtifactSize } from './kinds'
import { isDedicatedLayout } from './types'
import { runDedicated, dedicatedVersionData, type DedicatedKind } from './dedicated'
import { loadBrandKit, type BrandKit } from './design/brand-kit'
import { viewportFor, freezeReelHtml } from './design/sizes'
import { writeSpec, critiquePage, writeSourceHtml, writeDesign, patchDesign, type ModelSpend } from './writer'
import { applyPatch, bindDesign, designCatalogue, FREE_LAYOUTS, fromRecords, isFreeDesignOn, ownerFigures, pageSize, pickDirections, swapInSpec, swapWords, wantsFun, wantsNewLook } from './design/free'
import { plainSwap, reapplyTyped, typeOver, whereInPage } from './design/typed'
import { buildDocx, buildPptx, buildXlsx, buildCsv } from './export/office'
import { bindModelHtml, isSandboxEnabled, renderBoundHtmlInSandbox } from './sandbox-path'
import {
  createHead, readHead, readVersion, nextVersionNo, uploadVersionFiles, insertVersion, updateHead, downloadArtifactFile, recentLooks,
  type VersionFile,
} from './store'

export const MAX_LOOK_ROUNDS = 3

export interface EngineDeps {
  ledgerSources?: LedgerSources
  writeSpec?: typeof writeSpec
  critiquePage?: typeof critiquePage
  writeSourceHtml?: typeof writeSourceHtml
  /** FREE-DESIGN-1 — is the page designed from scratch? Default: on (ARIA_FREE_DESIGN=0 turns it off). */
  freeDesign?: () => boolean
  writeDesign?: typeof writeDesign
  patchDesign?: typeof patchDesign
  recentLooks?: typeof recentLooks
  renderInProcess?: (html: string, layout: ArtifactLayout, view?: { width: number; height: number; tall?: number } | null) => Promise<{ pdf: Buffer; png: Buffer | null }>
  /**
   * PARITY-7/8 — the model call for the dedicated pipelines (board draft, mini-app spec). Default: the
   * cheap-tier writer in dedicated.ts. Evals replay a recorded reply through it.
   */
  draftDedicated?: (p: { businessId: string; layout: 'board' | 'tool_app'; request: string; catalogue: string; prior?: Record<string, unknown> | null; instruction?: string | null }) => Promise<{ data: Record<string, unknown> | null; error: string | null; cost_cents?: number }>
  /** SIM-1 — the model call for a decision tool (default: decision-writer.ts). Evals replay replies through it. */
  draftDecision?: import('./mini-app/decision-writer').DraftDecision
  /** PARITY-7 P1 — the brand kit reader (default: businesses + the default Menu Builder config). */
  loadBrandKit?: (businessId: string) => Promise<BrandKit>
  sandboxEnabled?: () => boolean
  renderInSandbox?: typeof renderBoundHtmlInSandbox
  persistLedger?: typeof persistArtifactLedger
  store?: Partial<{
    createHead: typeof createHead; readHead: typeof readHead; readVersion: typeof readVersion; nextVersionNo: typeof nextVersionNo
    uploadVersionFiles: typeof uploadVersionFiles; insertVersion: typeof insertVersion; updateHead: typeof updateHead; downloadArtifactFile: typeof downloadArtifactFile
  }>
  now?: () => Date
  businessName?: string | null
  tz?: string
}

export interface ArtifactOutcome {
  artifactId: string
  versionId: string | null
  versionNo: number | null
  status: ArtifactStatus
  statusNote: string | null
  title: string
  kind: ArtifactKind
  formats: ArtifactFormat[]
  html: string | null
  lookRounds: number
  renderedBy: 'sandbox' | 'in_process' | 'none'
  spend: ModelSpend & { sandbox_usd: number }
  issues: ArtifactCheckIssue[]
}

async function defaultRenderInProcess(html: string, layout: ArtifactLayout, view?: { width: number; height: number; tall?: number } | null): Promise<{ pdf: Buffer; png: Buffer | null }> {
  const { renderHtmlInProcess } = await import('@/lib/aria/deliverable-pdf')
  const wide = layout === 'deck' ? 1280 : layout === 'dashboard' ? 1123 : 794
  // PARITY-7 P1 — a sized poster/menu/reel prints and screenshots at its own canvas.
  // A card or voucher is a small page: its picture is taken larger, or it would be too coarse to use.
  const sharp = view && (view.tall ?? view.height) <= 900 && view.width <= 800 ? (view.width < 450 ? 4 : 2) : 1
  if (view) return renderHtmlInProcess(html, { preferCSSPageSize: true, javaScriptEnabled: false, png: true, viewport: { width: view.width, height: view.height, ...(sharp > 1 ? { deviceScaleFactor: sharp } : {}) }, margin: { top: '0', bottom: '0', left: '0', right: '0' }, pngMaxHeight: Math.max(view.tall ?? view.height, 400) })
  return renderHtmlInProcess(html, { preferCSSPageSize: true, javaScriptEnabled: false, png: true, viewport: { width: wide, height: 1123 }, margin: { top: '0', bottom: '0', left: '0', right: '0' }, pngMaxHeight: layout === 'deck' ? 2200 : 3400 })
}

/** PARITY-7 P2 — the still a reel prints as (the title card, fully in). */
export const REEL_POSTER_T = 1.2

/** Plain-English status note from what actually happened. Pure (tested). */
export function decideStatus(p: {
  spec: ArtifactSpec | null
  writerError: string | null
  rendered: boolean
  pdfError: string | null
  issues: ArtifactCheckIssue[]
  lookOk: boolean | null
  usedSandboxFallback: string | null
}): { status: ArtifactStatus; note: string | null } {
  if (!p.spec) return { status: 'failed', note: 'Aria could not design this: ' + (p.writerError ?? 'the writer gave no answer') + '. Nothing was produced.' }
  if (p.spec.blocked) return { status: p.spec.blocked.status, note: p.spec.blocked.reason }
  if (!p.rendered) return { status: 'failed', note: 'The page could not be rendered.' }
  const notes: string[] = []
  const count = (code: ArtifactCheckIssue['code']) => p.issues.filter(i => i.code === code)
  const unverified = count('unverified_figure'), unknownFig = count('unknown_figure'), raw = count('raw_token')
  const unknownKey = count('unknown_key'), empty = count('empty_section'), allergen = count('allergen_claim')
  if (unverified.length) notes.push(unverified.length + ' figure' + (unverified.length > 1 ? 's' : '') + ' that could not be checked against your records ' + (unverified.length > 1 ? 'were' : 'was') + ' replaced with "unknown"')
  if (unknownFig.length) notes.push('not recorded yet, so shown as "unknown": ' + [...new Set(unknownFig.map(i => i.detail.replace(/ is unknown.*$/, '')))].slice(0, 5).join(', '))
  if (raw.length) notes.push('the page still shows a raw placeholder')
  if (unknownKey.length || empty.length) notes.push((unknownKey.length + empty.length) + ' section' + (unknownKey.length + empty.length > 1 ? 's' : '') + ' had no data and ' + (unknownKey.length + empty.length > 1 ? 'were' : 'was') + ' left out')
  if (allergen.length) notes.push('dietary/allergen wording was removed — only the allergens entered on each product are shown')
  if (p.spec.gaps.length) notes.push('missing: ' + p.spec.gaps.slice(0, 3).join('; '))
  if (p.pdfError) notes.push('the PDF could not be produced (' + p.pdfError.slice(0, 120) + ') — the page and other files are available')
  if (p.lookOk === false) notes.push('the layout review still had concerns after ' + MAX_LOOK_ROUNDS + ' rounds')
  const fallbackNote = p.usedSandboxFallback ? 'Designed with the standard templates (' + p.usedSandboxFallback + ').' : null
  if (notes.length) {
    const s = notes.join('; ')
    return { status: 'partial', note: (s.charAt(0).toUpperCase() + s.slice(1) + '.' + (fallbackNote ? ' ' + fallbackNote : '')).slice(0, 1500) }
  }
  const ready: string[] = []
  if (fallbackNote) ready.push(fallbackNote)
  if (p.lookOk === null) ready.push('Layout was not machine-reviewed this time.')
  return { status: 'ready', note: ready.length ? ready.join(' ') : null }
}

/** design.json, saved beside every version: the page with its markers still in it, so figures can be refreshed. */
export interface SavedDesign { html: string; owner: string[]; look: string | null }
const errNotFoundInPage = 'those words come from your own records (your products or figures), so change them there and then press Refresh figures'

interface RunInput {
  businessId: string
  userId: string | null
  conversationId: string | null
  request: string
  kind: ArtifactKind
  layout: ArtifactLayout
  /** Edit / refresh / revert start from a version's spec. */
  baseSpec?: ArtifactSpec | null
  editInstruction?: string | null
  /** FREE-DESIGN-1 — the page source this version starts from, and every word the owner has asked with. */
  baseDesign?: SavedDesign | null
  /** The owner's own new words for words they tapped: no model call. */
  swap?: { find: string; text: string; nth?: number } | null
  /** TYPE-OVER — the finished page the owner was looking at, and where in it they tapped. */
  shown?: string | null
  where?: string | null
  /** refresh / revert: keep the spec, re-pull the ledger, no writer call. */
  keepSpec?: boolean
  parentVersionId?: string | null
  createdBy: 'aria' | 'owner'
}

async function runPipeline(artifactId: string, input: RunInput, deps: EngineDeps): Promise<ArtifactOutcome> {
  const S = { createHead, readHead, readVersion, nextVersionNo, uploadVersionFiles, insertVersion, updateHead, downloadArtifactFile, ...(deps.store ?? {}) }
  const spend: ModelSpend & { sandbox_usd: number } = { cost_cents: 0, calls: 0, sandbox_usd: 0 }
  const began = Date.now()
  const issuesAll: ArtifactCheckIssue[] = []

  // 1. LEDGER
  const built = await buildArtifactLedger(input.businessId, { businessName: deps.businessName ?? null, conversationId: input.conversationId, sources: deps.ledgerSources, now: deps.now?.() })
  const ledger: ArtifactLedger = built.ledger
  const catalogue = ledgerCatalogue(ledger, formatFigure)

  // 1b. BRAND KIT (PARITY-7 P1) — applied to every page. A failed read is said, never hidden.
  let brand: BrandKit | null = null
  let brandNote: string | null = null
  try { brand = await (deps.loadBrandKit ?? loadBrandKit)(input.businessId) } catch (e) { brandNote = 'Your brand kit could not be read (' + (e as Error).message.slice(0, 100) + '), so the house style was used.'; console.error('[artifacts/engine] brand kit:', (e as Error).message) }
  const renderOpts = { businessName: deps.businessName, tz: deps.tz, now: deps.now?.(), brand }

  // 2. PLAN
  let spec: ArtifactSpec | null = null
  let writerError: string | null = null
  const designOn = (deps.freeDesign ?? isFreeDesignOn)()
  const redesign = !!input.editInstruction && !input.swap && !input.keepSpec && wantsNewLook(input.editInstruction)
  // A page that already has its own design is changed in place; only a new look starts again.
  const kept = input.baseDesign && designOn && !redesign ? input.baseDesign : null
  let designSource: string | null = kept?.html ?? null
  const ownerWords = [...(input.baseDesign?.owner ?? [input.request]), ...(input.keepSpec ? [] : [input.swap?.text ?? input.editInstruction ?? ''])].filter(Boolean)
  if ((input.keepSpec || kept || (redesign && input.baseDesign)) && input.baseSpec) spec = input.baseSpec
  else {
    const w = await (deps.writeSpec ?? writeSpec)({ businessId: input.businessId, request: input.request, kind: input.kind, layout: input.layout, catalogue, prior: input.baseSpec ?? null, editInstruction: input.editInstruction ?? null }, spend)
    spec = w.spec; writerError = w.error
    // PARITY-7 P1 — a size the owner named ("A-frame", "Instagram story") stands unless the writer chose one.
    if (spec && !spec.size && (spec.layout === 'poster' || spec.layout === 'menu' || spec.layout === 'reel')) {
      const named = detectArtifactSize(input.editInstruction || input.request)
      if (named) spec = { ...spec, size: named }
    }
  }

  if (spec && !spec.typed && input.baseSpec?.typed) spec = { ...spec, typed: input.baseSpec.typed }
  let lostWords: string[] = []
  const putBack = (page: string) => { const t = reapplyTyped(page, spec?.typed); lostWords = t.lost.map(x => x.text); return t }

  // 3–5. SOURCE → RENDER → CHECK → LOOK AND FIX
  let html: string | null = null
  let pdf: Buffer | null = null, png: Buffer | null = null, pdfError: string | null = null
  let lookOk: boolean | null = null
  let lookRounds = 0
  let renderedBy: ArtifactOutcome['renderedBy'] = 'none'
  let sourceKind: SourceKind = 'html'
  let usedSandboxFallback: string | null = null
  let roundIssues: ArtifactCheckIssue[] = []

  let look: string | null = null
  // TYPE-OVER — the owner's words go on the page they were looking at, exactly where they tapped. Nothing else moves: the
  // page is not filled in again, so no other figure changes under them.
  const over = spec && !spec.blocked && input.swap && input.shown ? typeOver(input.shown, input.swap.find, input.swap.text, input.swap.nth) : null
  if (spec && over && input.swap) {
    // Words of the page's own, there once, are changed in its source too, so later changes start from them.
    const own = over.typed.of === 1 && !!kept && swapWords(kept.html, input.swap.find, input.swap.text)
    const plan = over.typed.of === 1 ? swapInSpec(spec, input.swap.find, input.swap.text) : null
    if (own) { designSource = own; spec = plan!.spec }
    else if (!kept && plan?.hits) spec = plan.spec
    else spec = { ...spec, typed: [...(spec.typed ?? []), over.typed] }
    html = over.html; look = kept?.look ?? null; lookOk = true; renderedBy = 'in_process'
    try {
      const size = kept ? pageSize(spec) : null
      const r = await (deps.renderInProcess ?? defaultRenderInProcess)(spec.layout === 'reel' ? freezeReelHtml(html, REEL_POSTER_T) : html, spec.layout, size ? { width: size.width, height: size.height, tall: size.many ? size.height * 3 : size.height } : viewportFor(spec))
      pdf = r.pdf; png = r.png
    } catch (e) { pdfError = (e as Error).message }
  }
  if (spec && !spec.blocked && !html && (kept || (designOn && FREE_LAYOUTS.has(spec.layout) && !(deps.sandboxEnabled ?? isSandboxEnabled)() && !(input.keepSpec || input.swap || (input.createdBy === 'owner' && !redesign))))) {
    const mine = ownerFigures([...ownerWords, ...(spec.typed ?? []).map(t => t.text)].join(' \n '))
    const print = async (source: string) => {
      roundIssues = []
      const b = bindDesign(source, spec!, ledger, roundIssues, { brand, ownerWords: ownerWords.join(' \n '), now: deps.now?.() })
      b.html = putBack(b.html).html
      // A figure the owner typed is theirs; it is not "unverified".
      roundIssues.push(...checkRenderedText(htmlToText(b.html), ledger).filter(i => i.code !== 'unverified_figure' || ![...mine].some(d => d && i.detail.replace(/,/g, '').includes(d))))
      const size = pageSize(spec!)
      try {
        const r = await (deps.renderInProcess ?? defaultRenderInProcess)(b.html, spec!.layout, { width: size.width, height: size.height, tall: size.many ? size.height * 3 : size.height })
        pdf = r.pdf; png = r.png; pdfError = null
      } catch (e) { pdf = null; png = null; pdfError = (e as Error).message }
      html = b.html; look = b.look; renderedBy = 'in_process'
      if (b.custom) spec = { ...spec!, theme: { ...spec!.theme, custom: b.custom } }
    }
    if (kept && !input.keepSpec) {
      // ONE CHANGE. The owner's own words go straight in; anything else is a small patch to the page.
      let next: string | null = null, why: string | null = null
      if (input.swap) {
        next = swapWords(kept.html, input.swap.find, input.swap.text)
        if (!next && fromRecords(ledger, input.swap.find)) why = errNotFoundInPage
        else if (next) spec = swapInSpec(spec, input.swap.find, input.swap.text).spec
      }
      if (!next && !why) {
        const r = await (deps.patchDesign ?? patchDesign)({ businessId: input.businessId, html: kept.html, instruction: (input.editInstruction ?? '') + (input.where ? '\nIn the page source those words are the text inside: ' + input.where + '. A figure from the records is blank there until it is printed.' : ''), catalogue: designCatalogue(ledger) }, spend)
        const done = r.patch ? applyPatch(kept.html, r.patch) : null
        if (done?.applied) next = done.html
        else why = r.error ?? 'the change did not match anything on the page'
      }
      if (!next) { writerError = why; spec = null } else { designSource = next; await print(next); lookOk = true }
    } else if (kept) { await print(kept.html); lookOk = true } else {
      const recent = await (deps.recentLooks ?? recentLooks)(input.businessId).catch(e => { console.error('[artifacts/engine] recent looks:', (e as Error).message); return [] as string[] })
      const seen = [...(input.baseDesign?.look ? [input.baseDesign.look] : []), ...recent.filter(r => r !== input.baseDesign?.look)]
      const fun = wantsFun(input.request, input.editInstruction)
      const seed = parseInt(artifactId.replace(/\D/g, '').slice(0, 9) || '7', 10) + seen.length
      const brief = { businessId: input.businessId, request: input.request, spec, catalogue: designCatalogue(ledger), brand, directions: pickDirections(seen, seed, 4, fun), fun, recent: seen, instruction: input.editInstruction ?? null }
      const d = await (deps.writeDesign ?? writeDesign)(brief, spend)
      if (d.html) {
        designSource = d.html
        await print(d.html)
        // Look once, fix once with a small patch, look again. The whole page is never written twice.
        let lastProblems: string[] = []
        for (let round = 0; round < 2 && png; round++) {
          const seenPage = await (deps.critiquePage ?? critiquePage)({ businessId: input.businessId, png, layout: spec!.layout, title: spec!.title }, spend)
          lookRounds++
          if (!seenPage.checked) { lookOk = null; break }
          lookOk = seenPage.ok; lastProblems = seenPage.issues
          // The whole run has 300 s; a late fix would lose the page that is already good enough to hand over.
          if (seenPage.ok || round === 1 || Date.now() - began > 200_000) break
          const fix = await (deps.patchDesign ?? patchDesign)({ businessId: input.businessId, html: designSource!, instruction: seenPage.issues.map(x => '- ' + x).join('\n'), problems: true }, spend)
          const fixed: ReturnType<typeof applyPatch> | null = fix.patch ? applyPatch(designSource!, fix.patch) : null
          if (!fixed?.applied) break
          designSource = fixed.html
          await print(fixed.html)
        }
        // The cheap designer's page still looks wrong after its fix: Claude draws it once, if there is time to.
        if (lookOk === false && d.by === 'cheap' && Date.now() - began < 140_000) {
          const first = { source: designSource!, html, pdf, png, issues: roundIssues, spec, look }
          const again = await (deps.writeDesign ?? writeDesign)({ ...brief, strong: true, problems: lastProblems }, spend)
          if (again.html) {
            await print(again.html)
            if (pdf || !first.pdf) { designSource = again.html; lookOk = null } else { designSource = first.source; html = first.html; pdf = first.pdf; png = first.png; roundIssues = first.issues; spec = first.spec; look = first.look }
          }
        }
      } else usedSandboxFallback = 'the free-form designer failed: ' + (d.error ?? '').slice(0, 100)
    }
    issuesAll.push(...roundIssues)
  }

  if (spec && !spec.blocked && !html) {
    const sandboxOn = (deps.sandboxEnabled ?? isSandboxEnabled)()
    let modelHtml: string | null = null
    let pendingHtml: string | null = null
    for (let round = 0; round < MAX_LOOK_ROUNDS; round++) {
      roundIssues = []
      let pageHtml: string
      if (sandboxOn && spec.layout !== 'mini_app' && usedSandboxFallback === null) {
        const src = pendingHtml ? { html: pendingHtml, error: null } : await (deps.writeSourceHtml ?? writeSourceHtml)({ businessId: input.businessId, spec, catalogue }, spend)
        pendingHtml = null
        if (src.html) {
          modelHtml = src.html
          pageHtml = bindModelHtml(src.html, spec, ledger, roundIssues)
          const r = await (deps.renderInSandbox ?? renderBoundHtmlInSandbox)(input.businessId, pageHtml, ledger, spec)
          spend.sandbox_usd += r.cost_usd ?? 0
          if (r.ok) { pdf = r.pdf; png = r.png; pdfError = null; renderedBy = 'sandbox' }
          else { usedSandboxFallback = 'the sealed renderer failed: ' + (r.error ?? 'unknown error').slice(0, 100); modelHtml = null }
        } else usedSandboxFallback = 'the free-form designer failed: ' + (src.error ?? '').slice(0, 100)
        if (usedSandboxFallback) { roundIssues = []; pageHtml = renderArtifactHtml(spec, ledger, roundIssues, renderOpts).html }
      } else {
        pageHtml = renderArtifactHtml(spec, ledger, roundIssues, renderOpts).html
      }
      html = putBack(pageHtml!).html
      const typedFigures = ownerFigures((spec.typed ?? []).map(t => t.text).join(' \n '))
      roundIssues.push(...checkRenderedText(htmlToText(html), ledger).filter(i => i.code !== 'unverified_figure' || ![...typedFigures].some(d => d && i.detail.replace(/,/g, '').includes(d))))

      if (renderedBy !== 'sandbox' || usedSandboxFallback) {
        try {
          const printHtml = spec.layout === 'reel' ? freezeReelHtml(html, REEL_POSTER_T) : html
          const r = await (deps.renderInProcess ?? defaultRenderInProcess)(printHtml, spec.layout, viewportFor(spec))
          pdf = r.pdf; png = r.png; pdfError = null; renderedBy = 'in_process'
        } catch (e) { pdf = null; png = null; pdfError = (e as Error).message; renderedBy = 'in_process' }
      }

      // Look and fix — layout only. Interactive pages are not screenshotted with their script running
      // outside the sandbox, so they are not reviewed in the fallback (said in the status note).
      if (!png || (spec.layout === 'mini_app' && renderedBy !== 'sandbox')) { lookOk = null; break }
      const look = await (deps.critiquePage ?? critiquePage)({ businessId: input.businessId, png, layout: spec.layout, title: spec.title }, spend)
      lookRounds++
      if (!look.checked) { lookOk = null; break }
      if (look.ok) { lookOk = true; break }
      lookOk = false
      if (round === MAX_LOOK_ROUNDS - 1) break
      if (renderedBy === 'sandbox' && !usedSandboxFallback) {
        const src = await (deps.writeSourceHtml ?? writeSourceHtml)({ businessId: input.businessId, spec, catalogue, prior: modelHtml, critique: look.issues }, spend)
        if (!src.html) break
        pendingHtml = src.html // the next round renders the revised HTML instead of writing afresh
        continue
      }
      const fix = await (deps.writeSpec ?? writeSpec)({ businessId: input.businessId, request: input.request, kind: spec.kind, layout: spec.layout, catalogue, prior: spec, critique: look.issues }, spend)
      if (!fix.spec || fix.spec.blocked) break
      spec = { ...fix.spec, ...(spec.typed ? { typed: spec.typed } : {}) }
    }
    issuesAll.push(...roundIssues)
    if (renderedBy === 'sandbox' && !usedSandboxFallback) sourceKind = 'html'
  }

  const decided = decideStatus({ spec, writerError, rendered: !!html, pdfError, issues: issuesAll, lookOk, usedSandboxFallback })
  // A change that could not be made says why in its own words; nothing was "designed" and nothing was lost.
  if (kept && !spec && writerError) decided.note = writerError.charAt(0).toUpperCase() + writerError.slice(1) + '.'

  // 6. FILES
  if (lostWords.length && spec?.typed && html) { const now = lostWords; spec = { ...spec, typed: spec.typed.filter(t => !now.includes(t.text)) }; decided.note = (decided.note ? decided.note + ' ' : '') + 'What you typed (' + now.slice(0, 3).map(w => '“' + w.slice(0, 40) + '”').join(', ') + ') is not on this version, because the words under it have changed.' }
  if (spec?.typed?.length && html && formatsFor(spec.kind, true).some(f => f === 'docx' || f === 'xlsx' || f === 'pptx')) decided.note = (decided.note ? decided.note + ' ' : '') + 'The words you typed are on the PDF, picture and web page. The Word, PowerPoint and Excel copies still show your recorded figures.'

  const { figures: usedFigs, tables: usedTables } = spec ? specFigureKeys(spec) : { figures: [], tables: [] }
  const hasData = usedFigs.length + usedTables.length > 0
  const wanted = spec && html ? formatsFor(spec.kind, hasData) : []
  const files: VersionFile[] = []
  const fileErrors: string[] = []
  if (html) files.push({ name: 'artifact.html', bytes: Buffer.from(html, 'utf8'), mime: FORMAT_MIME.html })
  if (pdf) files.push({ name: 'artifact.pdf', bytes: pdf, mime: FORMAT_MIME.pdf })
  if (png) files.push({ name: 'artifact.png', bytes: png, mime: FORMAT_MIME.png })
  if (spec && html) {
    const office: Array<[ArtifactFormat, () => Promise<Buffer | string | null>]> = [
      ['docx', () => buildDocx(spec!, ledger, [], { businessName: deps.businessName, tz: deps.tz })],
      ['pptx', () => buildPptx(spec!, ledger, [], { businessName: deps.businessName, tz: deps.tz })],
      ['xlsx', () => buildXlsx(spec!, ledger, [])],
      ['csv', async () => buildCsv(spec!, ledger)],
    ]
    for (const [fmt, make] of office) {
      if (!wanted.includes(fmt)) continue
      try {
        const out = await make()
        if (out && out.length) files.push({ name: 'artifact.' + fmt, bytes: typeof out === 'string' ? Buffer.from(out, 'utf8') : out, mime: FORMAT_MIME[fmt] })
      } catch (e) { fileErrors.push(fmt.toUpperCase() + ': ' + (e as Error).message.slice(0, 100)) }
    }
  }
  const saved: SavedDesign | null = designSource && html && !usedSandboxFallback ? { html: designSource, owner: ownerWords.slice(-40), look } : null
  if (saved) files.push({ name: 'design.json', bytes: Buffer.from(JSON.stringify(saved), 'utf8'), mime: 'application/json' })
  if (spec) files.push({ name: 'spec.json', bytes: Buffer.from(JSON.stringify(spec), 'utf8'), mime: 'application/json' })
  files.push({ name: 'ledger.json', bytes: Buffer.from(JSON.stringify(ledger), 'utf8'), mime: 'application/json' })

  // 7. SAVE — evidence first (never throws), then files, then the version row, then the head.
  const persisted = await (deps.persistLedger ?? persistArtifactLedger)(built, input.businessId, input.conversationId)
  const evidenceTurnId = persisted === 'stored' ? built.turnId : null

  let status = decided.status
  let note = decided.note
  if (brandNote && (status === 'ready' || status === 'partial')) note = ((note ? note + ' ' : '') + brandNote).slice(0, 1500)
  // PARITY-7 P1 — a brand colour that was not used (too light to read) is said, without changing the status.
  const brandRefused = issuesAll.find(i => i.code === 'contrast' && /^your brand colour/.test(i.detail))
  if (brandRefused && (status === 'ready' || status === 'partial')) note = ((note ? note + ' ' : '') + brandRefused.detail.charAt(0).toUpperCase() + brandRefused.detail.slice(1) + '.').slice(0, 1500)
  if (fileErrors.length && (status === 'ready' || status === 'partial')) {
    status = 'partial'
    note = ((note ? note + ' ' : '') + 'Some files could not be made: ' + fileErrors.join('; ') + '.').slice(0, 1500)
  }

  let versionNo = await S.nextVersionNo(input.businessId, artifactId)
  let stored: Awaited<ReturnType<typeof uploadVersionFiles>> = []
  try {
    stored = await S.uploadVersionFiles(input.businessId, artifactId, versionNo, files)
  } catch (e) {
    // A version number taken by a concurrent edit → try the next one once; otherwise record honestly.
    if (/exists|duplicate/i.test((e as Error).message)) {
      versionNo = await S.nextVersionNo(input.businessId, artifactId)
      stored = await S.uploadVersionFiles(input.businessId, artifactId, versionNo, files).catch(err => { status = status === 'ready' ? 'partial' : status; note = ((note ? note + ' ' : '') + 'The files could not be saved: ' + (err as Error).message.slice(0, 160)).slice(0, 1500); return [] })
    } else {
      if (status === 'ready' || status === 'partial') status = 'partial'
      note = ((note ? note + ' ' : '') + 'The files could not be saved: ' + (e as Error).message.slice(0, 160)).slice(0, 1500)
    }
  }
  const main = stored.find(f => f.name === 'artifact.pdf') ?? stored.find(f => f.name === 'artifact.html') ?? null
  const formats = stored.map(f => f.name.replace(/^artifact\./, '')).filter((f): f is ArtifactFormat => (['pdf', 'png', 'html', 'docx', 'pptx', 'xlsx', 'csv', 'mp4', 'gif'] as string[]).includes(f))
  if (stored.length === 0 && (status === 'ready' || status === 'partial')) { status = 'failed'; note = note ?? 'Nothing could be saved.' }
  const sourceText = html && Buffer.byteLength(html) <= 1_048_576 ? html : null
  const sourcePath = !sourceText ? stored.find(f => f.name === 'artifact.html')?.path ?? stored.find(f => f.name === 'spec.json')?.path ?? null : null
  // The has_source CHECK: a ready/partial version must carry its source.
  if (!sourceText && !sourcePath && (status === 'ready' || status === 'partial')) { status = 'failed'; note = (note ? note + ' ' : '') + 'The source could not be saved.' }

  const versionId = await S.insertVersion({
    business_id: input.businessId, artifact_id: artifactId, version_no: versionNo, parent_version_id: input.parentVersionId ?? null,
    status, status_note: note, source_kind: sourceKind, source_text: sourceText, source_storage_path: sourcePath,
    render_path: main?.path ?? null, render_mime: main?.mime ?? null, render_bytes: main?.bytes ?? null, render_sha256: main?.sha256 ?? null,
    evidence_turn_id: evidenceTurnId, edit_instruction: input.editInstruction ?? null, created_by: input.createdBy, created_by_user: input.userId,
  })

  // A FAILED change leaves the head on its last good version (the failed version is still recorded).
  if (!(input.createdBy === 'owner' && status === 'failed')) await S.updateHead(input.businessId, artifactId, {
    status, status_note: note,
    title: spec?.title ?? undefined,
    output_kind: spec?.kind ?? input.kind,
    kind_detail: formats.join(',') || null,
    current_version_id: versionId,
    render_html: html,
    error_message: status === 'failed' ? (note ?? 'failed').slice(0, 500) : null,
    data_snapshot: {
      engine: 'brain-8', version_no: versionNo, formats, layout: spec?.layout ?? input.layout, rendered_by: renderedBy, look_rounds: lookRounds, ...(saved ? { design: saved.look ?? 'free' } : {}),
      evidence_turn_id: evidenceTurnId, figures_used: usedFigs, tables_used: usedTables, unknown: ledger.unknown,
      issues: issuesAll.slice(0, 30),
    },
  })

  return {
    artifactId, versionId, versionNo, status, statusNote: note, title: spec?.title ?? 'Untitled', kind: spec?.kind ?? input.kind,
    formats, html, lookRounds, renderedBy, spend, issues: issuesAll,
  }
}

/* ── public operations ────────────────────────────────────────────────────────────────────────── */

export async function startArtifact(p: { businessId: string; userId: string | null; conversationId: string | null; request: string; kind: ArtifactKind; layout?: ArtifactLayout; title: string }, deps: EngineDeps = {}): Promise<string> {
  return (deps.store?.createHead ?? createHead)({ businessId: p.businessId, userId: p.userId, conversationId: p.conversationId, title: p.title, request: p.request, kind: p.kind })
}

/** Run the first version for a head created by startArtifact. Never throws for an artifact problem. */
export async function generateArtifact(artifactId: string, p: { businessId: string; userId: string | null; conversationId: string | null; request: string; kind: ArtifactKind; layout?: ArtifactLayout; /** SIM-1 — a tool_app that answers a decision. */ decision?: boolean }, deps: EngineDeps = {}): Promise<ArtifactOutcome> {
  // PARITY-7/8 — plan board, live numbers and mini-apps run their own pipeline (dedicated.ts).
  if (isDedicatedLayout(p.layout)) {
    const layout = p.layout
    return safeRun(artifactId, p.businessId, () => runDedicated(artifactId, { businessId: p.businessId, userId: p.userId, conversationId: p.conversationId, request: p.request, layout, decision: p.decision, createdBy: 'aria' }, deps), deps)
  }
  return safeRun(artifactId, p.businessId, () => runPipeline(artifactId, { ...p, layout: p.layout ?? LAYOUT_FOR_KIND[p.kind], createdBy: 'aria' }, deps), deps)
}

export async function createArtifact(p: { businessId: string; userId: string | null; conversationId: string | null; request: string; kind: ArtifactKind; layout?: ArtifactLayout; decision?: boolean; title: string }, deps: EngineDeps = {}): Promise<ArtifactOutcome> {
  const id = await startArtifact(p, deps)
  return generateArtifact(id, p, deps)
}

async function loadSpec(businessId: string, artifactId: string, versionNo: number, deps: EngineDeps): Promise<ArtifactSpec | null> {
  const buf = await (deps.store?.downloadArtifactFile ?? downloadArtifactFile)(businessId, artifactId, versionNo, 'spec.json')
  if (!buf) return null
  try { return JSON.parse(buf.toString('utf8')) as ArtifactSpec } catch { return null }
}

async function loadDesign(businessId: string, artifactId: string, versionNo: number, deps: EngineDeps): Promise<SavedDesign | null> {
  const buf = await (deps.store?.downloadArtifactFile ?? downloadArtifactFile)(businessId, artifactId, versionNo, 'design.json')
  if (!buf) return null
  try { const d = JSON.parse(buf.toString('utf8')) as SavedDesign; return typeof d.html === 'string' ? { html: d.html, owner: Array.isArray(d.owner) ? d.owner.map(String) : [], look: d.look ?? null } : null } catch { return null }
}

async function baseVersion(businessId: string, artifactId: string, versionId: string | null | undefined, deps: EngineDeps) {
  const S = { readHead, readVersion, ...(deps.store ?? {}) }
  const head = await S.readHead(businessId, artifactId)
  if (!head) return null
  const vid = versionId ?? head.current_version_id
  const v = vid ? await S.readVersion(businessId, artifactId, { id: vid }) : null
  const [spec, design] = v ? await Promise.all([loadSpec(businessId, artifactId, v.version_no, deps), loadDesign(businessId, artifactId, v.version_no, deps)]) : [null, null]
  return { head, version: v, spec, design }
}

export type EditResult = { ok: true; outcome: ArtifactOutcome } | { ok: false; status: 404 | 409; error: string }

/** "Change this" — a new version from the current one (or a chosen one) plus the owner's instruction. */
export async function editArtifact(p: { businessId: string; userId: string | null; artifactId: string; instruction: string; swap?: { find: string; text: string; nth?: number } | null; /** Words tapped before saying what to change about them. */ tapped?: { words: string; nth: number } | null; fromVersionId?: string | null }, deps: EngineDeps = {}): Promise<EditResult> {
  const ded = await dedicatedBase(p.businessId, p.artifactId, p.fromVersionId ?? null, deps)
  if (ded === 'not_found') return { ok: false, status: 404, error: 'Not found' }
  if (ded) {
    if (ded.head.status === 'generating') return { ok: false, status: 409, error: 'This is still being made — try again in a moment.' }
    const outcome = await safeRun(p.artifactId, p.businessId, () => runDedicated(p.artifactId, {
      businessId: p.businessId, userId: p.userId, conversationId: ded.head.conversation_id, request: ded.head.task_prompt, layout: ded.kind,
      prior: ded.data, instruction: p.instruction.slice(0, 4000), parentVersionId: ded.versionId, createdBy: 'owner',
    }, deps), deps, false)
    return { ok: true, outcome }
  }
  const b = await baseVersion(p.businessId, p.artifactId, p.fromVersionId, deps)
  if (!b) return { ok: false, status: 404, error: 'Not found' }
  if (b.head.status === 'generating') return { ok: false, status: 409, error: 'This is still being made — try again in a moment.' }
  const kind = (b.spec?.kind ?? b.head.output_kind) as ArtifactKind
  const shown = b.version?.source_text ?? (b.version?.id === b.head.current_version_id || !b.version ? b.head.render_html : null) ?? b.head.render_html ?? null
  const swap: { find: string; text: string; nth?: number } | null = p.swap ?? (shown && !p.tapped && b.spec ? plainSwap(p.instruction, shown) : null)
  const onPage = !!(swap && shown && b.spec && typeOver(shown, swap.find, swap.text, swap.nth))
  // A file made before FREE-DESIGN-1 has no page source: the words are changed in its plan, with no model call.
  const old = swap && b.spec && !b.design && !onPage ? swapInSpec(b.spec, swap.find, swap.text) : null
  const outcome = await safeRun(p.artifactId, p.businessId, () => runPipeline(p.artifactId, {
    businessId: p.businessId, userId: p.userId, conversationId: b.head.conversation_id, request: b.head.task_prompt,
    kind, layout: b.spec?.layout ?? LAYOUT_FOR_KIND[kind], baseSpec: old?.hits ? old.spec : b.spec, keepSpec: !!old?.hits || (onPage && !b.design), baseDesign: b.design, swap: b.design || onPage ? swap ?? null : null, shown, where: p.tapped && shown ? whereInPage(shown, p.tapped.words, p.tapped.nth) : null, editInstruction: p.instruction.slice(0, 4000),
    parentVersionId: b.version?.id ?? null, createdBy: 'owner',
  }, deps), deps, false)
  return { ok: true, outcome }
}

/** "Refresh with today's numbers" — same design, the ledger re-pulled. No writer call. */
export async function refreshArtifact(p: { businessId: string; userId: string | null; artifactId: string }, deps: EngineDeps = {}): Promise<EditResult> {
  const ded = await dedicatedBase(p.businessId, p.artifactId, null, deps)
  if (ded === 'not_found') return { ok: false, status: 404, error: 'Not found' }
  if (ded) {
    const outcome = await safeRun(p.artifactId, p.businessId, () => runDedicated(p.artifactId, {
      businessId: p.businessId, userId: p.userId, conversationId: ded.head.conversation_id, request: ded.head.task_prompt, layout: ded.kind,
      prior: ded.data, keep: true, instruction: 'Refreshed with the latest figures and prices', parentVersionId: ded.versionId, createdBy: 'owner',
    }, deps), deps, false)
    return { ok: true, outcome }
  }
  const b = await baseVersion(p.businessId, p.artifactId, null, deps)
  if (!b) return { ok: false, status: 404, error: 'Not found' }
  if (!b.spec) return { ok: false, status: 409, error: 'This version has no saved design to refresh.' }
  const outcome = await safeRun(p.artifactId, p.businessId, () => runPipeline(p.artifactId, {
    businessId: p.businessId, userId: p.userId, conversationId: b.head.conversation_id, request: b.head.task_prompt,
    kind: b.spec!.kind, layout: b.spec!.layout, baseSpec: b.spec, baseDesign: b.design, keepSpec: true, editInstruction: 'Refreshed with the latest figures',
    parentVersionId: b.version?.id ?? null, createdBy: 'owner',
  }, deps), deps, false)
  return { ok: true, outcome }
}

/** Revert = a NEW version carrying an old version's design (history is never rewritten or deleted). */
export async function revertArtifact(p: { businessId: string; userId: string | null; artifactId: string; versionId: string }, deps: EngineDeps = {}): Promise<EditResult> {
  const ded = await dedicatedBase(p.businessId, p.artifactId, p.versionId, deps, true)
  if (ded === 'not_found') return { ok: false, status: 404, error: 'Not found' }
  if (ded) {
    const outcome = await safeRun(p.artifactId, p.businessId, () => runDedicated(p.artifactId, {
      businessId: p.businessId, userId: p.userId, conversationId: ded.head.conversation_id, request: ded.head.task_prompt, layout: ded.kind,
      prior: ded.data, keep: true, instruction: 'Restored version ' + ded.versionNo, parentVersionId: ded.versionId, createdBy: 'owner',
    }, deps), deps, false)
    return { ok: true, outcome }
  }
  const b = await baseVersion(p.businessId, p.artifactId, p.versionId, deps)
  const v = b?.version
  if (!b || !v) return { ok: false, status: 404, error: 'Not found' }
  if (!b.spec) return { ok: false, status: 409, error: 'That version has no saved design to restore.' }
  const outcome = await safeRun(p.artifactId, p.businessId, () => runPipeline(p.artifactId, {
    businessId: p.businessId, userId: p.userId, conversationId: b.head.conversation_id, request: b.head.task_prompt,
    kind: b.spec!.kind, layout: b.spec!.layout, baseSpec: b.spec, baseDesign: b.design, keepSpec: true, editInstruction: 'Restored version ' + v.version_no,
    parentVersionId: v.id, createdBy: 'owner',
  }, deps), deps, false)
  return { ok: true, outcome }
}

/**
 * PARITY-7/8 — the base for changing a dedicated artifact: null when the artifact is a document (the
 * BRAIN-8 path continues), 'not_found' when it is not this business's. A board's base is the head's
 * CURRENT board (it carries the owner's own edits), unless a specific version is being restored.
 */
async function dedicatedBase(businessId: string, artifactId: string, versionId: string | null, deps: EngineDeps, exactVersion = false): Promise<null | 'not_found' | {
  head: NonNullable<Awaited<ReturnType<typeof readHead>>>; kind: DedicatedKind; data: Record<string, unknown>; versionId: string | null; versionNo: number
}> {
  const head = await (deps.store?.readHead ?? readHead)(businessId, artifactId)
  if (!head) return 'not_found'
  const snap = (head.data_snapshot ?? {}) as Record<string, unknown>
  const engine = snap.engine
  if (engine !== 'board' && engine !== 'live_numbers' && engine !== 'tool_app') return null
  const v = await dedicatedVersionData(businessId, artifactId, versionId ?? head.current_version_id, deps)
  if (exactVersion && !v) return 'not_found'
  let data = v?.data ?? null
  if (!exactVersion && engine === 'board' && snap.board && typeof snap.board === 'object') data = snap.board as Record<string, unknown>
  if (!exactVersion && engine === 'live_numbers' && Array.isArray(snap.tiles)) data = { ...(data ?? {}), title: head.title, tiles: snap.tiles }
  if (!data) return 'not_found'
  return { head, kind: engine, data, versionId: v?.versionId ?? head.current_version_id, versionNo: v?.versionNo ?? 0 }
}

/** Any unexpected throw becomes a recorded `failed` head — never a row stuck at `generating`. */
async function safeRun(artifactId: string, businessId: string, fn: () => Promise<ArtifactOutcome>, deps: EngineDeps, markHead = true): Promise<ArtifactOutcome> {
  try {
    return await fn()
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300)
    console.error('[artifacts/engine] run failed:', msg)
    // An EDIT that throws leaves the head on its last good version; only a first run marks it failed.
    if (markHead) try {
      await (deps.store?.updateHead ?? updateHead)(businessId, artifactId, { status: 'failed', status_note: 'Aria could not finish this: ' + msg, error_message: msg })
    } catch (e2) { console.error('[artifacts/engine] could not record the failure:', (e2 as Error).message) }
    return { artifactId, versionId: null, versionNo: null, status: 'failed', statusNote: 'Aria could not finish this: ' + msg, title: 'Untitled', kind: 'other', formats: [], html: null, lookRounds: 0, renderedBy: 'none', spend: { cost_cents: 0, calls: 0, sandbox_usd: 0 }, issues: [] }
  }
}
