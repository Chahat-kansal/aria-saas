/**
 * CATCH-1 — the one place every <CatchInput> on the page registers, so a file dropped or pasted
 * ANYWHERE finds the input it belongs to. A tiny external store (useSyncExternalStore): no context
 * provider, no edit to the root layout — the first mounted CatchInput hosts the stage.
 */
import { acceptMatches, describeAccept, pickTargets, plainError, prefersReducedMotion, readCatch, setInputFiles, type CatchRead, type FileMeta } from './catch-core'

export interface CatchTarget {
  id: string
  order: number
  accept: string
  multiple: boolean
  label: string
  primary: boolean
  input: () => HTMLInputElement | null
  disabled: () => boolean
  /** Ask's composer passes this so a "next step" fills its own box instead of navigating. */
  onSuggest?: (text: string) => void
}

export type CardState = 'flying' | 'catching' | 'caught' | 'error'

export interface CatchCard {
  id: string
  targetId: string
  targetLabel: string
  files: File[]
  name: string
  size: number
  type: string
  thumb: string | null
  read: CatchRead
  state: CardState
  error: string | null
  from: { x: number; y: number } | null
  at: number
}

export interface Choice { files: File[]; ids: string[]; from: { x: number; y: number } | null }

export interface CatchState {
  targets: CatchTarget[]
  drag: { active: boolean; x: number; y: number }
  cards: CatchCard[]
  choice: Choice | null
  trayFor: string | null
  recent: File[]
  /** Files waiting for another page's input (a "next step" that moves the file there). */
  handoff: { files: File[]; path: string; at: number } | null
}

let seq = 0
let order = 0
let state: CatchState = { targets: [], drag: { active: false, x: 0, y: 0 }, cards: [], choice: null, trayFor: null, recent: [], handoff: null }
const subs = new Set<() => void>()

function set(patch: Partial<CatchState>) {
  state = { ...state, ...patch }
  subs.forEach(fn => fn())
}

export const catchStore = {
  get: () => state,
  subscribe(fn: () => void) { subs.add(fn); return () => { subs.delete(fn) } },
  /** Test seam: start from nothing. */
  reset() { seq = 0; order = 0; state = { targets: [], drag: { active: false, x: 0, y: 0 }, cards: [], choice: null, trayFor: null, recent: [], handoff: null }; subs.forEach(fn => fn()) },
}

export function nextId(prefix: string) { seq += 1; return prefix + seq }

export function register(t: Omit<CatchTarget, 'order'>): () => void {
  order += 1
  const target: CatchTarget = { ...t, order }
  set({ targets: [...state.targets.filter(x => x.id !== t.id), target] })
  return () => set({ targets: state.targets.filter(x => x.id !== t.id), trayFor: state.trayFor === t.id ? null : state.trayFor })
}

export function update(id: string, patch: Partial<CatchTarget>) {
  set({ targets: state.targets.map(t => (t.id === id ? { ...t, ...patch } : t)) })
}

/** The page's leader: the first-registered target hosts the overlay, dock and tray. */
export function leaderId(): string | null { return state.targets[0]?.id ?? null }

export function visible(t: CatchTarget): boolean {
  const el = t.input()
  if (!el || !el.isConnected) return false
  // Our native input is visually hidden but laid out, so it has boxes unless a closed panel /
  // display:none ancestor hides it. Where there is no layout at all (jsdom) walk the ancestors.
  if (typeof el.getClientRects === 'function' && el.getClientRects().length > 0) return true
  for (let a: Element | null = el.parentElement; a; a = a.parentElement) {
    if ((a as HTMLElement).hidden) return false
    try { if (getComputedStyle(a).display === 'none') return false } catch { /* no style engine */ }
  }
  return true
}

export function liveTargets() {
  return state.targets.map(t => ({ ...t, visible: visible(t), disabled: t.disabled() }))
}

export function setDrag(active: boolean, x = 0, y = 0) {
  if (state.drag.active === active && state.drag.x === x && state.drag.y === y) return
  set({ drag: { active, x, y } })
}

export function openTray(id: string | null) { set({ trayFor: id }) }
export function clearChoice() { set({ choice: null }) }

/**
 * Files arrived without a destination (drop / paste anywhere). One fitting input → straight in.
 * Several → Aria asks where, on the stage (not a dialog: a row of named destinations).
 * None → a card that says so in plain words, and nothing is lost silently.
 */
export function route(files: File[], from: { x: number; y: number } | null): 'caught' | 'choose' | 'none' {
  if (files.length === 0) return 'none'
  const picks = pickTargets(liveTargets(), files)
  if (picks.length === 0) {
    const f = files[0]
    pushCard({
      id: nextId('c'), targetId: '', targetLabel: '', files, name: f.name, size: f.size, type: f.type, thumb: null,
      read: readCatch(f), state: 'error', error: 'Nothing on this page takes ' + (f.type.startsWith('image/') ? 'a photo' : 'that file') + '. Open the place it belongs (or Ask Aria) and drop it there.',
      from, at: Date.now(),
    })
    return 'none'
  }
  // Same label on every candidate (e.g. one list rendered per row) → the first is fine.
  const distinct = Array.from(new Map(picks.map(p => [p.label, p])).values())
  if (distinct.length === 1 || picks[0].primary) { deliver(picks[0].id, files, from); return 'caught' }
  set({ choice: { files, ids: distinct.slice(0, 4).map(p => p.id), from } })
  return 'choose'
}

