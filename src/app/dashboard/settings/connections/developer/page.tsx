'use client'
import Link from 'next/link'
import { useReader } from '@/lib/query/use-read'
import { useCallback, useEffect, useState } from 'react'

/** M51 — for whoever sets up the owner's AI assistant: the address, what it can ask, and what it asked lately. No key and no answer is shown. */
interface Call { at: string; key_id: string | null; tool: string; sent: string[]; outcome: 'ok' | 'bad_args' | 'error'; ms: number | null }
interface Key { id: string; name: string; hint: string; revoked: boolean }
interface Tool { name: string; title: string; description: string; takes: string[]; needs: string[] }
interface Data { endpoint: string; calls: Call[]; keys: Key[]; tools: Tool[] }

const grey = 'rgba(255,255,255,0.6)'
const LINE = '1px solid rgba(255,255,255,0.08)'
const H2: React.CSSProperties = { fontSize: 16, fontWeight: 700, margin: '28px 0 8px' }
const CODE: React.CSSProperties = { display: 'block', fontSize: 13, padding: 12, borderRadius: 8, background: 'rgba(0,0,0,0.25)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.5 }
const SELECT: React.CSSProperties = { width: '100%', minHeight: 44, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 10, padding: '0 12px', fontSize: 16, color: 'var(--text-primary,#fff)', fontFamily: 'inherit' }
const WENT = { ok: 'Answered', bad_args: 'Something it needed was missing or wrong', error: 'Aria could not answer' }

export default function McpDeveloperPage() {
  const [d, setD] = useState<Data | null>(null), [bad, setBad] = useState<string | null>(null), [key, setKey] = useState('')
  const read = useReader()
  const load = useCallback(async () => {
    try {
      setD(await read<Data>('/api/connectors/mcp-tokens/calls' + (key ? '?key=' + key : ''), { fresh: true })); setBad(null)
    } catch (e) { setBad((e as Error).message || 'The calls could not be read. Check your connection.') }
  }, [key, read])
  useEffect(() => { void load() }, [load])
  const nameOf = (id: string | null) => { const k = d?.keys.find(x => x.id === id); return k ? k.name + ' ' + k.hint + (k.revoked ? ' (revoked)' : '') : 'A key that is gone' }

  return (
    <div style={{ padding: '20px 16px 80px', maxWidth: 820, margin: '0 auto' }}>
      <Link href="/dashboard/settings/connections" style={{ display: 'inline-block', minHeight: 44, lineHeight: '44px', fontSize: 14, color: grey }}>Back to Connections</Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 6px' }}>Developer page</h1>
      <p style={{ fontSize: 14, color: grey, margin: 0, lineHeight: 1.5 }}>For connecting an AI assistant to Aria. It can look things up. Anything it wants to change waits for the owner’s approval.</p>
      {bad && <div role="alert" style={{ marginTop: 12, fontSize: 14, color: '#E07A5F' }}>{bad} <button type="button" onClick={() => void load()} style={{ minHeight: 44, background: 'none', border: 'none', color: 'var(--text-primary,#fff)', textDecoration: 'underline', cursor: 'pointer', fontSize: 14, fontFamily: 'inherit' }}>Try again</button></div>}
      {!d && !bad && <p style={{ fontSize: 14, color: grey }}>Loading.</p>}
      {d && (
        <>
          <h2 style={H2}>Recent calls</h2>
          {d.keys.length > 1 && (
            <select aria-label="Which key" value={key} onChange={e => setKey(e.target.value)} style={{ ...SELECT, marginBottom: 8 }}>
              <option value="">Every key</option>
              {d.keys.map(k => <option key={k.id} value={k.id}>{nameOf(k.id)}</option>)}
            </select>
          )}
          {d.calls.length === 0 && <p style={{ fontSize: 14, color: grey, margin: 0 }}>No calls yet.</p>}
          {d.calls.map((c, i) => (
            <div key={i} style={{ padding: '10px 0', borderTop: i ? LINE : undefined, fontSize: 14, overflowWrap: 'anywhere' }}>
              <div>{c.tool}{c.sent.length > 0 && <span style={{ color: grey }}> with {c.sent.join(', ')}</span>}</div>
              <div style={{ fontSize: 13, color: c.outcome === 'ok' ? grey : '#E0B050', lineHeight: 1.5 }}>{WENT[c.outcome]}{c.ms !== null ? ' in ' + (c.ms / 1000).toFixed(1) + ' seconds' : ''} · {new Date(c.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · {nameOf(c.key_id)}</div>
            </div>
          ))}
          <p style={{ fontSize: 13, color: grey, lineHeight: 1.5 }}>Aria keeps the names of what was sent, not the values, and not what it answered. Keys are never kept or shown here.</p>

          <h2 style={H2}>How to connect</h2>
          <p style={{ fontSize: 14, color: grey, margin: '0 0 8px', lineHeight: 1.5 }}>It is an MCP server over HTTP. Put your key where it says YOUR_KEY. Each key may make 60 calls a minute.</p>
          <code style={CODE}>{`POST ${d.endpoint}\nAuthorization: Bearer YOUR_KEY\nContent-Type: application/json\n\n{ "jsonrpc": "2.0", "id": 1, "method": "tools/call",\n  "params": { "name": "revenue_snapshot", "arguments": {} } }`}</code>

          <h2 style={H2}>What it can ask</h2>
          {d.tools.map((t, i) => (
            <div key={t.name} style={{ padding: '10px 0', borderTop: i ? LINE : undefined, fontSize: 14, lineHeight: 1.5 }}>
              <div style={{ overflowWrap: 'anywhere' }}><code>{t.name}</code></div>
              <div style={{ fontSize: 13, color: grey }}>{t.description}{t.takes.length > 0 ? ' Takes: ' + t.takes.map(x => x + (t.needs.includes(x) ? ' (needed)' : '')).join(', ') + '.' : ''}</div>
            </div>
          ))}
        </>
      )}
    </div>
  )
}
