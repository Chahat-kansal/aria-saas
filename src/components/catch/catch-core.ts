/**
 * CATCH-1 — "Aria catches it". The pure half of Aria's own way of taking a file: no React, no
 * network, so every rule here is unit-tested in node.
 *
 *  - acceptMatches   the browser's own `accept` grammar (".csv", "image/*", "text/csv"), so a drop or
 *                    a paste is held to exactly what the site's file input already allowed (RULE 0:
 *                    each site keeps its own validation; this only refuses what it would refuse).
 *  - readCatch       Aria's instant read of a file + ONE smart next step. Code-first, $0: it reads the
 *                    name, the type and (for text/CSV) the header row. No model call — the next step
 *                    hands the file to the reader that already exists (receipt scan, the PARITY-3+13
 *                    photo proposal, the inventory / customer importers, Ask's sheet analysis).
 *  - pickTargets     which file input on the page a dropped / pasted file belongs to.
 *  - plainError      an upload failure in plain words (never an alert()).
 *  - setInputFiles   hands files to the site's REAL <input type=file>, then fires the real `change`
 *                    event — so the site's existing onChange, its upload endpoint and its validation
 *                    run unchanged, and code that later reads `ref.current.files` sees them too.
 */

export interface FileMeta { name: string; type: string; size?: number }

/** One accept token against one file — the same rules the browser applies in its picker. */
function tokenMatches(token: string, f: FileMeta): boolean {
  const t = token.trim().toLowerCase()
  if (!t) return false
  const name = (f.name || '').toLowerCase()
  const type = (f.type || '').toLowerCase()
  if (t.startsWith('.')) return name.endsWith(t)
  if (t.endsWith('/*')) return type.startsWith(t.slice(0, -1))
  return type === t
}

/** True when `accept` (empty = anything) allows this file. */
export function acceptMatches(accept: string | null | undefined, f: FileMeta): boolean {
  const a = String(accept ?? '').trim()
  if (!a) return true
  return a.split(',').some(tok => tokenMatches(tok, f))
}

/** True when `accept` can ever take an image (the tray's live camera tile is only offered then). */
export function acceptsImages(accept: string | null | undefined): boolean {
  const a = String(accept ?? '').trim().toLowerCase()
  if (!a) return true
  return a.split(',').some(t => {
    const x = t.trim()
    return x.startsWith('image/') || ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.gif'].includes(x)
  })
}

/** True when `accept` takes plain text — a text paste can then become a small .txt/.csv file. */
export function acceptsText(accept: string | null | undefined): 'csv' | 'txt' | null {
  const a = String(accept ?? '').trim().toLowerCase()
  if (!a) return 'txt'
  const toks = a.split(',').map(t => t.trim())
  if (toks.includes('.csv') || toks.includes('text/csv')) return 'csv'
  if (toks.includes('.txt') || toks.includes('text/plain') || toks.includes('text/*') || toks.includes('.md')) return 'txt'
  return null
}

/** The plain-words noun for what an input takes — used when the site gave no label. */
export function describeAccept(accept: string | null | undefined): string {
  const a = String(accept ?? '').trim().toLowerCase()
  if (!a) return 'a file'
  const toks = a.split(',').map(t => t.trim())
  const img = toks.some(t => t.startsWith('image/') || /^\.(jpe?g|png|webp|gif|heic)$/.test(t))
  const vid = toks.some(t => t.startsWith('video/') || /^\.(mp4|mov|webm)$/.test(t))
  const csv = toks.some(t => t === '.csv' || t === 'text/csv' || t === '.xlsx' || t === '.xls')
  const pdf = toks.some(t => t === '.pdf' || t === 'application/pdf')
  const parts: string[] = []
  if (img) parts.push('photos')
  if (vid) parts.push('videos')
  if (pdf) parts.push('PDFs')
  if (csv) parts.push('spreadsheets')
  if (parts.length === 0) return 'a file'
  if (parts.length === 1) return parts[0]
  return parts.slice(0, -1).join(', ') + ' or ' + parts[parts.length - 1]
}

/* ─────────────────────────────── the instant read ─────────────────────────────── */

export type CatchKind = 'invoice' | 'docket' | 'receipt' | 'menu' | 'shelf' | 'photo' | 'video' | 'pdf'
  | 'stock-sheet' | 'customer-sheet' | 'price-sheet' | 'sheet' | 'text' | 'file'