function pushCard(card: CatchCard) {
  set({ cards: [...state.cards.slice(-3), card] })
}

export function patchCard(id: string, patch: Partial<CatchCard>) {
  set({ cards: state.cards.map(c => (c.id === id ? { ...c, ...patch } : c)) })
}

export function dismissCard(id: string) {
  const c = state.cards.find(x => x.id === id)
  if (c?.thumb && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') { try { URL.revokeObjectURL(c.thumb) } catch { /* already gone */ } }
  set({ cards: state.cards.filter(x => x.id !== id) })
}

/** The latest card for a target — its busy/error props drive this one. */
export function latestCardFor(targetId: string): CatchCard | null {
  for (let i = state.cards.length - 1; i >= 0; i--) if (state.cards[i].targetId === targetId) return state.cards[i]
  return null
}

/**
 * Hand files to a target: keep what its `accept` allows (anything else is SAID, on a card), honour
 * single-file inputs, put a card in flight, then give the files to the site's real input so its own
 * handler, endpoint and validation run unchanged.
 */
export function deliver(targetId: string, incoming: File[], from: { x: number; y: number } | null, opts?: { hasBusy?: boolean }): string | null {
  const t = state.targets.find(x => x.id === targetId)
  if (!t) return null
  const ok = incoming.filter(f => acceptMatches(t.accept, f))
  const refused = incoming.filter(f => !acceptMatches(t.accept, f))
  const files = t.multiple ? ok : ok.slice(0, 1)
  set({ choice: null, trayFor: null })
  const lead = files[0] ?? incoming[0]
  if (!lead) return null
  const id = nextId('c')
  const thumb = lead.type.startsWith('image/') && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? safeObjectUrl(lead) : null
  const path = typeof window !== 'undefined' ? window.location.pathname : null
  if (files.length === 0) {
    pushCard({
      id, targetId, targetLabel: t.label, files: incoming, name: lead.name, size: lead.size, type: lead.type, thumb, read: readCatch(lead, null, path),
      state: 'error', error: t.label + ' takes ' + describeFor(t.accept) + ' — “' + lead.name + '” isn’t one.', from, at: Date.now(),
    })
    return id
  }
  const reduced = prefersReducedMotion()
  pushCard({
    id, targetId, targetLabel: t.label, files, name: files.length > 1 ? files.length + ' files' : lead.name,
    size: files.reduce((s, f) => s + (f.size || 0), 0), type: lead.type, thumb, read: readCatch(lead, null, path),
    state: reduced || !from ? 'catching' : 'flying',
    error: refused.length > 0 ? 'Left out: ' + refused.map(f => f.name).join(', ') + ' (not a type this takes).' : null,
    from: reduced ? null : from, at: Date.now(),
  })
  if (!reduced && from) setTimeout(() => { const c = state.cards.find(x => x.id === id); if (c && c.state === 'flying') patchCard(id, { state: 'catching' }) }, 520)
  if (!opts?.hasBusy) setTimeout(() => { const c = state.cards.find(x => x.id === id); if (c && (c.state === 'catching' || c.state === 'flying')) patchCard(id, { state: 'caught' }) }, reduced ? 0 : 900)
  set({ recent: [...files, ...state.recent.filter(r => !files.includes(r))].slice(0, 8) })
  const input = t.input()
  if (input) {
    try { setInputFiles(input, files) } catch (e) { patchCard(id, { state: 'error', error: plainError(e) }) }
  } else {
    patchCard(id, { state: 'error', error: 'That spot closed before the file arrived. Try again.' })
  }
  // The instant read gets sharper once the header row of a sheet / text file is in hand.
  if (/\.(csv|tsv|txt)$/i.test(lead.name) || lead.type.startsWith('text/')) {
    sniffText(lead).then(text => { if (text != null) patchCard(id, { read: readCatch(lead, text, path) }) }).catch(() => { /* the name-based read stands */ })
  }
  return id
}

function describeFor(accept: string): string { return describeAccept(accept) }

function safeObjectUrl(f: File): string | null { try { return URL.createObjectURL(f) } catch { return null } }

/** The first 4 KB of a text file — enough for a header row, never the whole file. */
export async function sniffText(f: File): Promise<string | null> {
  try {
    const part = f.slice(0, 4096)
    if (typeof (part as Blob).text === 'function') return await (part as Blob).text()
    return await new Promise<string | null>(res => {
      const r = new FileReader()
      r.onload = () => res(typeof r.result === 'string' ? r.result : null)
      r.onerror = () => res(null)
      r.readAsText(part)
    })
  } catch { return null }
}

export function retry(cardId: string) {
  const c = state.cards.find(x => x.id === cardId)
  if (!c || !c.targetId) return
  dismissCard(cardId)
  deliver(c.targetId, c.files, null)
}

/** A next step that moves the file to another Aria page: park it here, the page's input takes it. */
export function setHandoff(files: File[], path: string) { set({ handoff: { files, path, at: Date.now() } }) }

/** Called by each CatchInput on mount: is there a parked file for me? (≤ 2 minutes old.) */
export function takeHandoff(t: { accept: string }, pathname: string): File[] | null {
  const h = state.handoff
  if (!h) return null
  if (Date.now() - h.at > 120_000) { set({ handoff: null }); return null }
  if (!(pathname === h.path || pathname.startsWith(h.path + '/'))) return null
  const files = h.files.filter((f: FileMeta & File) => acceptMatches(t.accept, f))
  if (files.length === 0) return null
  set({ handoff: null })
  return files
}
