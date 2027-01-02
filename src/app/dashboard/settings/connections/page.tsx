'use client'
import { useCallback, useEffect, useState } from 'react'
import type { CardTool, ConnectorCard, ToolLook } from '@/lib/connectors/directory'
import { saveFetch } from '@/lib/api/save-fetch'
import type { PermissionMode } from '@/lib/connectors/permissions'
import AriaMcpKeys from '@/components/connectors/AriaMcpKeys'

/**
 * PARITY-11 P1/P4 — Settings › Connections. Phone-first (works at 375px, every control ≥ 44px).
 *   · one card per service: state, what Aria may read and do in plain words, connect / disconnect
 *   · when connected: each tool with Always allow / Ask each time / Never (writes cannot be "always")
 *   · Custom connector (MCP URL), tagged external and unverified
 *   · "Use Aria from your own AI" (P4, components/connectors/AriaMcpKeys.tsx)
 * Nothing on this page ever receives a credential from the server.
 */

const BTN: React.CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 10, border: 'none', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }
const PRIMARY: React.CSSProperties = { ...BTN, background: '#2D5240', color: '#fff' }
const GHOST: React.CSSProperties = { ...BTN, background: 'rgba(255,255,255,0.06)', color: 'var(--text-primary,#fff)', border: '1px solid rgba(255,255,255,0.12)' }
const INPUT: React.CSSProperties = { width: '100%', boxSizing: 'border-box', minHeight: 44, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 10, padding: '0 12px', fontSize: 16, color: 'var(--text-primary,#fff)', fontFamily: 'inherit' }
const STATE_COLOUR: Record<string, string> = { connected: '#7FB897', not_connected: 'rgba(255,255,255,0.5)', needs_setup: '#E0B050', partner_only: 'rgba(255,255,255,0.55)', expired: '#E07A5F', error: '#E07A5F' }

