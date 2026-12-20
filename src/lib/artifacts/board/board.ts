// PARITY-7 P3 (C7) — the PLAN BOARD: columns of sticky notes with light arrows between notes.
// Aria drafts one ("plan the Christmas week"); the owner edits it. Pure: shape, render, markdown.
//
// Stored on the artifact head (aria_task_outputs.data_snapshot.board, rev-checked on every save — no
// new table; read live 21 Dec 2026). Aria's drafts are versions (aria_artifact_versions, source =
// the markdown + JSON below), so the owner can always get Aria's original back.
//
// Grounding: notes Aria writes go through the same scrub as every artifact — a typed dollar amount or
// percentage becomes "unknown", dietary claims are removed. Figures Aria wants on a note come from the
// ledger ({{fig:key}}), resolved to their value AND label when the draft is made. The owner's own
// typing is never scrubbed — it is their board.

import { cleanModelText } from '../guards'
import { formatFigure, esc } from '../design/format'
import { FIG_RE } from '../spec'
import type { ArtifactCheckIssue, ArtifactLedger } from '../types'
import type { Palette } from '../design/tokens'

export const NOTE_COLORS = ['yellow', 'green', 'pink', 'blue', 'grey'] as const
export type NoteColor = typeof NOTE_COLORS[number]
export interface BoardColumn { id: string; title: string }
export interface BoardNote { id: string; col: string; text: string; color: NoteColor; done?: boolean }
export interface BoardArrow { from: string; to: string; label?: string }
export interface Board { version: 1; title: string; columns: BoardColumn[]; notes: BoardNote[]; arrows: BoardArrow[] }

export const BOARD_LIMITS = { columns: 12, notes: 200, arrows: 100, text: 400, title: 120 }
const ID_RE = /^[a-z0-9_-]{1,40}$/

function str(v: unknown, max: number): string { return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '' }

export interface NormaliseBoardOpts {
  /** Model text: scrub typed figures and dietary claims, resolve {{fig:key}}. Owner text: false. */
  fromModel: boolean
  ledger?: ArtifactLedger | null
  issues?: ArtifactCheckIssue[]
}

/** Resolve {{fig:key}} to "A$4,446.90 (Takings — last 7 days)"; an unknown key → "unknown". */
export function resolveFigures(text: string, ledger: ArtifactLedger | null | undefined, issues: ArtifactCheckIssue[]): string {
  return text.replace(FIG_RE, (_m, k: string) => {
    const f = ledger?.figures[k]
    if (!f) { issues.push({ code: 'unknown_key', detail: 'a note referenced a figure that does not exist: ' + k }); return 'unknown' }
    if (f.value === null) issues.push({ code: 'unknown_figure', detail: f.label + ' is unknown (no verified figure)' })
    return formatFigure(f) + ' (' + f.label + ')'
  })
}

/**
 * Re-read any board (a model draft, or what the owner's browser sent) into the closed shape. Never
 * throws. Ids are kept when valid and unique, made up otherwise; arrows to missing notes are dropped.
 */
export function normaliseBoard(raw: unknown, fallbackTitle: string, o: NormaliseBoardOpts): Board {
  const issues = o.issues ?? []
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const text = (v: unknown, max: number) => {
    const t = str(v, max)
    if (!o.fromModel || !t) return t
    // Scrub FIRST (typed figures / dietary claims in the model's own words), THEN put in ledger values.
    return resolveFigures(cleanModelText(t, issues).trim(), o.ledger, issues)
  }
  const used = new Set<string>()
  const uid = (v: unknown, prefix: string, i: number) => {
    let id = typeof v === 'string' && ID_RE.test(v) && !used.has(v) ? v : prefix + (i + 1)
    for (let n = 2; used.has(id); n++) id = prefix + (i + 1) + '_' + n
    used.add(id); return id
  }
  const columns: BoardColumn[] = (Array.isArray(b.columns) ? b.columns : []).slice(0, BOARD_LIMITS.columns).map((c, i) => {
    const r = (c && typeof c === 'object' ? c : { title: c }) as Record<string, unknown>
    return { id: uid(r.id, 'c', i), title: text(r.title, 60) || 'Column ' + (i + 1) }
  })
  if (!columns.length) columns.push({ id: uid('todo', 'c', 0), title: 'To do' }, { id: uid('doing', 'c', 1), title: 'Doing' }, { id: uid('done', 'c', 2), title: 'Done' })
  const colIds = new Set(columns.map(c => c.id))
  const colByTitle = new Map(columns.map(c => [c.title.toLowerCase(), c.id]))
  const notes: BoardNote[] = []
  const rawNotes = Array.isArray(b.notes) ? b.notes : []
  const noteIdByIndex: (string | null)[] = []
  for (let i = 0; i < rawNotes.length && notes.length < BOARD_LIMITS.notes; i++) {
    const r = (rawNotes[i] && typeof rawNotes[i] === 'object' ? rawNotes[i] : {}) as Record<string, unknown>
    const t = text(r.text, BOARD_LIMITS.text)
    if (!t) { noteIdByIndex.push(null); continue }
    const colRef = typeof r.col === 'string' ? r.col : typeof r.column === 'string' ? r.column : ''
    const col = colIds.has(colRef) ? colRef : colByTitle.get(colRef.trim().toLowerCase()) ?? columns[0]!.id
    const id = uid(r.id, 'n', i)
    noteIdByIndex.push(id)
    notes.push({ id, col, text: t, color: (NOTE_COLORS as readonly string[]).includes(String(r.color)) ? r.color as NoteColor : 'yellow', done: r.done === true || undefined })
  }
  const noteIds = new Set(notes.map(n => n.id))
  const ref = (v: unknown): string | null => {
    if (typeof v === 'string' && noteIds.has(v)) return v
    if (typeof v === 'number' && Number.isInteger(v)) return noteIdByIndex[v] ?? null // drafts may point by index
    return null
  }
  const arrows: BoardArrow[] = []
  for (const a of (Array.isArray(b.arrows) ? b.arrows : []).slice(0, BOARD_LIMITS.arrows)) {
    const r = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>
    const from = ref(r.from), to = ref(r.to)
    if (!from || !to || from === to || arrows.some(x => x.from === from && x.to === to)) continue
    const label = text(r.label, 40)
    arrows.push(label ? { from, to, label } : { from, to })
  }
  return { version: 1, title: text(b.title, BOARD_LIMITS.title) || fallbackTitle, columns, notes, arrows }
}

