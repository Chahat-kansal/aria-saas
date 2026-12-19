// BRAIN-7 PHASE 4 — the render path: HTML (+ ledger) → PDF and PNG, inside the sealed sandbox.
//
// The script below is written into each job (not baked into the snapshot), so changing it never
// needs an image rebuild. It runs the kit's Chrome headless shell via puppeteer-core, BLOCKS every
// request that is not data:/about:/file: (belt and braces on top of the VM's deny-all, and it keeps
// `load` from waiting on a network that will never answer), exposes the ledger to the page as
// `window.ledger`, waits for fonts, then prints a PDF and screenshots a PNG.

import { KIT_DIR } from './config'
import { runSandboxJob, type SandboxRunnerDeps, type SandboxRunResult } from './runner'
import { buildLedger, ledgerInputFile, type LedgerEntry } from './ledger'
import { saveSandboxOutputs, type SavedSandboxOutput, type StorageFromFn } from './storage'

export const RENDER_SCRIPT_NAME = 'render.cjs'

export function renderScript(): string {
  return `'use strict'
const fs = require('fs')
const KIT = ${JSON.stringify(KIT_DIR)}
const manifest = JSON.parse(fs.readFileSync(KIT + '/manifest.json', 'utf8'))
const puppeteer = require(KIT + '/node_modules/puppeteer-core')

;(async () => {
  const opts = JSON.parse(fs.readFileSync('in/render.json', 'utf8'))
  const html = fs.readFileSync('in/page.html', 'utf8')
  const ledger = fs.existsSync('in/ledger.json') ? JSON.parse(fs.readFileSync('in/ledger.json', 'utf8')) : null
  const browser = await puppeteer.launch({
    executablePath: manifest.chrome,
    headless: true,
    // The Firecracker microVM is the isolation boundary; Chrome's own sandbox needs namespaces it may not have.
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
  })
  try {
    const page = await browser.newPage()
    await page.setRequestInterception(true)
    page.on('request', (r) => {
      const u = r.url()
      if (u.startsWith('data:') || u.startsWith('about:') || u.startsWith('file:')) r.continue()
      else r.abort()
    })
    // evaluateOnNewDocument does NOT run for setContent (found by a real Chrome run, 20 Dec 2026), so
    // the ledger is injected as the first script of <head> by injectLedger (unit-tested in render.ts).
    const injectLedger = ${injectLedger.toString()}
    const doc = injectLedger(html, ledger)
    await page.setViewport({ width: opts.width, height: opts.height, deviceScaleFactor: opts.scale })
    await page.setContent(doc, { waitUntil: 'load', timeout: 30000 })
    await page.evaluate(() => document.fonts.ready.then(() => true))
    await page.pdf({ path: 'out/page.pdf', format: opts.format, landscape: opts.landscape, printBackground: true, margin: opts.margin, preferCSSPageSize: true })
    await page.screenshot({ path: 'out/page.png', fullPage: opts.fullPage, type: 'png' })
  } finally {
    await browser.close()
  }
  console.log('RENDER_OK')
})().catch((e) => { console.error((e && e.stack) || String(e)); process.exit(1) })
`
}

export interface RenderOptions {
  format?: 'A4' | 'A3' | 'A5' | 'Letter'
  landscape?: boolean
  width?: number
  height?: number
  scale?: number
  fullPage?: boolean
  margin?: { top: string; bottom: string; left: string; right: string }
}

export interface RenderRequest {
  businessId: string
  html: string
  ledger?: LedgerEntry[]
  options?: RenderOptions
  /** Copy the outputs into the private reports bucket. Default false. */
  store?: boolean
}

export interface RenderResult {
  status: 'ok' | 'failed' | 'disabled' | 'rejected'
  error?: string
  runId: string
  pdf: Buffer | null
  png: Buffer | null
  saved: SavedSandboxOutput[]
  run: SandboxRunResult | null
}

