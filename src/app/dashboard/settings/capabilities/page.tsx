'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useStepUp } from '@/components/security/useStepUp'
import { ToggleSquash } from '@/components/motion/ToggleSquash'
import { ProgressButton } from '@/components/motion/ProgressButton'

// PARITY-14+15 P2 (P3, P6, P9) — what Aria may do, how long it keeps things, and "download everything".
// Mobile-first: one column, 44px targets, works at 375px. Every save shows its real result; a failed
// read says so (never a default dressed up as the owner's choice).

type Cap = 'web_search' | 'voice' | 'connectors' | 'artifacts' | 'sharing' | 'browser_helper' | 'errands'
interface CapsResp {
  capabilities: Record<Cap, boolean>; labels: Record<Cap, { title: string; detail: string }>
  default_depth: Record<'owner' | 'manager' | 'staff', 'quick' | 'think'>; can_edit: boolean; readable: boolean
}
interface RetResp { chat_days: number | null; files_days: number | null; evidence_days: number; choices: number[]; purge_active: boolean }
interface ExportRow { id: string; status: string; size_bytes: number | null; error_message: string | null; requested_at: string; expires_at: string; download_url: string | null }

const card: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--divider)', borderRadius: 14, padding: 16, marginBottom: 14 }
const h2: React.CSSProperties = { fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px' }
const sub: React.CSSProperties = { fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.45, margin: 0 }
const btn: React.CSSProperties = { minHeight: 44, padding: '0 18px', borderRadius: 999, border: 0, background: '#2D5240', color: '#fff', fontWeight: 600, fontSize: 14 }
const sel: React.CSSProperties = { minHeight: 44, borderRadius: 10, border: '1px solid var(--divider)', background: 'var(--bg-input)', color: 'var(--text-primary)', padding: '0 10px', fontSize: 14 }
const daysLabel = (d: number | null) => d === null ? 'Keep' : d >= 365 ? (d / 365) + ' year' + (d === 365 ? '' : 's') : d + ' days'

export default function CapabilitiesSettingsPage() {
  const [caps, setCaps] = useState<CapsResp | null>(null)
  const [ret, setRet] = useState<RetResp | null>(null)
  const [exportsList, setExports] = useState<ExportRow[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const { stepUpFetch, sheet } = useStepUp('Exporting all your business data — confirm it’s you.')

  const loadExports = useCallback(async () => {
    const r = await fetch('/api/aria/exports')
    if (r.ok) setExports((await r.json()).exports ?? [])
  }, [])

  useEffect(() => {
    fetch('/api/aria/capabilities').then(r => r.ok ? r.json() : Promise.reject(new Error())).then(setCaps).catch(() => setErr('Your capability switches couldn’t be read. Try again shortly.'))
    fetch('/api/aria/retention').then(r => r.ok ? r.json() : null).then(j => j && setRet(j)).catch(() => undefined)
    loadExports().catch(() => undefined)
  }, [loadExports])

  // An export builds in the background: poll while one is queued/building.
  useEffect(() => {
    if (!exportsList?.some(e => e.status === 'queued' || e.status === 'building')) return
    const t = setTimeout(() => { loadExports().catch(() => undefined) }, 5000)
    return () => clearTimeout(t)
  }, [exportsList, loadExports])

  async function patchCaps(body: Record<string, unknown>, key: string) {
    setBusy(key); setNote(null)
    const r = await fetch('/api/aria/capabilities', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    if (r.ok && caps) setCaps({ ...caps, capabilities: j.capabilities, default_depth: j.default_depth }); else setNote(j.error ?? 'Not saved.')
    setBusy(null)
  }

  async function patchRet(body: Record<string, unknown>) {
    setBusy('ret'); setNote(null)
    const r = await fetch('/api/aria/retention', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    if (r.ok) setRet(j); else setNote(j.error ?? 'Not saved.')
    setBusy(null)
  }

  async function startExport() {
    setBusy('export'); setNote(null)
    const r = await stepUpFetch('/api/aria/exports', { method: 'POST' })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) setNote(j.error ?? 'The export couldn’t start.')
    await loadExports().catch(() => undefined)
    setBusy(null)
    return r.ok
  }

  return (
    <div style={{ maxWidth: 640, margin: '0 auto', padding: '16px 14px 40px' }}>
      {sheet}
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px', color: 'var(--text-primary)' }}>Aria capabilities</h1>
      <p style={{ ...sub, marginBottom: 16 }}>What Aria may do for this business, how long it keeps things, and a copy of everything.</p>
      {err && <div role="alert" style={{ ...card, color: '#b91c1c' }}>{err}</div>}
      {note && <div role="status" style={{ ...card, color: 'var(--text-primary)' }}>{note}</div>}

      {/* M16 — the plain list of what Aria decides about people. */}
      <Link href="/dashboard/compliance/decisions" style={{ ...card, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44, textDecoration: 'none', color: 'var(--text-primary)' }}>
        <span><span style={{ fontWeight: 700, fontSize: 15 }}>What Aria decides and what you decide</span><br /><span style={{ ...sub, fontSize: 14 }}>Every decision about your staff, applicants and customers, and who makes it.</span></span><span aria-hidden="true">›</span>
      </Link>

      {/* M92 */}
      <Link href="/dashboard/customers/privacy" style={{ ...card, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44, textDecoration: 'none', color: 'var(--text-primary)' }}>
        <span><span style={{ fontWeight: 700, fontSize: 15 }}>One customer’s data</span><br /><span style={{ ...sub, fontSize: 14 }}>See everything kept about a person, give them a copy, or remove it.</span></span><span aria-hidden="true">›</span>
      </Link>

      {caps && (
        <section style={card} aria-labelledby="caps-h">
          <h2 id="caps-h" style={h2}>What Aria may do</h2>
          {!caps.can_edit && <p style={sub}>Only the owner can change these.</p>}
          {(Object.keys(caps.labels) as Cap[]).map(k => (
            <label key={k} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '12px 0', borderTop: '1px solid var(--divider)', minHeight: 44 }}>
              {/* MICRO-10 01 — was a checkbox styled as a switch; now the squash switch (same role, name, state, disabled). */}
              <ToggleSquash checked={caps.capabilities[k]} label={caps.labels[k].title} disabled={!caps.can_edit || busy === k}
                onChange={v => patchCaps({ capabilities: { [k]: v } }, k)} />
              <span><span style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-primary)' }}>{caps.labels[k].title}</span><br /><span style={sub}>{caps.labels[k].detail}</span></span>
            </label>
          ))}
        </section>
      )}

      {caps && (
        <section style={card} aria-labelledby="depth-h">
          <h2 id="depth-h" style={h2}>How Aria answers by default</h2>
          <p style={sub}>“Think it through” is slower and uses a stronger model. Anyone can still switch per device in Ask.</p>
          {(['owner', 'manager', 'staff'] as const).map(role => (
            <div key={role} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--divider)' }}>
              <span style={{ fontSize: 14, color: 'var(--text-primary)', textTransform: 'capitalize' }}>{role === 'owner' ? 'You' : role + 's'}</span>
              <select aria-label={'Default for ' + role} style={sel} value={caps.default_depth[role]} disabled={!caps.can_edit || busy === 'depth-' + role}
                onChange={e => patchCaps({ default_depth: { [role]: e.target.value } }, 'depth-' + role)}>
                <option value="quick">Quick</option><option value="think">Think it through</option>
              </select>
            </div>
          ))}
        </section>
      )}

      <section style={card} aria-labelledby="ret-h">
        <h2 id="ret-h" style={h2}>How long Aria keeps things</h2>
        {!ret ? <p style={sub}>Couldn’t read your keep-periods just now.</p> : (
          <>
            {!ret.purge_active && <p style={{ ...sub, background: '#fff4d6', color: '#4a3b00', padding: 10, borderRadius: 8, margin: '8px 0' }}>Your choice is saved now. Automatic removal is not switched on yet, so nothing is being removed today.</p>}
            {([['chat_days', 'Ask conversations (pinned ones are always kept)', true], ['files_days', 'Files you attached', true], ['evidence_days', 'Answer evidence (what each figure came from)', false]] as const).map(([key, label, nullable]) => (
              <div key={key} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--divider)' }}>
                <span style={{ fontSize: 14, color: 'var(--text-primary)' }}>{label}</span>
                <select aria-label={label} style={sel} value={String(ret[key] ?? 'keep')} disabled={busy === 'ret'}
                  onChange={e => patchRet({ [key]: e.target.value === 'keep' ? null : Number(e.target.value) })}>
                  {nullable && <option value="keep">Keep</option>}
                  {ret.choices.map(c => <option key={c} value={c}>{daysLabel(c)}</option>)}
                </select>
              </div>
            ))}
            <p style={{ ...sub, marginTop: 8 }}>Private chats are always removed after 30 days.</p>
          </>
        )}
      </section>

      <section style={card} aria-labelledby="exp-h">
        <h2 id="exp-h" style={h2}>Download everything</h2>
        <p style={sub}>A zip of every table — sales, products, customers, staff, rosters, Aria’s conversations and decisions — as spreadsheets (CSV) and JSON. Passwords, keys and staff bank/tax numbers are left out. The link works for 7 days.</p>
        {/* MICRO-10 06 — the button becomes the progress: spinner while it starts, then ✓ or ✕. */}
        <ProgressButton style={{ ...btn, marginTop: 12 }} disabled={busy === 'export'} onRun={startExport} workingLabel="Starting…" successLabel="Export started" errorLabel="Couldn’t start">Make my export</ProgressButton>
        {exportsList && exportsList.length > 0 && (
          <ul style={{ listStyle: 'none', padding: 0, margin: '12px 0 0' }}>
            {exportsList.map(e => (
              <li key={e.id} style={{ padding: '10px 0', borderTop: '1px solid var(--divider)', display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
                <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>
                  {new Date(e.requested_at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} ·{' '}
                  {e.status === 'ready' ? ((Number(e.size_bytes) || 0) / 1048576).toFixed(1) + ' MB' : e.status === 'failed' ? 'failed: ' + (e.error_message ?? 'unknown reason') : e.status === 'expired' ? 'expired' : 'building…'}
                  {e.status === 'ready' && e.error_message ? ' (' + e.error_message + ')' : ''}
                </span>
                {e.download_url && <a href={e.download_url} style={{ ...btn, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Download</a>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
