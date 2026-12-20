/**
 * ASK-PARITY-1 PHASE 1 — WHAT A TURN PRODUCED, BESIDES ITS WORDS.
 *
 * The brain returns files (`downloads`: xlsx/csv/pdf/html reports, generated posters) and
 * deliverables (an `aria_task_outputs` row, referenced in the stored text as `[DELIVERABLE:<id>]`).
 * The default Ask Aria surface used to strip the sentinel and drop both, so the owner read
 * "Here's your <title>:" followed by nothing, and "Here's your poster!" with no poster.
 *
 * Pure, client-safe helpers — no fetch, no React — shared by BOTH surfaces so the classic page and
 * the default surface cannot disagree about what a stored message contains (failure pattern #4).
 * `recoverStoredDownloads` and `cleanStoredAssistantContent` are the classic page's
 * `loadConversation` logic MOVED here unchanged, not a second copy of it.
 */

export interface TurnDownload {
  filename: string
  download_url: string
  rows: number
  format: string
}

export interface TurnDeliverable {
  id: string
  kind: string
  title: string
  html: string
  /** BRAIN-8 — true for an artifact-engine output (versions, formats, live status). Additive. */
  artifact?: boolean
}

/** BRAIN-8 — aria_task_outputs.output_kind values only the artifact engine writes. */
const ARTIFACT_OUTPUT_KINDS = new Set(['document', 'pdf', 'slides', 'spreadsheet', 'chart', 'mini_app', 'image', 'menu', 'other'])

const SENTINEL_GLOBAL = /\[DELIVERABLE:([^\]]+)\]/g

/** Every deliverable id referenced in a message, in order, de-duplicated. */
export function extractDeliverableIds(text: string | null | undefined): string[] {
  const out: string[] = []
  for (const m of String(text ?? '').matchAll(SENTINEL_GLOBAL)) {
    const id = (m[1] ?? '').trim()
    if (id && !out.includes(id)) out.push(id)
  }
  return out
}

/** The text with the sentinel removed — byte-identical to the regex both surfaces already used. */
export function stripDeliverableSentinels(text: string | null | undefined): string {
  return String(text ?? '').replace(/\s*\[DELIVERABLE:[^\]]+\]\s*/g, '').trim()
}

/**
 * Accept only well-formed download rows. A row without a URL renders a link to nowhere, which is
 * worse than no row; an unknown format is kept (it still downloads) and labelled generically.
 */
export function normaliseDownloads(raw: unknown): TurnDownload[] {
  if (!Array.isArray(raw)) return []
  const out: TurnDownload[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const url = typeof o.download_url === 'string' ? o.download_url.trim() : ''
    if (!url) continue
    const filename = typeof o.filename === 'string' && o.filename.trim() ? o.filename.trim() : (url.split('/').pop()?.split('?')[0] || 'file')
    const fmtRaw = typeof o.format === 'string' && o.format.trim() ? o.format.trim().toLowerCase() : (filename.split('.').pop() ?? '').toLowerCase()
    const rows = Number(o.rows)
    out.push({ filename, download_url: url, rows: Number.isFinite(rows) && rows > 0 ? rows : 0, format: fmtRaw })
  }
  return out
}

/** A download that should be shown as a picture, not a file chip. */
export function isImageDownload(dl: Pick<TurnDownload, 'format' | 'filename'>): boolean {
  const f = (dl.format || (dl.filename.split('.').pop() ?? '')).toLowerCase()
  return f === 'png' || f === 'jpg' || f === 'jpeg' || f === 'webp' || f === 'gif'
}

/**
 * MOVED from classic/page.tsx `loadConversation`: a stored assistant message with no `downloads`
 * may still carry its image as a markdown link to storage. Recover those as downloads.
 */
export function recoverStoredDownloads(role: string, content: string, stored: unknown): TurnDownload[] {
  const downloads = normaliseDownloads(stored)
  if (downloads.length === 0 && role === 'assistant') {
    const imgMatches = String(content ?? '').matchAll(/!\[[^\]]*\]\((https?:\/\/[^)]+supabase[^)]+\.(?:png|jpg|jpeg|webp))\)/g)
    for (const match of imgMatches) {
      const url = match[1]!
      const filename = url.split('/').pop()?.split('?')[0] ?? 'image.png'
      const ext = filename.split('.').pop() ?? 'png'
      downloads.push({ filename, download_url: url, rows: 0, format: ext })
    }
  }
  return downloads
}

/** MOVED from classic/page.tsx `loadConversation`: the cleanup applied to a stored assistant message. */
export function cleanStoredAssistantContent(content: string): string {
  return String(content ?? '')
    .replace(/\n\n\[Context from data lookup:[\s\S]*?\]$/g, '')
    .replace(/\s*\[DELIVERABLE:[^\]]+\]\s*/g, '')
    .replace(/!\[[^\]]*\]\(https?:\/\/[^)]*supabase[^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]*supabase[^)]+\)/g, '')
    .replace(/https?:\/\/[^\s]*supabase[^\s]*/g, '')
    .replace(/\n\s*\n\s*\n/g, '\n\n').trim()
}

/** A live payload's `deliverable`, accepted only when it is whole. */
export function normaliseDeliverable(raw: unknown): TurnDeliverable | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const id = typeof o.id === 'string' ? o.id.trim() : ''
  if (!id) return null
  const kind = typeof o.kind === 'string' ? o.kind : (typeof o.output_kind === 'string' ? o.output_kind : 'dashboard')
  return {
    id,
    kind,
    title: typeof o.title === 'string' && o.title.trim() ? o.title : 'Your report',
    html: typeof o.html === 'string' ? o.html : (typeof o.render_html === 'string' ? o.render_html : ''),
    ...(o.artifact === true || ARTIFACT_OUTPUT_KINDS.has(kind) ? { artifact: true } : {}),
  }
}
