'use client'
import { saveFetch } from '@/lib/api/save-fetch'
import { useCallback, useEffect, useState } from 'react'
import { useStepUp } from '@/components/security/useStepUp'

// PARITY-14+15 P3 (L1, L3, L4) — the supplier website helper. Aria puts an APPROVED order into a
// supplier's website cart and stops before checkout; the owner checks the cart in the live view and
// places the order themselves. Passwords go into the vault through this form — never into chat.

interface Site { domain: string; label: string; login_url: string; search_url: string; cart_url: string; username_hint: string; has_password: boolean; permission: 'allow' | 'never'; status: string }
interface Order { id: string; supplier_name: string | null; week_starting: string | null; lines: number; total: number | null }
interface Run { id: string; site: string | null; at: string; status?: string; message?: string; live_view_url?: string | null; lines?: Array<{ name: string; qty: number; result: string; note?: string }> }

const card: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--divider)', borderRadius: 14, padding: 16, marginBottom: 14 }
const inp: React.CSSProperties = { width: '100%', boxSizing: 'border-box', minHeight: 44, borderRadius: 10, border: '1px solid var(--divider)', background: 'var(--bg-input)', color: 'var(--text-primary)', padding: '0 12px', fontSize: 15, marginTop: 4 }
const lbl: React.CSSProperties = { display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginTop: 10 }
const btn: React.CSSProperties = { minHeight: 44, padding: '0 18px', borderRadius: 999, border: 0, background: '#2D5240', color: '#fff', fontWeight: 600, fontSize: 14 }
const sub: React.CSSProperties = { fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.45, margin: 0 }

