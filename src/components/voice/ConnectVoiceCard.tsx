'use client'
import { useCallback, useEffect, useState } from 'react'
import type { VoiceStatus } from '@/lib/voice/status'
import type { RoundTrip } from '@/lib/voice/roundtrip'

/**
 * VOICE-1 PHASE 5 — "CONNECT VOICE". Everything the founder needs to switch voice on is on this one
 * card: which providers are connected, the exact environment-variable NAMES to add (never values),
 * where to get each key, a dated cost estimate, and a Test button that proves the connection with a
 * real round trip. Nothing to pick: connect any one provider and Aria uses it; connect several and
 * each language goes to the first one that speaks it.
 *
 * Reads /api/voice/status, which reports presence only. Shows the honest inert state when nothing is
 * connected: Aria keeps using the browser's own voice and dictation, as it does today.
 */

type Call = { id: string; title: string; status: string; placed: boolean; note: string | null; to: string | null; purpose: string | null; created_at: string }

const box: React.CSSProperties = { background: 'var(--bg-elevated, rgba(255,255,255,0.04))', border: '1px solid var(--divider, rgba(255,255,255,0.08))', borderRadius: 12, padding: 16 }
const small: React.CSSProperties = { fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }
const code: React.CSSProperties = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12, background: 'rgba(255,255,255,0.06)', padding: '1px 6px', borderRadius: 4 }
const badge = (on: boolean): React.CSSProperties => ({ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: on ? 'rgba(127,184,151,0.18)' : 'rgba(255,255,255,0.06)', color: on ? '#7FB897' : 'var(--text-tertiary)' })
const btn: React.CSSProperties = { padding: '8px 14px', borderRadius: 8, border: '1px solid var(--divider)', background: 'var(--violet, #2D5240)', color: '#fff', fontWeight: 600, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }
const inp: React.CSSProperties = { width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--divider)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontFamily: 'inherit', fontSize: 13 }
const usd = (n: number) => '$' + (Number(n) || 0).toFixed(2)