export type NextAction =
  | { kind: 'go'; path: string; handoff: boolean }           // hand the file to another Aria surface
  | { kind: 'ask'; draft: string }                           // Ask Aria, file attached, words NOT sent

export interface NextStep { label: string; action: NextAction }

export interface CatchRead {
  kind: CatchKind
  /** "Looks like a supplier invoice from Bidfood" — the line Aria says on the card. */
  title: string
  /** Optional second line: columns seen, pages, etc. Facts only, never guessed. */
  detail?: string
  next?: NextStep
}

const GENERIC = new Set(['invoice', 'tax', 'inv', 'scan', 'img', 'image', 'photo', 'doc', 'document', 'copy', 'final',
  'pdf', 'jpg', 'jpeg', 'png', 'receipt', 'docket', 'delivery', 'the', 'from', 'for', 'and', 'statement', 'bill', 'new', 'no', 'number'])

/**
 * A supplier name, ONLY when the filename plainly carries one next to the word "invoice"/"docket"
 * ("Invoice-Bidfood-0412.pdf", "bidfood_invoice.pdf"). Otherwise null — GROUNDING-TEETH: no
 * invented names on a card.
 */
export function supplierFromName(name: string): string | null {
  const base = name.replace(/\.[a-z0-9]{1,5}$/i, '')
  const words = base.split(/[\s_\-.()]+/).filter(Boolean)
  const at = words.findIndex(w => /^(invoice|inv|docket|delivery|statement|bill)$/i.test(w))
  if (at < 0) return null
  const around = [words[at + 1], words[at - 1]]
  for (const w of around) {
    if (!w || !/^[a-z][a-z&']{2,}$/i.test(w) || GENERIC.has(w.toLowerCase())) continue
    return w.charAt(0).toUpperCase() + w.slice(1)
  }
  return null
}

/** The header row of a CSV/TSV (first non-empty line), lower-cased and trimmed. */
export function csvHeaders(text: string): string[] {
  const line = String(text ?? '').split(/\r?\n/).find(l => l.trim()) ?? ''
  const sep = line.includes('\t') && !line.includes(',') ? '\t' : line.includes(';') && !line.includes(',') ? ';' : ','
  return line.split(sep).map(h => h.replace(/^\uFEFF/, '').replace(/^"|"$/g, '').trim().toLowerCase()).filter(Boolean)
}

/** Data rows after the header (a cheap count for the card — not a parse). */
export function csvRowCount(text: string): number {
  return Math.max(0, String(text ?? '').split(/\r?\n/).filter(l => l.trim()).length - 1)
}

function has(headers: string[], re: RegExp): boolean { return headers.some(h => re.test(h)) }

/** Where the owner already is, so a next step never sends them to the page they are on. */
function here(pathname: string | null | undefined, path: string): boolean {
  return !!pathname && (pathname === path || pathname.startsWith(path + '/'))
}

const ASK = '/dashboard/ask-aria'

/**
 * Aria's instant read. `sniff` is the first few KB of a text/CSV file when the caller could read it.
 * `pathname` is the page the file landed on: the next step points elsewhere only when somewhere
 * else is genuinely better for this file; on the right page, the card simply says what it is.
 */
export function readCatch(f: FileMeta, sniff?: string | null, pathname?: string | null): CatchRead {
  const name = (f.name || '').toLowerCase()
  const type = (f.type || '').toLowerCase()
  const isImage = type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif)$/.test(name)
  const isPdf = type === 'application/pdf' || name.endsWith('.pdf')
  const isVideo = type.startsWith('video/') || /\.(mp4|mov|webm)$/.test(name)
  const isSheet = /\.(csv|tsv|xlsx|xls)$/.test(name) || /csv|spreadsheet|excel/.test(type)
  const isText = type.startsWith('text/') || /\.(txt|md|json)$/.test(name)
  const supplier = supplierFromName(f.name || '')
  const from = supplier ? ' from ' + supplier : ''

  if (isImage || isPdf) {
    if (/invoice|tax[\s_-]?inv|\binv[\s_-]?\d|statement|\bbill\b/.test(name)) {
      return {
        kind: 'invoice', title: 'Looks like a supplier invoice' + from,
        next: here(pathname, '/dashboard/receipt-scan') ? undefined
          : { label: 'Log it as a bill?', action: { kind: 'go', path: '/dashboard/receipt-scan', handoff: true } },
      }
    }
    if (/docket|delivery|packing|consignment|goods[\s_-]?rec/.test(name)) {
      return {
        kind: 'docket', title: 'A delivery docket' + from,
        next: isImage
          ? { label: 'Propose a stock receipt?', action: { kind: 'ask', draft: 'Propose a stock receipt from this delivery docket' + from + '.' } }
          : { label: 'Log it as a bill?', action: { kind: 'go', path: '/dashboard/receipt-scan', handoff: true } },
      }
    }
    if (/receipt|reciept|docket/.test(name)) {
      return {
        kind: 'receipt', title: 'Looks like a receipt',
        next: here(pathname, '/dashboard/receipt-scan') ? undefined
          : { label: 'Log the expense?', action: { kind: 'go', path: '/dashboard/receipt-scan', handoff: true } },
      }
    }
    if (/menu/.test(name)) return { kind: 'menu', title: 'A menu', next: here(pathname, ASK) ? undefined : { label: 'Ask Aria about it?', action: { kind: 'ask', draft: 'Read this menu and tell me what you see.' } } }
    if (isImage && /shelf|fridge|cool[\s_-]?room|display|stock/.test(name)) {
      return { kind: 'shelf', title: 'A shelf photo', next: { label: 'Count what’s on it?', action: { kind: 'ask', draft: 'Count what’s on the shelf in this photo.' } } }
    }
    if (isPdf) return { kind: 'pdf', title: 'A PDF', next: here(pathname, ASK) ? undefined : { label: 'Ask Aria about it?', action: { kind: 'ask', draft: 'Summarise this document.' } } }
    return { kind: 'photo', title: 'A photo' }
  }

  if (isVideo) return { kind: 'video', title: 'A video' }

  if (isSheet) {
    const headers = sniff ? csvHeaders(sniff) : []
    const rows = sniff ? csvRowCount(sniff) : 0
    const detail = headers.length > 0
      ? (rows > 0 ? rows + ' row' + (rows === 1 ? '' : 's') + ' · ' : '') + 'columns: ' + headers.slice(0, 4).join(', ') + (headers.length > 4 ? '…' : '')
      : undefined
    if (headers.length > 0 && has(headers, /^(e-?mail|phone|mobile|first ?name|last ?name|customer)/) && !has(headers, /sku|barcode|qty|quantity|on ?hand/)) {
      return {
        kind: 'customer-sheet', title: 'A customer list', detail,
        next: here(pathname, '/dashboard/customers') ? undefined
          : { label: 'Import these customers?', action: { kind: 'go', path: '/dashboard/customers', handoff: true } },
      }
    }
    if (headers.length > 0 && has(headers, /sku|barcode|qty|quantity|on ?hand|stock|par/)) {
      return {
        kind: 'stock-sheet', title: 'A stock sheet', detail,
        next: here(pathname, '/dashboard/inventory') ? undefined
          : { label: 'Import into inventory?', action: { kind: 'go', path: '/dashboard/inventory/import', handoff: true } },
      }
    }
    if (headers.length > 0 && has(headers, /cost|price|unit ?price/) && has(headers, /product|item|name|description/)) {
      return {
        kind: 'price-sheet', title: 'A supplier price list', detail,
        next: here(pathname, '/dashboard/supplier-import') ? undefined
          : { label: 'Compare these prices?', action: { kind: 'go', path: '/dashboard/supplier-import', handoff: true } },
      }
    }
    return {
      kind: 'sheet', title: 'A spreadsheet', detail,
      next: here(pathname, ASK) ? undefined : { label: 'Analyse it?', action: { kind: 'ask', draft: 'Analyse this spreadsheet — what stands out?' } },
    }
  }

  if (isText) return { kind: 'text', title: 'A text file' }
  return { kind: 'file', title: 'A file' }
}

/* ─────────────────────────────── where it goes ─────────────────────────────── */

export interface TargetLike {
  id: string
  accept: string
  primary?: boolean
  disabled?: boolean
  visible: boolean
  /** Registration order — later-mounted targets are usually the ones the owner just opened. */
  order: number
}

/**
 * The inputs a set of files can go to, best first: visible, enabled, accept-matching; then the
 * one marked primary; then the most recently mounted (a modal or panel the owner just opened).
 */
export function pickTargets<T extends TargetLike>(targets: T[], files: FileMeta[]): T[] {
  return targets
    .filter(t => t.visible && !t.disabled && files.length > 0 && files.some(f => acceptMatches(t.accept, f)))
    .sort((a, b) => (Number(!!b.primary) - Number(!!a.primary)) || (b.order - a.order))
}

/** The inputs a drag in progress MIGHT go to (only MIME types are visible mid-drag, not names). */
export function dragCandidates<T extends TargetLike>(targets: T[], mimeTypes: string[]): T[] {
  return targets.filter(t => {
    if (!t.visible || t.disabled) return false
    if (mimeTypes.length === 0 || mimeTypes.every(m => !m)) return true   // Safari hides types mid-drag
    return mimeTypes.some(m => acceptMatches(t.accept, { name: '', type: m }) || !t.accept || /(^|,)\s*\./.test(t.accept))
  })
}

/* ─────────────────────────────── plain words ─────────────────────────────── */

/** An upload failure in plain words. Never a stack, never a status code on its own. */
export function plainError(raw: unknown): string {
  const s = String((raw as Error)?.message ?? raw ?? '').trim()
  if (!s) return 'That didn’t go through. Try again.'
  if (/413|too large|payload|file size|exceeds/i.test(s)) return 'That file is too big for here. A smaller copy will go through.'
  if (/401|403|unauthori[sz]ed|forbidden|sign ?in/i.test(s)) return 'Your sign-in has run out. Sign in again, then retry.'
  if (/network|failed to fetch|offline|timeout|timed out/i.test(s)) return 'The connection dropped before it arrived. Retry when you’re back online.'
  if (/type|format|unsupported|invalid file/i.test(s)) return 'Aria can’t read that kind of file here. ' + s
  if (s.length > 160) return s.slice(0, 157) + '…'
  return s
}

export function formatSize(n: number | undefined): string {
  const b = Number(n) || 0
  if (b < 1024) return b + ' B'
  if (b < 1024 * 1024) return (b / 1024).toFixed(0) + ' KB'
  return (b / (1024 * 1024)).toFixed(1) + ' MB'
}

/* ─────────────────────────────── the hand-off ─────────────────────────────── */

/**
 * Give files to a real <input type=file> and fire its real `change` event. React's onChange for a
 * file input listens to `change`, so the site's own handler runs exactly as if the owner had picked
 * the files in the system dialog. DataTransfer is the standard way to build a FileList; where it is
 * missing (jsdom, very old WebViews) the property is defined on the instance instead.
 */
export function setInputFiles(input: HTMLInputElement, files: File[]): void {
  let set = false
  try {
    if (typeof DataTransfer !== 'undefined') {
      const dt = new DataTransfer()
      for (const f of files) dt.items.add(f)
      input.files = dt.files
      set = true
    }
  } catch { set = false }
  if (!set) {
    const list = Object.assign([...files], { item: (i: number) => files[i] ?? null }) as unknown as FileList
    Object.defineProperty(input, 'files', { configurable: true, get: () => list })
  }
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

/** prefers-reduced-motion, read at the moment of the catch (no flight, instant). */
export function prefersReducedMotion(): boolean {
  try { return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

/** True when focus is in something that takes typed text (a text paste there is left alone). */
export function isEditable(el: Element | null): boolean {
  if (!el) return false
  const tag = el.tagName
  if (tag === 'TEXTAREA') return true
  if (tag === 'INPUT') {
    const t = ((el as HTMLInputElement).type || 'text').toLowerCase()
    return !['button', 'submit', 'checkbox', 'radio', 'file', 'range', 'color', 'reset', 'image'].includes(t)
  }
  return (el as HTMLElement).isContentEditable === true
}

/** The words a text paste becomes, as a file a text-taking input can accept. */
export function textAsFile(text: string, as: 'csv' | 'txt'): File {
  const name = as === 'csv' ? 'pasted.csv' : 'pasted.txt'
  return new File([text], name, { type: as === 'csv' ? 'text/csv' : 'text/plain' })
}

/** Does pasted text look like a table (2+ lines, a consistent separator)? */
export function looksTabular(text: string): boolean {
  const lines = String(text ?? '').split(/\r?\n/).filter(l => l.trim())
  if (lines.length < 2) return false
  const sep = lines[0].includes('\t') ? '\t' : ','
  const n = lines[0].split(sep).length
  return n >= 2 && lines.slice(1, 4).every(l => l.split(sep).length === n)
}
