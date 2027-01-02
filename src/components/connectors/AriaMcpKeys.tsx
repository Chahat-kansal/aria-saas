'use client'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'

/**
 * PARITY-11 P4 — "Use Aria from your own AI" (I7). Shows Aria's MCP endpoint and the owner's keys for
 * it: create (the key is shown ONCE, then only its last 4 characters), see when each was last used,
 * revoke. Phone-first: every control is ≥ 44px and the endpoint/key wrap at 375px.
 */

interface McpKey { id: string; name: string; hint: string; created_at: string; last_used_at: string | null; revoked: boolean; use?: { today: number | null; month: number | null } | null }
const times = (n: number | null) => (n === null ? 'not known' : n === 1 ? '1 call' : n + ' calls')

const BTN: React.CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 10, border: 'none', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }
const PRIMARY: React.CSSProperties = { ...BTN, background: '#2D5240', color: '#fff' }
const GHOST: React.CSSProperties = { ...BTN, background: 'rgba(255,255,255,0.06)', color: 'var(--text-primary,#fff)', border: '1px solid rgba(255,255,255,0.12)' }
const INPUT: React.CSSProperties = { width: '100%', boxSizing: 'border-box', minHeight: 44, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 10, padding: '0 12px', fontSize: 16, color: 'var(--text-primary,#fff)', fontFamily: 'inherit' }

export default function AriaMcpKeys({ setNotice, setError }: { setNotice: (s: string) => void; setError: (s: string) => void }) {
  const [keys, setKeys] = useState<McpKey[]>([])
  const [endpoint, setEndpoint] = useState('')
  const [newKey, setNewKey] = useState<string | null>(null)
  const [keyName, setKeyName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const k = await fetch('/api/connectors/mcp-tokens').then(r => r.json()).catch(() => ({ error: 'unreachable' }))
    if (!k.error) { setKeys(k.tokens ?? []); setEndpoint(k.endpoint ?? '') }
  }, [])
  useEffect(() => { void load() }, [load])

  async function createKey() {
    setBusy('key')
    const r = await fetch('/api/connectors/mcp-tokens', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: keyName }) })
    const j = await r.json().catch(() => ({}))
    setBusy(null)
    if (!r.ok) { setError(j.error ?? 'Could not create a key.'); return }
    setNewKey(j.token); setKeyName(''); void load()
  }

  async function revokeKey(id: string) {
    if (!window.confirm('Revoke this key? Any AI assistant using it loses access straight away.')) return
    const r = await fetch(`/api/connectors/mcp-tokens?id=${id}`, { method: 'DELETE' })
    if (!r.ok) setError('Could not revoke that key.')
    void load()
  }

  return (
    <section style={{ marginTop: 28, background: 'rgba(127,184,151,0.05)', border: '1px solid rgba(127,184,151,0.18)', borderRadius: 14, padding: 14 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 6px' }}>Use Aria from your own AI</h2>
        <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.65)', margin: '0 0 10px', lineHeight: 1.5 }}>
          Let Claude, ChatGPT or another assistant ask Aria about your takings, stock and roster. It is read-only: anything it suggests changing lands in your Decisions for you to approve. Add it as a custom connector with this address and a key.
        </p>
        {endpoint && <code style={{ display: 'block', fontSize: 13, padding: 10, borderRadius: 8, background: 'rgba(0,0,0,0.25)', wordBreak: 'break-all', marginBottom: 10 }}>{endpoint}</code>}
        {newKey && (
          <div role="status" style={{ padding: 10, borderRadius: 10, background: 'rgba(224,176,80,0.1)', marginBottom: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#E0B050', marginBottom: 6 }}>Copy this key now — it will not be shown again.</div>
            <code style={{ display: 'block', fontSize: 12, wordBreak: 'break-all' }}>{newKey}</code>
            <button style={{ ...GHOST, marginTop: 8 }} onClick={() => { void navigator.clipboard?.writeText(newKey); setNotice('Key copied.') }}>Copy key</button>
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <input style={{ ...INPUT, flex: '1 1 180px', width: 'auto' }} placeholder="Name, e.g. My Claude" value={keyName} onChange={e => setKeyName(e.target.value)} aria-label="Key name" />
          <button style={PRIMARY} disabled={busy === 'key'} onClick={() => void createKey()}>Create key</button>
        </div>
        {keys.filter(k => !k.revoked).map(k => (
          <div key={k.id} style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', fontSize: 14, padding: '6px 0', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <span>{k.name} <span style={{ color: 'rgba(255,255,255,0.55)' }}>{k.hint} · {k.last_used_at ? `last used ${new Date(k.last_used_at).toLocaleDateString('en-AU')}` : 'never used'}{k.use && k.last_used_at ? <span style={{ display: 'block' }}>Today {times(k.use.today)}, last 30 days {times(k.use.month)}</span> : null}</span></span>
            <button style={GHOST} onClick={() => void revokeKey(k.id)}>Revoke</button>
          </div>
        ))}
        <Link href="/dashboard/settings/connections/developer" style={{ display: 'inline-block', minHeight: 44, lineHeight: '44px', fontSize: 14, color: 'var(--text-primary,#fff)' }}>Developer page: recent calls and how to connect</Link>
    </section>
  )
}