/**
 * Put the ledger into the page as a frozen, non-writable `window.ledger`, as the FIRST script of
 * <head> (or straight after the doctype, or at the very start). `<` is escaped so a figure's text
 * can never close the script tag. SELF-CONTAINED on purpose: its source is serialised into the
 * in-VM render script, so it must not reference anything outside its own body.
 */
export function injectLedger(html: string, ledger: unknown): string {
  if (ledger === null || ledger === undefined) return html
  const tag = '<script>Object.defineProperty(window, "ledger", { value: Object.freeze(' +
    JSON.stringify(ledger).replace(/</g, '\\u003c') + '), writable: false });</script>'
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + tag)
  if (/^\s*<!doctype[^>]*>/i.test(html)) return html.replace(/^\s*<!doctype[^>]*>/i, (m) => m + tag)
  return tag + html
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
export function isPdf(b: Buffer | null | undefined): boolean {
  return !!b && b.length > 8 && b.subarray(0, 5).toString('latin1') === '%PDF-'
}
export function isPng(b: Buffer | null | undefined): boolean {
  return !!b && b.length > 8 && b.subarray(0, 8).equals(PNG_SIG)
}

const MAX_HTML_BYTES = 5 * 1024 * 1024

export async function renderHtmlInSandbox(
  req: RenderRequest,
  deps: SandboxRunnerDeps & { storage?: StorageFromFn } = {},
): Promise<RenderResult> {
  const empty = (status: RenderResult['status'], error?: string, run: SandboxRunResult | null = null): RenderResult =>
    ({ status, error, runId: run?.runId ?? '', pdf: null, png: null, saved: [], run })

  if (typeof req.html !== 'string' || !req.html.trim()) return empty('rejected', 'html is required')
  if (Buffer.byteLength(req.html) > MAX_HTML_BYTES) return empty('rejected', 'html exceeds ' + MAX_HTML_BYTES + ' bytes')

  const files = []
  if (req.ledger) {
    const built = buildLedger(req.businessId, req.ledger)
    if (!built.ok) return empty('rejected', 'ledger: ' + built.error)
    files.push(ledgerInputFile(built.json))
  }
  const o = req.options ?? {}
  const opts = {
    format: o.format ?? 'A4',
    landscape: !!o.landscape,
    width: Math.min(4000, Math.max(200, o.width ?? 1240)),
    height: Math.min(4000, Math.max(200, o.height ?? 1754)),
    scale: Math.min(3, Math.max(1, o.scale ?? 1)),
    fullPage: o.fullPage ?? true,
    margin: o.margin ?? { top: '16mm', bottom: '16mm', left: '12mm', right: '12mm' },
  }
  files.push(
    { name: 'page.html', content: req.html },
    { name: 'render.json', content: JSON.stringify(opts) },
    { name: RENDER_SCRIPT_NAME, content: renderScript(), atJobRoot: true },
  )

  const run = await runSandboxJob({
    businessId: req.businessId,
    kind: 'render',
    files,
    commands: [{ cmd: 'node', args: [RENDER_SCRIPT_NAME], timeoutMs: 120_000 }],
    outputs: ['page.pdf', 'page.png'],
  }, deps)

  if (run.status !== 'ok') return empty(run.status, run.error, run)

  const pdf = run.outputs.find((f) => f.name === 'page.pdf')?.bytes ?? null
  const png = run.outputs.find((f) => f.name === 'page.png')?.bytes ?? null
  if (!run.commands.some((c) => c.stdout.includes('RENDER_OK'))) return empty('failed', 'render script did not report RENDER_OK', run)
  if (!isPdf(pdf)) return empty('failed', 'page.pdf is not a PDF', run)
  if (!isPng(png)) return empty('failed', 'page.png is not a PNG', run)

  let saved: SavedSandboxOutput[] = []
  if (req.store) {
    try {
      saved = await saveSandboxOutputs(req.businessId, run.runId, run.outputs, { storage: deps.storage })
    } catch (e) {
      return { status: 'failed', error: (e as Error).message, runId: run.runId, pdf, png, saved: [], run }
    }
  }
  return { status: 'ok', runId: run.runId, pdf, png, saved, run }
}