export default function ConnectVoiceCard() {
  const [status, setStatus] = useState<VoiceStatus | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [test, setTest] = useState<RoundTrip | null>(null)
  const [testErr, setTestErr] = useState<string | null>(null)
  const [calls, setCalls] = useState<Call[] | null>(null)
  const [callErr, setCallErr] = useState<string | null>(null)
  const [form, setForm] = useState({ to: '', purpose: '', script: '' })
  const [callNote, setCallNote] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [origin, setOrigin] = useState('')

  useEffect(() => { setOrigin(window.location.origin) }, [])

  const load = useCallback(() => {
    fetch('/api/voice/status', { credentials: 'same-origin' })
      .then(async r => { if (!r.ok) throw new Error(String(r.status)); setStatus(await r.json() as VoiceStatus) })
      .catch(e => setLoadErr('Could not load voice status (' + (e instanceof Error ? e.message : 'error') + ').'))
    fetch('/api/voice/calls', { credentials: 'same-origin' })
      .then(async r => { const j = await r.json().catch(() => ({})) as { calls?: Call[]; error?: string }; if (!r.ok) throw new Error(j.error ?? String(r.status)); setCalls(j.calls ?? []) })
      .catch(e => setCallErr('Could not load calls: ' + (e instanceof Error ? e.message : 'error')))
  }, [])
  useEffect(() => { load() }, [load])

  const runTest = useCallback(async () => {
    setTesting(true); setTest(null); setTestErr(null)
    try {
      const r = await fetch('/api/voice/test', { method: 'POST', credentials: 'same-origin' })
      const j = await r.json().catch(() => ({})) as RoundTrip & { message?: string; error?: string }
      if (r.status === 429) setTestErr(j.message ?? 'Too many tests — try again later.')
      else if (j.tts) setTest(j)
      else setTestErr(j.message ?? j.error ?? 'The test did not run.')
    } catch { setTestErr('The test did not run (network).') }
    setTesting(false)
  }, [])

  const propose = useCallback(async () => {
    setCallNote(null)
    const r = await fetch('/api/voice/calls', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
    const j = await r.json().catch(() => ({})) as { note?: string; error?: string }
    setCallNote(r.ok ? (j.note ?? 'Queued for approval.') : (j.error ?? 'Could not queue the call.'))
    if (r.ok) { setForm({ to: '', purpose: '', script: '' }); load() }
  }, [form, load])

  const place = useCallback(async (id: string) => {
    setBusyId(id); setCallNote(null)
    const r = await fetch('/api/voice/calls/' + encodeURIComponent(id) + '/place', { method: 'POST', credentials: 'same-origin' })
    const j = await r.json().catch(() => ({})) as { error?: string }
    setCallNote(r.ok ? 'Call placed.' : (j.error ?? 'The call was not placed.'))
    setBusyId(null); load()
  }, [load])

  if (loadErr) return <div style={box}><p style={small}>{loadErr}</p></div>
  if (!status) return <div style={box}><p style={small}>Loading voice…</p></div>

  const t = status.telephony
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={box}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>Connect voice</div>
          <span style={badge(status.serverVoice)}>{status.serverVoice ? 'Server voice on' : status.forcedBrowser ? 'Switched off (VOICE_PROVIDER=browser)' : 'Not connected'}</span>
        </div>
        <p style={{ ...small, marginTop: 8 }}>
          {status.serverVoice
            ? 'Dictation and read-aloud in Ask Aria now run on the provider below. Hands-busy mode (🙌) and voice settings (🎙️) appear next to the mute button.'
            : 'Aria is using this browser’s own voice and dictation — free, and it works today. To switch on clearer dictation (every browser, noisy kitchens), natural Australian voices and staff languages, add ONE provider’s key below as an environment variable in your hosting project and redeploy. That is the whole setup.'}
        </p>
        {status.overrideIgnored && <p style={{ ...small, color: '#f3b8a8', marginTop: 6 }}>{status.overrideIgnored}</p>}
        <p style={{ ...small, marginTop: 6 }}>{status.estimateBasis} Prices read {status.pricesRead}.</p>
      </div>

      {status.providers.map(p => (
        <div key={p.id} style={box}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>{p.name}</div>
            <span style={badge(p.connected)}>{p.connected ? 'Connected' : p.refused ? 'Key refused — check it' : 'Not connected'}</span>
          </div>
          <p style={{ ...small, marginTop: 6 }}>{p.does}</p>
          <p style={{ ...small, marginTop: 2, fontStyle: 'italic' }}>{p.why}</p>
          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {p.env.map(e => (
              <div key={e.name} style={{ fontSize: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={code}>{e.name}</span>
                <span style={{ color: e.set ? '#7FB897' : 'var(--text-tertiary)' }}>{e.set ? 'set' : e.required ? 'not set' : 'optional'}</span>
                {e.name === 'AZURE_SPEECH_REGION' && <span style={small}>use <span style={code}>australiaeast</span></span>}
              </div>
            ))}
          </div>
          <div style={{ ...small, marginTop: 10 }}>
            Get a key: <a href={p.console} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--violet)' }}>{p.console.replace(/^https:\/\//, '').replace(/\/$/, '')}</a>
            {' · '}Estimate when connected: ≈ {usd(p.monthlyEstimateUsd.total)} USD/month (dictation {usd(p.monthlyEstimateUsd.stt)} + read-aloud {usd(p.monthlyEstimateUsd.tts)}) · {p.connected ? 'billed by use' : '$0 now'}
            <div style={{ opacity: 0.75 }}>Rates: {p.monthlyEstimateUsd.read}</div>
          </div>
        </div>
      ))}

      <div style={box}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>Languages</div>
        <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
          <thead><tr style={{ textAlign: 'left', color: 'var(--text-tertiary)' }}><th style={{ padding: '4px 0' }}>Language</th><th>Dictation</th><th>Read-aloud</th></tr></thead>
          <tbody>
            {status.languages.map(l => (
              <tr key={l.language} style={{ borderTop: '1px solid var(--divider)' }}>
                <td style={{ padding: '5px 0' }}>{l.label}</td>
                <td>{l.stt ?? 'this browser'}</td>
                <td>{l.tts ?? 'this browser'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
          <button style={{ ...btn, opacity: status.serverVoice && !testing ? 1 : 0.5 }} disabled={!status.serverVoice || testing} onClick={() => void runTest()}>
            {testing ? 'Testing…' : 'Test voice'}
          </button>
          <span style={small}>{status.serverVoice ? 'Aria speaks a sentence, then listens to it back — about 2 seconds.' : 'Connect a provider to test it.'}</span>
        </div>
        {testErr && <p style={{ ...small, color: '#f3b8a8', marginTop: 8 }}>{testErr}</p>}
        {test && (
          <div style={{ ...small, marginTop: 10 }}>
            <div><b>{test.passed ? '✓ Voice works end to end.' : '✗ Not fully working yet.'}</b></div>
            <div>Speak ({test.tts.provider ?? '—'}): {test.tts.ok ? 'ok · ' + test.tts.ms + ' ms · ' + test.tts.bytes + ' bytes' : test.tts.error}</div>
            <div>Listen ({test.stt.provider ?? '—'}): {test.stt.skipped ? 'skipped — ' + test.stt.skipped : test.stt.ok ? 'ok · ' + test.stt.ms + ' ms · heard “' + (test.stt.heard ?? '') + '”' : test.stt.error}</div>
          </div>
        )}
      </div>

      <div style={box}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>Phone line (Plivo)</div>
          <span style={badge(t.connected)}>{t.connected ? 'Connected' : 'Not connected'}</span>
        </div>
        <p style={{ ...small, marginTop: 6 }}>
          Aria answers calls to your number using the same safe assistant as your website chat — allergen, price and stock answers come from your own product data, never made up. SMS stays on ClickSend.
        </p>
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {t.env.map(e => (
            <div key={e.name} style={{ fontSize: 12, display: 'flex', gap: 8 }}>
              <span style={code}>{e.name}</span>
              <span style={{ color: e.set ? '#7FB897' : 'var(--text-tertiary)' }}>{e.set ? 'set' : e.required ? 'not set' : 'optional'}</span>
            </div>
          ))}
        </div>
        <div style={{ ...small, marginTop: 10 }}>
          <div><span style={code}>PLIVO_NUMBER_MAP</span> tells Aria which business answers which number, e.g. <span style={code}>{'{"+61390000000":"<your business id>"}'}</span> — {t.numbersMapped} number(s) mapped.</div>
          {t.numberMapError && <div style={{ color: '#f3b8a8' }}>{t.numberMapError}</div>}
          <div style={{ marginTop: 4 }}>In Plivo, set the application’s Answer URL to <span style={code}>{(origin || '') + '/api/voice/plivo/answer'}</span> (POST).</div>
          <div style={{ marginTop: 4 }}>Get keys: <a href={t.console} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--violet)' }}>console.plivo.com</a> · Estimate when connected: ≈ {usd(t.monthlyEstimateUsd.total)} USD/month for the number and ~130 call minutes, not counting Plivo’s speech-recognition charge (not yet priced) · {t.monthlyEstimateUsd.read}</div>
        </div>
        <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, opacity: 0.7 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Record calls</div>
            <div style={small}>{t.recording.reason}</div>
          </div>
          <button disabled aria-disabled title={t.recording.reason}
            style={{ width: 44, height: 24, borderRadius: 12, border: 'none', background: 'var(--bg-base)', position: 'relative', cursor: 'not-allowed', flexShrink: 0 }}>
            <div style={{ position: 'absolute', top: 3, left: 3, width: 18, height: 18, borderRadius: '50%', background: '#888' }} />
          </button>
        </div>
        <div style={{ ...small, marginTop: 8, opacity: 0.7 }}>{t.stubs.map(s => s.id + ': ' + s.note).join(' · ')}</div>
      </div>

      <div style={box}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>Calls Aria makes for you</div>
        <p style={{ ...small, marginTop: 6 }}>
          Write who to call and exactly what Aria should say. It goes to Decisions for your approval (with your security check); nothing is dialled until you approve it and then press Place call.
        </p>
        {t.outboundReady ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
            <input style={inp} placeholder="e.g. 0400 111 222" value={form.to} onChange={e => setForm(f => ({ ...f, to: e.target.value }))} />
            <input style={inp} placeholder="What it’s about, e.g. Order ready" value={form.purpose} onChange={e => setForm(f => ({ ...f, purpose: e.target.value }))} />
            <textarea style={{ ...inp, minHeight: 70 }} maxLength={600} placeholder="Exactly what Aria will say" value={form.script} onChange={e => setForm(f => ({ ...f, script: e.target.value }))} />
            <div><button style={btn} disabled={!form.to || !form.script} onClick={() => void propose()}>Send for approval</button></div>
          </div>
        ) : (
          <p style={{ ...small, marginTop: 6 }}>Needs Plivo connected and <span style={code}>PLIVO_FROM_NUMBER</span> set.</p>
        )}
        {callNote && <p style={{ ...small, marginTop: 8 }}>{callNote}</p>}
        {callErr && <p style={{ ...small, color: '#f3b8a8', marginTop: 8 }}>{callErr}</p>}
        {calls && calls.length > 0 && (
          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {calls.map(c => (
              <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, fontSize: 12, borderTop: '1px solid var(--divider)', paddingTop: 6 }}>
                <div>
                  <div>{c.title}</div>
                  <div style={{ color: 'var(--text-tertiary)' }}>{c.placed ? 'Placed' : c.status === 'pending' ? 'Waiting for your approval in Decisions' : c.status === 'approved' ? 'Approved — ready to place' : c.status}{c.note ? ' · ' + c.note : ''}</div>
                </div>
                {c.status === 'approved' && !c.placed && (
                  <button style={btn} disabled={busyId === c.id || !t.outboundReady} onClick={() => void place(c.id)}>{busyId === c.id ? 'Placing…' : 'Place call'}</button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