/** Markdown of the board — the version's source text, and what "copy as text" gives the owner. */
export function boardMarkdown(b: Board): string {
  const byId = new Map(b.notes.map(n => [n.id, n]))
  const lines = ['# ' + b.title, '']
  for (const c of b.columns) {
    lines.push('## ' + c.title)
    const ns = b.notes.filter(n => n.col === c.id)
    if (!ns.length) lines.push('_(empty)_')
    for (const n of ns) lines.push('- [' + (n.done ? 'x' : ' ') + '] ' + n.text)
    lines.push('')
  }
  if (b.arrows.length) {
    lines.push('## Links')
    for (const a of b.arrows) lines.push('- ' + (byId.get(a.from)?.text.slice(0, 60) ?? a.from) + ' → ' + (byId.get(a.to)?.text.slice(0, 60) ?? a.to) + (a.label ? ' (' + a.label + ')' : ''))
    lines.push('')
  }
  return lines.join('\n')
}

/** The version source: readable markdown + the exact board as JSON (so a version can be restored). */
export function boardSource(b: Board): string {
  return boardMarkdown(b) + '\n```json\n' + JSON.stringify(b) + '\n```\n'
}

export function boardFromSource(src: string): Board | null {
  const m = /```json\n([\s\S]*?)\n```\s*$/.exec(String(src ?? ''))
  if (!m) return null
  try { return normaliseBoard(JSON.parse(m[1]!), 'Plan', { fromModel: false }) } catch { return null }
}

const COLOR_HEX: Record<NoteColor, string> = { yellow: '#FFF3B0', green: '#DDEFD9', pink: '#F9DDE6', blue: '#DCE8F7', grey: '#ECECEC' }

/** Static page of the board (preview, PDF/PNG, share). The live editor is BoardEditor.tsx. */
export function boardHtml(b: Board, p: Palette, businessName: string | null, dateText: string): string {
  const byId = new Map(b.notes.map(n => [n.id, n]))
  const cols = b.columns.map(c => '<section class="col"><h2>' + esc(c.title) + ' <span>' + b.notes.filter(n => n.col === c.id).length + '</span></h2>'
    + b.notes.filter(n => n.col === c.id).map(n => '<div class="note' + (n.done ? ' done' : '') + '" style="background:' + COLOR_HEX[n.color] + '">' + esc(n.text) + '</div>').join('')
    + '</section>').join('')
  const links = b.arrows.length ? '<section class="links"><h2>Links</h2><ul>' + b.arrows.map(a => '<li>' + esc(byId.get(a.from)?.text.slice(0, 80) ?? '') + ' <b>→</b> ' + esc(byId.get(a.to)?.text.slice(0, 80) ?? '') + (a.label ? ' <i>(' + esc(a.label) + ')</i>' : '') + '</li>').join('') + '</ul></section>' : ''
  return '<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(b.title) + '</title><style>'
    + `@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box;margin:0;padding:0}body{background:${p.paper};color:${p.ink};font:14px/1.45 ${p.bodyFont};padding:18px}
.mast{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:${p.muted};display:flex;justify-content:space-between;margin-bottom:8px}
h1{font-family:${p.displayFont};font-style:italic;font-weight:600;color:${p.primary};font-size:30px;margin-bottom:14px}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;align-items:start}
.col{background:${p.surface};border-radius:14px;padding:10px}.col h2{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${p.muted};margin:2px 4px 8px;display:flex;justify-content:space-between}
.note{border-radius:10px;padding:10px 12px;margin-bottom:8px;box-shadow:0 1px 2px rgba(0,0,0,.08);break-inside:avoid;white-space:pre-wrap}.note.done{opacity:.55;text-decoration:line-through}
.links{margin-top:16px}.links h2{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${p.muted};margin-bottom:6px}.links li{margin:3px 0 3px 18px}`
    + '</style></head><body><div class="mast"><span>' + esc(businessName ?? '') + ' · Plan board</span><span>' + esc(dateText) + '</span></div><h1>' + esc(b.title) + '</h1><div class="cols">' + cols + '</div>' + links + '</body></html>'
}

/** "Plan the Christmas week" in the board page / Ask: claimed only with a board word, never a bare "plan …". */
export const BOARD_RE = /\b(plan(ning)? board|whiteboard|white board|kanban|sticky notes?|post[- ]?it notes?|planning wall|vision board)\b/i
