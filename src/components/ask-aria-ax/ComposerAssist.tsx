'use client'
/**
 * PARITY-10 P3 — the composer's `/` and `@`.
 *
 *   `/`  at the start of the box lists Aria's job skills and the owner's taught skills; tapping one puts
 *        `/slash ` in the box (Enter then runs it in the skill lane).
 *   `@`  before a word searches this business's products, staff, suppliers and customers; tapping one puts
 *        `@Name ` in the box and adds the record to the turn as a chip — the turn sends `{ type, id }` only
 *        and the server re-reads it (src/lib/aria/mentions.ts).
 *
 * Phone first: rows are 44px tall, the list sits above the box, everything is a tap (no hover), and the
 * picked records show as removable chips with a 44px remove target.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { activeMention, activeSlash } from './composer-tokens'
import { originPop } from '@/components/motion/enhancers'

/** The last two come only from a record's own page (AskAboutLink): the `@` list never offers them. */
export type MentionKind = 'product' | 'staff' | 'supplier' | 'customer' | 'crm_customer' | 'sale'
export interface MentionPick { type: MentionKind; id: string; label: string }
interface Hit { type: MentionKind; id: string; label: string; sub: string | null }
interface SlashItem { slash: string; name: string; icon: string; description: string }

const KIND_ICON: Record<MentionKind, string> = { product: '📦', staff: '👤', supplier: '🚚', customer: '🙂', crm_customer: '🙂', sale: '🧾' }
const KIND_LABEL: Record<MentionKind, string> = { product: 'Product', staff: 'Staff', supplier: 'Supplier', customer: 'Customer', crm_customer: 'Customer', sale: 'Sale' }

