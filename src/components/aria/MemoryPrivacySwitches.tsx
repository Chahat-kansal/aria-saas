'use client'
import { useEffect, useState } from 'react'

/**
 * PARITY-FEAT-1 P2/P4 — the owner's memory switches (aria_privacy_settings via /api/aria/privacy).
 *
 *   Memory on/off — off pauses everything Aria learns on its own (chat memories, data patterns,
 *     onboarding facts, conversation summaries) AND stops Aria using what it already remembers.
 *     Nothing is deleted by pausing; switching back on resumes.
 *   Sensitive topics — off by default. Health, family matters, money troubles and staff
 *     performance are only remembered, and only recalled, when this is on.
 *
 * Every save is confirmed from the server's answer; a failure leaves the switch where it was.
 */
interface Settings { memory_enabled: boolean; memory_paused_at: string | null; sensitive_opt_in: boolean; incognito_retention_days: number }

export default function MemoryPrivacySwitches({ onChange }: { onChange?: (s: Settings) => void }) {
  const [s, setS] = useState<Settings | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    fetch('/api/aria/privacy')
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? 'Your memory settings could not be read.'); return j as Settings })
      .then(j => { setS(j); onChange?.(j) })
      .catch(e => setErr((e as Error).message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const save = async (patch: Partial<Pick<Settings, 'memory_enabled' | 'sensitive_opt_in'>>) => {
    setSaving(true); setErr(null)
    try {
      const r = await fetch('/api/aria/privacy', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'Your change was not saved.')
      setS(j as Settings); onChange?.(j as Settings)
    } catch (e) { setErr((e as Error).message) } finally { setSaving(false) }
  }

  const row: React.CSSProperties = { display: 'flex', alignItems: 'flex-start', gap: 12, padding: '12px 0', borderTop: '1px solid var(--divider, rgba(232,237,231,0.08))', flexWrap: 'wrap' }
  const btn = (on: boolean): React.CSSProperties => ({
    marginLeft: 'auto', minWidth: 92, padding: '8px 14px', borderRadius: 999, fontSize: 12, fontWeight: 700, cursor: 'pointer',
    border: '1px solid rgba(127,184,151,0.35)', background: on ? '#2D5240' : 'transparent', color: on ? '#E8EDE7' : '#7FB897',
  })

  return (
    <section className="rounded-xl p-4" style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid rgba(127,184,151,0.18)' }} aria-label="Memory settings">
      <h2 className="text-sm font-medium" style={{ margin: 0 }}>Memory settings</h2>
      {err && <p role="alert" className="text-xs" style={{ color: '#F87171', marginTop: 6 }}>{err}</p>}
      {!s && !err && <p className="text-xs" style={{ color: 'var(--text-secondary)', marginTop: 6 }}>Loading…</p>}
      {s && (
        <>
          <div style={row}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <div className="text-sm">Aria remembers things</div>
              <div className="text-xs" style={{ color: 'var(--text-secondary, #A8B5A8)', marginTop: 2 }}>
                {s.memory_enabled
                  ? 'On. Aria keeps useful facts from your chats and your data, and uses them in later answers.'
                  : 'Paused' + (s.memory_paused_at ? ' since ' + new Date(s.memory_paused_at).toLocaleDateString('en-AU') : '') + '. Aria isn’t learning anything new or using what it remembers. Nothing has been deleted.'}
              </div>
            </div>
            <button type="button" style={btn(s.memory_enabled)} aria-pressed={s.memory_enabled} disabled={saving}
              onClick={() => void save({ memory_enabled: !s.memory_enabled })}>{s.memory_enabled ? 'On' : 'Paused'}</button>
          </div>
          <div style={row}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <div className="text-sm">Remember sensitive topics</div>
              <div className="text-xs" style={{ color: 'var(--text-secondary, #A8B5A8)', marginTop: 2 }}>
                Health, family matters, money troubles and staff performance. {s.sensitive_opt_in ? 'On — Aria may remember these.' : 'Off — Aria won’t keep or use these.'}
              </div>
            </div>
            <button type="button" style={btn(s.sensitive_opt_in)} aria-pressed={s.sensitive_opt_in} disabled={saving}
              onClick={() => void save({ sensitive_opt_in: !s.sensitive_opt_in })}>{s.sensitive_opt_in ? 'On' : 'Off'}</button>
          </div>
          <p className="text-xs" style={{ color: 'var(--text-secondary, #A8B5A8)', margin: '8px 0 0' }}>
            Private chats are never remembered. They&apos;re deleted {s.incognito_retention_days} days after they start.
          </p>
        </>
      )}
    </section>
  )
}
