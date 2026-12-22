/**
 * ASK-PARITY-1 PHASE 6 — TAKE A CONVERSATION WITH YOU.
 *
 * There was no way to get a thread out of Ask Aria except copying answers one at a time. This
 * builds two files from what is ON SCREEN (the rendered path — superseded answers are not in it):
 *
 *   · Markdown — each answer is the model's own markdown via `toClipboardMarkdown`, the same
 *     normalisation the per-answer Copy button uses, so tables stay tables.
 *   · A standalone HTML document — print-ready (A4 margins, page-break rules), so "Save as PDF"
 *     from the browser's print dialog gives a clean PDF. A server-rendered PDF is NOT done here: the
 *     puppeteer path (lib/aria/deliverable-pdf.ts) renders an `aria_task_outputs` row by id, its
 *     renderer is private, and it has no thread input — wiring it is a route + storage change,
 *     recorded in the run log rather than half-built.
 *
 * Everything user- or model-written is HTML-escaped. Files are listed by name and link; deliverables
 * by title. Nothing is invented: a turn with no text and no outputs is skipped, not filled.
 */
import { toClipboardMarkdown } from './copy-markdown'

export interface ExportTurn {
  role: 'user' | 'aria'
  text: string
  downloads?: Array<{ filename: string; download_url: string }>
  deliverableTitle?: string | null
  incomplete?: boolean
}

export interface ThreadExportInput {
  title: string
  businessName?: string | null
  turns: ExportTurn[]
  exportedAt: Date
}

export const keepTurn = (t: ExportTurn) =>
  Boolean(t.text.trim()) || (t.downloads?.length ?? 0) > 0 || Boolean(t.deliverableTitle)

export function exportStamp(d: Date): string {
  // en-AU, explicit parts: a stable, readable stamp regardless of the browser's default locale.
  return d.toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function threadToMarkdown(input: ThreadExportInput): string {
  const out: string[] = ['# ' + (input.title.trim() || 'Ask Aria conversation'), '']
  out.push('_Exported from Ask Aria' + (input.businessName ? ' · ' + input.businessName : '') + ' · ' + exportStamp(input.exportedAt) + '_', '')
  for (const t of input.turns.filter(keepTurn)) {
    out.push('## ' + (t.role === 'user' ? 'You' : 'Aria'), '')
    if (t.text.trim()) out.push(t.role === 'aria' ? toClipboardMarkdown(t.text) : t.text.trim(), '')
    if (t.deliverableTitle) out.push('**Report:** ' + t.deliverableTitle, '')
    for (const d of t.downloads ?? []) out.push('- [' + d.filename + '](' + d.download_url + ')')
    if ((t.downloads?.length ?? 0) > 0) out.push('')
    if (t.incomplete) out.push('_This answer was stopped before it finished._', '')
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** Only http(s) links are written into the document — never javascript: or data: from a payload. */
function safeHref(u: string): string | null {
  return /^https?:\/\//i.test(u.trim()) ? escapeHtml(u.trim()) : null
}

export function threadToHtml(input: ThreadExportInput): string {
  const title = escapeHtml(input.title.trim() || 'Ask Aria conversation')
  const meta = escapeHtml('Exported from Ask Aria' + (input.businessName ? ' · ' + input.businessName : '') + ' · ' + exportStamp(input.exportedAt))
  const body = input.turns.filter(keepTurn).map(t => {
    const who = t.role === 'user' ? 'You' : 'Aria'
    const parts: string[] = []
    if (t.text.trim()) parts.push('<div class="t">' + escapeHtml(t.role === 'aria' ? toClipboardMarkdown(t.text) : t.text.trim()) + '</div>')
    if (t.deliverableTitle) parts.push('<div class="rep">Report · ' + escapeHtml(t.deliverableTitle) + '</div>')
    const files = (t.downloads ?? []).map(d => {
      const href = safeHref(d.download_url)
      return href ? '<li><a href="' + href + '">' + escapeHtml(d.filename) + '</a></li>' : '<li>' + escapeHtml(d.filename) + '</li>'
    })
    if (files.length > 0) parts.push('<ul class="files">' + files.join('') + '</ul>')
    if (t.incomplete) parts.push('<div class="inc">This answer was stopped before it finished.</div>')
    return '<section class="turn ' + (t.role === 'user' ? 'me' : 'aria') + '"><div class="who">' + who + '</div>' + parts.join('') + '</section>'
  }).join('\n')
  return '<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>' + title + '</title><style>'
    + '@page{size:A4;margin:18mm 16mm}'
    + 'body{font-family:Inter,-apple-system,"Segoe UI",Roboto,sans-serif;color:#101828;max-width:760px;margin:32px auto;padding:0 20px;line-height:1.6;font-size:14px}'
    + 'h1{font-family:Fraunces,Georgia,serif;font-style:italic;font-weight:500;font-size:28px;color:#2D5240;margin:0 0 4px}'
    + '.meta{color:#5A6B7F;font-size:12px;margin:0 0 28px;padding-bottom:14px;border-bottom:1px solid #E4E7EC}'
    + '.turn{margin:0 0 18px;break-inside:avoid;page-break-inside:avoid}'
    + '.who{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#5A6B7F;margin-bottom:4px}'
    + '.me .t{background:#F4F1EA;border-radius:12px;padding:10px 14px;display:inline-block}'
    + '.aria .t{border-left:3px solid #7FB897;padding:2px 0 2px 14px}'
    + '.t{white-space:pre-wrap;overflow-wrap:anywhere}'
    + '.rep{margin-top:8px;font-size:13px;color:#2D5240;font-weight:500}'
    + '.files{margin:8px 0 0;padding-left:18px;font-size:13px}.files a{color:#2D5240}'
    + '.inc{margin-top:6px;font-size:12px;color:#B54708}'
    + '@media print{body{margin:0}a{text-decoration:none}}'
    + '</style></head><body><h1>' + title + '</h1><p class="meta">' + meta + '</p>\n' + body + '\n</body></html>'
}

/** `Top sellers this week` → `ask-aria-top-sellers-this-week.md`. */
export function exportFilename(title: string, ext: 'md' | 'html' | 'docx'): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return 'ask-aria-' + (slug || 'conversation') + '.' + ext
}

/**
 * Browser-only: save a string as a file. The object URL is revoked a beat later, not at once —
 * Safari cancels a download whose URL is revoked in the same task as the click.
 */
export function saveTextFile(filename: string, mime: string, content: string): void {
  saveBlobFile(filename, new Blob([content], { type: mime }))
}

export function saveBlobFile(filename: string, blob: Blob): void {
  if (typeof window === 'undefined') return
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

/**
 * Browser-only: open the document and the print dialog, so "Save as PDF" is one step. Returns false
 * when a popup blocker refused the window, so the caller can say so instead of doing nothing.
 */
export function printHtmlDocument(html: string): boolean {
  if (typeof window === 'undefined') return false
  const w = window.open('', '_blank')
  if (!w) return false
  w.document.open()
  w.document.write(html)
  w.document.close()
  w.focus()
  w.print()
  return true
}
