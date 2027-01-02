'use client'
import { useCallback, useEffect, useState } from 'react'
import { useBusiness } from '@/components/providers/BusinessProvider'
import { PinToHome } from '@/components/today/HomeTiles'

/**
 * PARITY-8 P4 (C8) — live numbers. Every open re-reads every tile from the canonical helpers (the
 * server does it; nothing is cached here). Each tile shows its source and when it was read; a figure
 * that is not recorded shows "unknown", never 0. The owner can choose which numbers appear.
 */
type Tile = { key: string; label: string; display: string; unknown: boolean; source: { id: string; name: string; as_of: string | null } }
type Live = { id: string; title: string; tiles: Tile[]; as_of: string; tz: string | null; evidence_turn_id: string | null; failed_sources: string[]; catalogue?: { key: string; label: string }[] }

const C = { ink: '#101828', muted: '#475467', forest: '#2D5240', sage: '#7FB897', warn: '#8A4B08', border: 'rgba(16,24,40,0.10)', surface: '#F1F4EF' }

export function LiveNumbersView({ id, compact = false }: { id: string; compact?: boolean }) {
  const businessId = useBusiness()?.id ?? null // M56
  const [d, setD] = useState<Live | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [picked, setPicked] = useState<string[]>([])

  const load = useCallback(async (withCatalogue = false) => {
    setBusy(true)
    try {
      const r = await fetch('/api/aria/live/' + encodeURIComponent(id) + (withCatalogue ? '?catalogue=1' : ''), { cache: 'no-store' })
      const j = await r.json().catch(() => ({})) as Live & { error?: string }
      if (!r.ok) { setErr(j.error ?? 'Could not read your numbers.'); return }
      setD(j); setErr(''); setPicked(j.tiles.map(t => t.key))
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }, [id])

  useEffect(() => { void load() }, [load])

  async function saveTiles() {
    setBusy(true)
    try {
      const r = await fetch('/api/aria/live/' + encodeURIComponent(id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tiles: picked }) })
      const j = await r.json().catch(() => ({})) as { error?: string }
      if (!r.ok) { setErr(j.error ?? 'Not saved.'); return }
      setEditing(false); await load()
    } finally { setBusy(false) }
  }

  const when = d ? new Date(d.as_of).toLocaleString('en-AU', { timeZone: d.tz ?? 'Australia/Melbourne', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : ''
  return (
    <div style={{ padding: compact ? '12px 16px' : 0 }}>
      {!compact && d && <h1 style={{ fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic', fontSize: 28, color: C.forest, marginBottom: 4 }}>{d.title}</h1>}
      <div className="flex flex-wrap items-center gap-2" style={{ fontSize: 12, color: C.muted, marginBottom: 10 }}>
        <span>{d ? 'Read from your records at ' + when : busy ? 'Reading your numbers…' : ''}</span>
        <button type="button" onClick={() => load(editing)} disabled={busy} className="rounded-lg px-3" style={{ minHeight: 44, border: '1px solid ' + C.border, background: '#fff', color: C.ink }}>{busy ? 'Refreshing…' : 'Refresh'}</button>
        {!compact && <button type="button" onClick={() => { setEditing(!editing); if (!editing) void load(true) }} className="rounded-lg px-3" style={{ minHeight: 44, border: '1px solid ' + C.border, background: '#fff', color: C.ink }}>{editing ? 'Cancel' : 'Choose numbers'}</button>}
      </div>
      {err && <div style={{ color: C.warn, fontSize: 13, marginBottom: 8 }}>{err}</div>}
      {d && d.failed_sources.length > 0 && <div style={{ color: C.warn, fontSize: 12, marginBottom: 8 }}>Some records could not be read just now ({d.failed_sources.join('; ')}), so those numbers show as unknown.</div>}
      {d && !editing && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          {d.tiles.map(t => (
            <div key={t.key} style={{ background: C.surface, borderRadius: 14, padding: '12px 14px', borderTop: '3px solid ' + C.sage }} data-source={t.source.id}>
              <div style={{ fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: C.muted }}>{t.label}</div>
              <div style={{ fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic', fontWeight: 600, fontSize: t.unknown ? 18 : 26, color: t.unknown ? C.warn : C.forest, margin: '4px 0' }}>{t.display}</div>
              <div style={{ fontSize: 11, color: C.muted }}>Source: {t.source.name}</div>
              {businessId && <PinToHome businessId={businessId} figure={t.key} />}
            </div>
          ))}
        </div>
      )}
      {d && editing && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 6 }}>
            {(d.catalogue ?? []).map(f => (
              <label key={f.key} className="flex items-center gap-3 rounded-lg px-3" style={{ minHeight: 44, border: '1px solid ' + C.border, background: '#fff', fontSize: 14 }}>
                <input type="checkbox" checked={picked.includes(f.key)} onChange={e => setPicked(e.target.checked ? [...picked, f.key].slice(0, 12) : picked.filter(k => k !== f.key))} style={{ width: 22, height: 22 }} />
                {f.label}
              </label>
            ))}
          </div>
          <button type="button" onClick={saveTiles} disabled={busy || !picked.length} className="rounded-xl px-4 mt-3 font-semibold" style={{ minHeight: 44, background: C.forest, color: '#fff' }}>Save ({picked.length} of 12)</button>
        </div>
      )}
      <p style={{ fontSize: 11, color: C.muted, marginTop: 10 }}>Every number is one of your recorded figures, re-read each time you open this. &ldquo;unknown&rdquo; means it is not recorded yet — never a guess.</p>
    </div>
  )
}
