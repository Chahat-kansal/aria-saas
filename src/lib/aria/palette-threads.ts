import { toNullableUuid } from '@/lib/utils/uuid-helpers'
import { threadSearch } from '@/lib/aria/thread-session'

/**
 * PARITY-15A PHASE 1 — ⌘K JUMPS STRAIGHT INTO A PAST ASK THREAD.
 *
 * The command palette (`AriaCommandBar`) knew the product's pages and could ask a separate Haiku
 * brain a one-line question. It could not find the conversation the owner had with Aria last
 * Tuesday. Everything needed to do that already existed and is REUSED here, not rebuilt:
 *
 *   · `/api/aria/ask/history`  — the owner's 50 most recent threads, titles included, business-scoped
 *   · `/api/aria/ask/search`   — GIN full-text over title + EVERY message (so the first message too)
 *   · `?c=<uuid>`              — M11's thread URL; `/dashboard/ask-aria` restores that thread on load
 *
 * Why both reads: the full-text index matches whole words (`websearch_to_tsquery`), so typing
 * "christ" finds nothing until "christmas" is complete. The title list gives instant substring
 * matches while the owner is still typing; the index then adds threads whose words appear anywhere
 * in the conversation. Title hits rank first, duplicates collapse to one row.
 *
 * Pure functions only — the palette is the one caller, and these are what the tests exercise.
 */

export interface PaletteThreadSource {
  id: string
  title: string | null
  last_message_at?: string | null
  pinned_at?: string | null
  /** search-route rows carry `pinned`, history rows carry `pinned_at` */
  pinned?: boolean
}

export interface PaletteThreadHit {
  id: string
  title: string
  /** where the match was: the title, or a line inside the conversation */
  detail: string
  pinned: boolean
  last_message_at: string | null
}

const UNTITLED = 'Untitled thread'

function isPinned(t: PaletteThreadSource): boolean {
  return Boolean(t.pinned_at) || Boolean(t.pinned)
}

/** Lower-cased, whitespace-split terms of two characters or more. */
export function paletteTerms(q: string): string[] {
  return q.toLowerCase().split(/\s+/).map(s => s.trim()).filter(s => s.length >= 2)
}

/**
 * Threads whose TITLE contains every term (substring, case-insensitive), pinned first then most
 * recent. Fewer than two characters typed matches nothing — an empty palette must not list
 * every conversation the business has ever had.
 */
export function matchThreadTitles(threads: PaletteThreadSource[], q: string, limit = 5): PaletteThreadHit[] {
  const terms = paletteTerms(q)
  if (terms.length === 0) return []
  return threads
    .filter(t => toNullableUuid(t.id) !== null)
    .filter(t => {
      const title = (t.title ?? '').toLowerCase()
      return title.length > 0 && terms.every(term => title.includes(term))
    })
    .sort((a, b) => {
      if (isPinned(a) !== isPinned(b)) return isPinned(a) ? -1 : 1
      return String(b.last_message_at ?? '').localeCompare(String(a.last_message_at ?? ''))
    })
    .slice(0, limit)
    .map(t => ({
      id: t.id,
      title: t.title?.trim() || UNTITLED,
      detail: 'Title match',
      pinned: isPinned(t),
      last_message_at: t.last_message_at ?? null,
    }))
}

/**
 * Title hits first, then full-text hits not already listed. Ids that are not UUIDs are dropped —
 * they could never open (`readThreadId` rejects them) and would be a dead row.
 */
export function mergeThreadHits(
  titleHits: PaletteThreadHit[],
  searchRows: Array<PaletteThreadSource & { snippet?: string | null }>,
  limit = 6,
): PaletteThreadHit[] {
  const seen = new Set<string>()
  const out: PaletteThreadHit[] = []
  for (const h of titleHits) {
    if (seen.has(h.id) || toNullableUuid(h.id) === null) continue
    seen.add(h.id); out.push(h)
  }
  for (const r of searchRows) {
    if (seen.has(r.id) || toNullableUuid(r.id) === null) continue
    seen.add(r.id)
    out.push({
      id: r.id,
      title: r.title?.trim() || UNTITLED,
      detail: (r.snippet ?? '').trim() || 'Matched inside the conversation',
      pinned: isPinned(r),
      last_message_at: r.last_message_at ?? null,
    })
  }
  return out.slice(0, limit)
}

/**
 * The URL that reopens a thread — built by M11's `threadSearch`, so the palette and the Threads
 * panel can never disagree about what a thread link is. Null for a non-UUID id.
 */
export function threadHref(id: string): string | null {
  const ok = toNullableUuid(id)
  if (!ok) return null
  return '/dashboard/ask-aria' + threadSearch(ok, '')
}

/**
 * "Ask Aria this, in a new thread" — the SAME brain the Ask surface uses, via its existing one-shot
 * `?q=` auto-send (S5 phase 4). Null for an empty question.
 */
export function askHref(q: string): string | null {
  const t = q.trim()
  if (!t) return null
  return '/dashboard/ask-aria?q=' + encodeURIComponent(t)
}

/**
 * `/dashboard/ask-aria` restores `?c=` ONCE, on mount. A client-side push to the same page would
 * change the URL and nothing else, so from the Ask surface itself the palette must do a full load.
 */
export function needsFullLoad(currentPath: string | null | undefined, href: string): boolean {
  const onAsk = (currentPath ?? '').startsWith('/dashboard/ask-aria')
  return onAsk && href.startsWith('/dashboard/ask-aria')
}