function ToolRow({ t, setMode, save }: { t: CardTool; setMode: (m: PermissionMode) => void; save: (b: { daily_cap?: number | null; accept?: string }) => Promise<void> }) {
  const [cap, setCap] = useState(t.daily_cap ? String(t.daily_cap) : '')
  useEffect(() => { setCap(t.daily_cap ? String(t.daily_cap) : '') }, [t.daily_cap])
  const grey: React.CSSProperties = { display: 'block', fontSize: 12, color: 'rgba(255,255,255,0.55)', lineHeight: 1.5 }
  const same = cap.trim() === (t.daily_cap ? String(t.daily_cap) : '')
  const look = (name: string, l: ToolLook) => (
    <div style={{ flex: '1 1 220px', minWidth: 0, overflowWrap: 'anywhere' }}>
      <strong style={{ fontSize: 13 }}>{name}</strong>
      <span style={{ ...grey, color: 'rgba(255,255,255,0.8)' }}>{l.description || 'It gives no description.'}</span>
      <span style={grey}>Aria gives it: {l.given.length ? l.given.join(', ') : 'nothing'}</span>
      <span style={grey}>{l.reads_only ? 'Says it only reads' : 'Can send or change something'}</span>
    </div>
  )
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', fontSize: 14, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
      <span style={{ flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' }}>{t.label}<span style={grey}>{t.changed ? 'Paused: it changed since you approved it' : t.access === 'write' ? 'Sends or changes something' : 'Reads only'}</span></span>
      {!t.changed && (
        <>
          <select aria-label={'When Aria may use ' + t.label} value={t.mode} onChange={e => setMode(e.target.value as PermissionMode)} style={{ ...INPUT, width: 'auto', minWidth: 160 }}>
            {t.can_always && <option value="always">Always allow</option>}
            <option value="ask">Ask each time</option>
            <option value="never">Never</option>
          </select>
          {t.mode !== 'never' && (
            <form onSubmit={e => { e.preventDefault(); void save({ daily_cap: cap.trim() === '' ? null : Number(cap) }) }} style={{ display: 'flex', gap: 8, alignItems: 'center', flex: '1 1 100%' }}>
              <label style={{ ...grey, display: 'flex', gap: 8, alignItems: 'center', flex: 1, minWidth: 0 }}>Most times a day
                <input inputMode="numeric" value={cap} placeholder="No limit" onChange={e => setCap(e.target.value.replace(/\D/g, '').slice(0, 3))} style={{ ...INPUT, width: 110 }} />
              </label>
              {!same && <button type="submit" style={GHOST}>Save</button>}
            </form>
          )}
        </>
      )}
      {t.changed && (
        <div style={{ flex: '1 1 100%', display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            {look('What you approved', t.changed.before)}
            {t.changed.now ? look('What it says now', t.changed.now) : <div style={{ flex: '1 1 220px', fontSize: 13 }}>The server no longer has this tool.</div>}
          </div>
          {t.changed.now && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" style={GHOST} onClick={() => void save({ accept: t.changed!.print })}>Allow it as it is now</button>
            <span style={grey}>Leave it as it is and Aria does not use it. If you did not expect this, disconnect the server.</span>
          </div>}
        </div>
      )}
    </div>
  )
}

export default function ConnectionsPage() {
  const [cards, setCards] = useState<ConnectorCard[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [custom, setCustom] = useState({ url: '', label: '', token: '' })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const c = await fetch('/api/connectors').then(r => r.json())
      if (c.error) setError(c.error); else setCards(c.connectors ?? [])
    } catch { setError('Could not load your connections.') }
    setLoading(false)
  }, [])

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (q.get('connected')) setNotice(`Connected. Aria can now use it — check its permissions below.`)
    if (q.get('error')) setError(q.get('error') === 'declined' ? 'You cancelled the connection.' : 'That connection did not complete. Please try again.')
    void load()
  }, [load])

  async function connect(card: ConnectorCard) {
    setBusy(card.integration_key); setError(null)
    const r = await fetch(`/api/connectors/${card.key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'connect' }) })
    const j = await r.json().catch(() => ({}))
    if (j.url) { window.location.href = j.url; return }
    setError(j.error ?? 'Could not start the connection.'); setBusy(null)
  }

  async function addCustom() {
    setBusy('custom'); setError(null)
    const r = await fetch('/api/connectors/custom_mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'connect', ...custom }) })
    const j = await r.json().catch(() => ({}))
    setBusy(null)
    if (!r.ok) { setError(j.error ?? 'Could not add that server.'); return }
    setCustom({ url: '', label: '', token: '' })
    setNotice(`Added — ${j.tools?.length ?? 0} tools found. Each one asks you first until you change it.`)
    void load()
  }

  async function disconnect(card: ConnectorCard) {
    if (!window.confirm(`Disconnect ${card.name}? Aria will stop using it and its sign-in is deleted.`)) return
    setBusy(card.integration_key)
    const qs = card.key === 'custom_mcp' ? `?integration_key=${encodeURIComponent(card.integration_key)}` : ''
    const r = await fetch(`/api/connectors/${card.key}${qs}`, { method: 'DELETE' })
    const j = await r.json().catch(() => ({}))
    setBusy(null)
    if (!r.ok) { setError(j.error ?? 'Could not disconnect.'); return }
    setNotice(`${card.name} disconnected.`)
    void load()
  }

  async function setMode(card: ConnectorCard, tool: string, mode: PermissionMode) {
    const r = await fetch(`/api/connectors/${card.key}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool, mode, integration_key: card.integration_key }) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { setError(j.error ?? 'Could not save.'); return }
    if (j.note) setNotice(j.note)
    void load()
  }

  /** M49 — a daily limit, or the owner taking a changed tool as it is now. */
  async function saveTool(card: ConnectorCard, tool: string, body: { daily_cap?: number | null; accept?: string }): Promise<void> {
    setError(null)
    const r = await saveFetch(`/api/connectors/${card.key}`, { inline: true, method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool, integration_key: card.integration_key, ...body }) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) setError(j.error ?? 'Could not save. Check your connection and try again.')
    else setNotice(body.accept ? 'Aria may use it again. It asks you first each time.' : body.daily_cap ? `At most ${body.daily_cap} a day.` : 'No daily limit.')
    void load()
  }

  const groups = [...new Set(cards.map(c => c.category))]

  return (
    <div style={{ padding: '20px 16px 80px', maxWidth: 820, margin: '0 auto' }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 6px' }}>Connections</h1>
      <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.6)', margin: '0 0 16px', lineHeight: 1.5 }}>
        Connect the apps you already use so you can ask Aria about them. Aria reads only what you allow, and anything that sends, posts or changes something waits for your approval in Decisions. Sign-ins are kept encrypted and are never shown to Aria&apos;s AI.
      </p>
      {notice && <div role="status" style={{ padding: 12, borderRadius: 10, background: 'rgba(127,184,151,0.1)', color: '#7FB897', fontSize: 14, marginBottom: 12 }}>{notice}</div>}
      {error && <div role="alert" style={{ padding: 12, borderRadius: 10, background: 'rgba(224,122,95,0.1)', color: '#E07A5F', fontSize: 14, marginBottom: 12 }}>{error}</div>}
      {loading && <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.5)' }}>Loading…</p>}

      {groups.map(g => (
        <section key={g} style={{ marginBottom: 20 }}>
          <h2 style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'rgba(255,255,255,0.55)', margin: '0 0 8px' }}>{g}</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {cards.filter(c => c.category === g).map(c => {
              const isAddCustom = c.key === 'custom_mcp' && c.state !== 'connected'
              const expanded = open === c.integration_key
              return (
                <div key={c.integration_key} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 14, padding: 14 }}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                      <div style={{ fontSize: 16, fontWeight: 700 }}>{c.name}{c.trust === 'external_unverified' && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, color: '#E0B050' }}>External · not checked by Aria</span>}</div>
                      <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', marginTop: 2, wordBreak: 'break-word' }}>{c.blurb}</div>
                      <div style={{ fontSize: 13, marginTop: 6, color: STATE_COLOUR[c.state] }}>● {c.state_text}{c.account ? ` · ${c.account}` : ''}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {c.state === 'connected' && <button style={GHOST} onClick={() => setOpen(expanded ? null : c.integration_key)} aria-expanded={expanded}>Permissions</button>}
                      {c.state === 'connected' && !c.manage_href && <button style={GHOST} disabled={busy === c.integration_key} onClick={() => void disconnect(c)}>Disconnect</button>}
                      {c.manage_href && <a href={c.manage_href} style={{ ...GHOST, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>{c.state === 'connected' ? 'Manage' : 'Connect'}</a>}
                      {!isAddCustom && c.can_connect && c.state !== 'connected' && <button style={PRIMARY} disabled={busy === c.integration_key} onClick={() => void connect(c)}>{c.state === 'expired' || c.state === 'error' ? 'Reconnect' : 'Connect'}</button>}
                    </div>
                  </div>

                  {c.state === 'needs_setup' && <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', margin: '8px 0 0' }}>Needs setup — this connection switches on once Aria&apos;s {c.name} app keys are added. Nothing for you to do yet.</p>}
                  {c.state === 'partner_only' && <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', margin: '8px 0 0' }}>{c.name} only opens its order data to approved partners. Aria can connect once that approval comes through.</p>}

                  {(c.reads.length > 0 || c.does.length > 0) && !isAddCustom && (
                    <ul style={{ fontSize: 13, color: 'rgba(255,255,255,0.7)', margin: '10px 0 0', paddingLeft: 18, lineHeight: 1.6 }}>
                      {c.reads.map(r => <li key={r}>Reads: {r}</li>)}
                      {c.does.map(d => <li key={d}>Can: {d}</li>)}
                    </ul>
                  )}

                  {isAddCustom && (
                    <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
                      <input style={INPUT} inputMode="url" placeholder="https://example.com/mcp" value={custom.url} onChange={e => setCustom(s => ({ ...s, url: e.target.value }))} aria-label="Server URL" />
                      <input style={INPUT} placeholder="Name (optional)" value={custom.label} onChange={e => setCustom(s => ({ ...s, label: e.target.value }))} aria-label="Name" />
                      <input style={INPUT} type="password" autoComplete="off" placeholder="Access key (if the server needs one)" value={custom.token} onChange={e => setCustom(s => ({ ...s, token: e.target.value }))} aria-label="Access key" />
                      <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', margin: 0 }}>Only add servers you trust. Aria checks the address is on the public internet, keeps the key encrypted, and asks you before every tool until you change it.</p>
                      <button style={PRIMARY} disabled={busy === 'custom' || !custom.url} onClick={() => void addCustom()}>{busy === 'custom' ? 'Checking…' : 'Add server'}</button>
                    </div>
                  )}

                  {expanded && (
                    <div style={{ marginTop: 12, display: 'grid', gap: 8 }}>
                      {c.tools.length === 0 && <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', margin: 0 }}>This server offers no tools.</p>}
                      {c.tools.map(t => (
                        <ToolRow key={t.name} t={t} setMode={m => void setMode(c, t.name, m)} save={b => saveTool(c, t.name, b)} />
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      ))}

      <AriaMcpKeys setNotice={setNotice} setError={setError} />
    </div>
  )
}