const S = {
  list: { position: 'absolute' as const, left: 0, right: 0, bottom: 'calc(100% + 6px)', maxHeight: 300, overflowY: 'auto' as const, background: 'var(--bg-surface, #fff)', border: '1px solid rgba(45,82,64,0.18)', borderRadius: 12, boxShadow: '0 8px 28px rgba(0,0,0,0.16)', zIndex: 40, padding: 4 },
  row: { display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 44, padding: '6px 10px', border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', textAlign: 'left' as const, color: 'inherit', font: 'inherit' },
  sub: { fontSize: 12, opacity: 0.65, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const },
  head: { fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' as const, opacity: 0.6, padding: '6px 10px 2px' },
}

export function ComposerAssist({ value, onChange, mentions, onMentionsChange }: {
  value: string
  onChange: (next: string) => void
  mentions: MentionPick[]
  onMentionsChange: (next: MentionPick[]) => void
}) {
  const [slashItems, setSlashItems] = useState<SlashItem[] | null>(null)
  const [hits, setHits] = useState<Hit[]>([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const slash = activeSlash(value)
  const at = activeMention(value)

  // `/` — load the skill list once, the first time it is wanted.
  useEffect(() => {
    if (slash === null || slashItems) return
    let live = true
    fetch('/api/aria/skills').then(r => (r.ok ? r.json() : null)).then(d => {
      if (!live || !d) return
      const jobs = ((d.job_skills ?? []) as Array<{ slash: string; name: string; icon: string; description: string }>).map(j => ({ slash: j.slash, name: j.name, icon: j.icon, description: j.description }))
      const taught = ((d.skills ?? []) as Array<{ name: string; icon: string | null; enabled: boolean; taught?: { slash: string; steps: string[] } | null }>)
        .filter(s => s.enabled && s.taught).map(s => ({ slash: s.taught!.slash, name: s.name, icon: s.icon ?? '🧩', description: s.taught!.steps.length + ' step(s), taught by you' }))
      setSlashItems([...jobs, ...taught])
    }).catch(() => { if (live) setSlashItems([]) })
    return () => { live = false }
  }, [slash, slashItems])

  // `@` — search as the owner types, 200 ms after the last key.
  const q = at?.query ?? null
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current)
    if (!q) { setHits([]); setSearchError(null); return }
    timer.current = setTimeout(() => {
      setSearching(true)
      fetch('/api/aria/mentions?q=' + encodeURIComponent(q))
        .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error ?? 'Search failed'); return d })
        .then(d => { setHits((d.results ?? []) as Hit[]); setSearchError(null) })
        .catch((e: Error) => { setHits([]); setSearchError(e.message) })
        .finally(() => setSearching(false))
    }, 200)
    return () => { if (timer.current) clearTimeout(timer.current) }
  }, [q])

  const shownSlash = useMemo(() => (slash === null || !slashItems ? [] : slashItems.filter(i => i.slash.startsWith(slash) || i.name.toLowerCase().includes(slash))), [slash, slashItems])

  const key = slash !== null ? 'slash:' + slash : q ? 'at:' + q : null
  const open = key !== null && dismissed !== key && (slash !== null ? shownSlash.length > 0 : true)

  function pickSlash(s: SlashItem) { onChange('/' + s.slash + ' ') }
  function pickHit(h: Hit) {
    if (!at) return
    onChange(value.slice(0, at.start) + '@' + h.label + ' ')
    if (!mentions.some(m => m.type === h.type && m.id === h.id)) onMentionsChange([...mentions, { type: h.type, id: h.id, label: h.label }].slice(0, 8))
  }

  return (
    <>
      {mentions.length > 0 && (
        <div className="ax-attach" aria-label="Records in this question">
          {mentions.map(m => (
            <span className="ax-chip" key={m.type + m.id}>
              <span aria-hidden>{KIND_ICON[m.type]}</span>
              <span className="n">{m.label}</span>
              <button aria-label={'Remove ' + m.label} style={{ minWidth: 44, minHeight: 44 }} onClick={() => onMentionsChange(mentions.filter(x => !(x.type === m.type && x.id === m.id)))}>✕</button>
            </span>
          ))}
        </div>
      )}
      {open && (
        <div ref={originPop} style={S.list} role="listbox" aria-label={slash !== null ? 'Skills' : 'Records'} onKeyDown={e => { if (e.key === 'Escape') setDismissed(key) }}>
          {slash !== null ? (
            <>
              <div style={S.head}>Skills</div>
              {shownSlash.map(s => (
                <button key={s.slash} role="option" aria-selected={false} style={S.row} onClick={() => pickSlash(s)}>
                  <span aria-hidden style={{ fontSize: 18, width: 24, textAlign: 'center' }}>{s.icon}</span>
                  <span style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>/{s.slash} <span style={{ fontWeight: 400, opacity: 0.7 }}>{s.name}</span></div>
                    <div style={S.sub}>{s.description}</div>
                  </span>
                </button>
              ))}
            </>
          ) : (
            <>
              {searching && hits.length === 0 && <div style={{ ...S.sub, padding: '12px 10px' }}>Searching your records…</div>}
              {searchError && <div style={{ ...S.sub, padding: '12px 10px', color: '#B42318', opacity: 1 }} role="status">{searchError}</div>}
              {!searching && !searchError && hits.length === 0 && <div style={{ ...S.sub, padding: '12px 10px' }}>No product, staff member, supplier or customer called “{q}”.</div>}
              {hits.map(h => (
                <button key={h.type + h.id} role="option" aria-selected={false} style={S.row} onClick={() => pickHit(h)}>
                  <span aria-hidden style={{ fontSize: 18, width: 24, textAlign: 'center' }}>{KIND_ICON[h.type]}</span>
                  <span style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{h.label}</div>
                    <div style={S.sub}>{KIND_LABEL[h.type]}{h.sub ? ' · ' + h.sub : ''}</div>
                  </span>
                </button>
              ))}
            </>
          )}
          <button style={{ ...S.row, justifyContent: 'center', opacity: 0.7, fontSize: 13 }} onClick={() => setDismissed(key)}>Close</button>
        </div>
      )}
    </>
  )
}