export default function SupplierWebsitesPage() {
  const [state, setState] = useState<{ provider: string | null; enabled: boolean; sites: Site[] } | null>(null)
  const [runs, setRuns] = useState<{ approved_orders: Order[]; runs: Run[] } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ domain: '', label: '', login_url: '', search_url: '', cart_url: '', username: '', password: '', permission: 'allow' })
  const [pick, setPick] = useState<{ draft: string; domain: string }>({ draft: '', domain: '' })
  const { stepUpFetch, sheet } = useStepUp('Saving a supplier website password — confirm it’s you.')

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([fetch('/api/aria/browser-helper/sites'), fetch('/api/aria/browser-helper/runs')])
    if (a.ok) setState(await a.json()); else setErr('Supplier websites couldn’t be read.')
    if (b.ok) setRuns(await b.json())
  }, [])
  useEffect(() => { load().catch(() => setErr('Supplier websites couldn’t be read.')) }, [load])

  async function save() {
    setBusy(true); setNote(null)
    const r = await stepUpFetch('/api/aria/browser-helper/sites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
    const j = await r.json().catch(() => ({}))
    // The password leaves the page's memory as soon as it is sent.
    setForm(f => ({ ...f, password: '' }))
    setNote(r.ok ? 'Saved. The password is in the vault — Aria can’t show it to anyone, including you.' : j.error ?? 'Not saved.')
    setBusy(false); load()
  }

  async function setPermission(s: Site, permission: 'allow' | 'never') {
    setBusy(true)
    const r = await fetch('/api/aria/browser-helper/sites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ domain: s.domain, permission, permission_only: true }) })
    if (!r.ok) setNote((await r.json().catch(() => ({}))).error ?? 'Not saved.')
    setBusy(false); load()
  }

  async function run() {
    if (!pick.draft || !pick.domain) return
    setBusy(true); setNote('Filling the cart — this takes a minute or two. Aria will stop before checkout.')
    const r = await fetch('/api/aria/browser-helper/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ draft_id: pick.draft, domain: pick.domain }) })
    const j = await r.json().catch(() => ({})) as { message?: string; error?: string }
    setNote(j.message ?? j.error ?? 'The run did not finish.')
    setBusy(false); load()
  }

  return (
    <div style={{ maxWidth: 640, margin: '0 auto', padding: '16px 14px 40px' }}>
      {sheet}
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px', color: 'var(--text-primary)' }}>Supplier websites</h1>
      <p style={{ ...sub, marginBottom: 14 }}>For suppliers with no ordering connection: Aria puts an order you approved into their website’s cart, then stops. You check the cart and place the order yourself. Aria never presses checkout or pay.</p>
      {err && <div role="alert" style={{ ...card, color: '#b91c1c' }}>{err}</div>}
      {note && <div role="status" style={card}>{note}</div>}
      {state && !state.provider && <div style={{ ...card, background: '#fff4d6', color: '#4a3b00' }}>Connect a remote browser service (Browserbase or Steel) to turn this on. Until then nothing here can run.</div>}
      {state && !state.enabled && <div style={{ ...card, background: '#fff4d6', color: '#4a3b00' }}>The supplier website helper is switched off. Turn it on in <a href="/dashboard/settings/capabilities">Aria capabilities</a>.</div>}

      {runs && state && state.sites.length > 0 && (
        <section style={card} aria-labelledby="run-h">
          <h2 id="run-h" style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Fill a cart</h2>
          {runs.approved_orders.length === 0 ? <p style={sub}>No approved orders yet — approve an order first.</p> : (
            <>
              <label style={lbl}>Approved order
                <select style={inp} value={pick.draft} onChange={e => setPick(p => ({ ...p, draft: e.target.value }))}>
                  <option value="">Choose…</option>
                  {runs.approved_orders.map(o => <option key={o.id} value={o.id}>{(o.supplier_name ?? 'Order') + ' · ' + o.lines + ' lines' + (o.total !== null ? ' · $' + o.total.toFixed(2) : '')}</option>)}
                </select>
              </label>
              <label style={lbl}>Website
                <select style={inp} value={pick.domain} onChange={e => setPick(p => ({ ...p, domain: e.target.value }))}>
                  <option value="">Choose…</option>
                  {state.sites.filter(s => s.permission === 'allow').map(s => <option key={s.domain} value={s.domain}>{s.label}</option>)}
                </select>
              </label>
              <button style={{ ...btn, marginTop: 12 }} disabled={busy || !pick.draft || !pick.domain || !state.provider || !state.enabled} onClick={run}>Fill the cart (stops before checkout)</button>
            </>
          )}
          {runs.runs.map(r => (
            <div key={r.id} style={{ borderTop: '1px solid var(--divider)', marginTop: 12, paddingTop: 10, fontSize: 13 }}>
              <div style={{ color: 'var(--text-primary)' }}>{r.site} · {new Date(r.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · {r.status === 'stopped_before_checkout' ? 'stopped before checkout' : r.status ?? 'running'}</div>
              {r.message && <div style={sub}>{r.message}</div>}
              {r.lines && r.lines.length > 0 && <div style={sub}>{r.lines.map(l => l.name + ' ×' + l.qty + ': ' + l.result.replace('_', ' ')).join(' · ')}</div>}
              {r.live_view_url && <a href={r.live_view_url} target="_blank" rel="noopener noreferrer" style={{ ...btn, display: 'inline-flex', alignItems: 'center', marginTop: 8, textDecoration: 'none' }}>Open live view to check out</a>}
            </div>
          ))}
        </section>
      )}

      {state && state.sites.map(s => (
        <section key={s.domain} style={card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <div><div style={{ fontWeight: 600 }}>{s.label}</div><div style={sub}>{s.domain} · {s.username_hint} · {s.has_password ? 'password in vault' : 'no password saved'}</div></div>
            <select aria-label={'Permission for ' + s.label} style={{ ...inp, width: 'auto', marginTop: 0 }} value={s.permission} disabled={busy} onChange={e => setPermission(s, e.target.value as 'allow' | 'never')}>
              <option value="allow">Allow</option><option value="never">Never</option>
            </select>
          </div>
          <button style={{ ...btn, background: '#fff', color: '#b91c1c', border: '1px solid var(--divider)', marginTop: 10 }} disabled={busy}
            onClick={async () => { if (!(await saveFetch('/api/aria/browser-helper/sites?domain=' + encodeURIComponent(s.domain), { method: 'DELETE' })).ok) return load() }}>Remove and forget password</button>
        </section>
      ))}

      <section style={card} aria-labelledby="add-h">
        <h2 id="add-h" style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Add a supplier website</h2>
        <p style={sub}>Type the password here — never in chat. It goes straight into an encrypted vault.</p>
        {([['domain', 'Website (e.g. shop.supplier.com.au)'], ['label', 'Name'], ['login_url', 'Sign-in page address'], ['search_url', 'Search address, with {query} where the product goes'], ['cart_url', 'Cart page address'], ['username', 'Your username or email on that site']] as const).map(([k, l]) => (
          <label key={k} style={lbl}>{l}<input style={inp} value={form[k]} autoComplete="off" onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} /></label>
        ))}
        <label style={lbl}>Password<input style={inp} type="password" autoComplete="new-password" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} /></label>
        <button style={{ ...btn, marginTop: 12 }} disabled={busy} onClick={save}>Save</button>
      </section>
    </div>
  )
}
