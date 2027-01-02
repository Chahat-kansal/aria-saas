'use client'
import { useCallback, useEffect, useState } from 'react'
import { INK, SUBTEXT, BORDER, ACCENT, FONT_MONO, formatDollars } from '@/app/owner/theme'
import RuleOriginLine from '@/components/aria/RuleOriginLine'
import type { RuleOrigin } from '@/lib/aria/rule-origin'
import { StepUpSheet } from '@/components/owner-app/StepUpSheet'

/**
 * PARITY-12 P1 — the owner's standing rules and scoped approvals, on the phone.
 * Type a sentence → Aria reads it back (preview, nothing saved) → Save. Rules can be paused or removed;
 * approvals can be ended at any time. A scoped approval always asks for a step-up first.
 */
interface Rule { id: string; effect: string; status: string; sentence?: string | null; max_amount_cents: number | null; fire_count: number; last_fired_at: string | null; proposed_by: string; origin?: RuleOrigin | null }
interface Grant { id: string; label: string; expires_at: string; per_action_cap_cents: number; used_cents?: number; used_count?: number }
interface Preview { rule: { summary: string } | null; grant: { label: string } | null }

const btn = (primary = false): React.CSSProperties => ({
  minHeight: 44, padding: '0 16px', borderRadius: 10, border: primary ? 'none' : '1px solid ' + BORDER,
  background: primary ? INK : '#fff', color: primary ? '#fff' : INK, fontWeight: 600, fontSize: 14, cursor: 'pointer',
})
const EFFECT_LABEL: Record<string, string> = { deny: 'Never', require_approval: 'Ask first', allow: 'May prepare' }

export function RulesPanel() {
  const [rules, setRules] = useState<Rule[]>([])
  const [grants, setGrants] = useState<Grant[]>([])
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [stepUpFor, setStepUpFor] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/owner/rules')
    if (!res.ok) { setMsg('Could not load your rules.'); return }
    const j = await res.json()
    setRules(j.rules ?? []); setGrants(j.grants ?? [])
  }, [])
  useEffect(() => { load() }, [load])

  async function post(body: Record<string, unknown>) {
    const res = await fetch('/api/owner/rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return { res, json: await res.json().catch(() => ({})) as Record<string, unknown> }
  }

  async function doPreview() {
    if (text.trim().length < 6) return
    const { json } = await post({ op: 'preview', sentence: text })
    setPreview(json as unknown as Preview)
  }

  async function saveRule() {
    setBusy(true); setMsg(null)
    try {
      const { res, json } = await post({ op: 'rule', sentence: text })
      if (!res.ok) { setMsg(String(json.error ?? 'Could not save that rule.')); return }
      setText(''); setPreview(null); setMsg('Rule saved — it applies from now.'); await load()
    } finally { setBusy(false) }
  }

  async function saveGrant(token: string) {
    setBusy(true); setMsg(null)
    try {
      const { res, json } = await post({ op: 'grant', sentence: stepUpFor, stepup_token: token })
      if (!res.ok) { setMsg(String(json.error ?? 'Could not save that approval.')); return }
      setText(''); setPreview(null); setMsg('Approval saved. Aria approves only inside it, and you can end it any time.'); await load()
    } finally { setBusy(false); setStepUpFor(null) }
  }

  return (
    <section style={{ marginTop: 20 }}>
      <div style={{ fontWeight: 700, fontSize: 18, color: INK }}>Your rules</div>
      <div style={{ fontSize: 13, color: SUBTEXT, marginTop: 4, lineHeight: 1.5 }}>
        Tell Aria how far it can go, in your own words. Rules only ever make Aria more careful; nothing is sent or spent without you.
      </div>
      <textarea value={text} onChange={e => { setText(e.target.value); setPreview(null) }} onBlur={doPreview} rows={2}
        placeholder="Always ask me before reorders over $300" aria-label="A rule in your own words"
        style={{ width: '100%', marginTop: 12, padding: 12, fontSize: 16, borderRadius: 10, border: '1px solid ' + BORDER, boxSizing: 'border-box' }} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        <button style={btn()} onClick={doPreview} disabled={busy}>Check how Aria reads it</button>
      </div>
      {preview && (
        <div style={{ marginTop: 10, padding: 12, borderRadius: 10, background: '#fff', border: '1px solid ' + BORDER, fontSize: 14, color: INK }}>
          {preview.rule && (<div>
            <div>{preview.rule.summary}</div>
            <button style={{ ...btn(true), marginTop: 8 }} onClick={saveRule} disabled={busy}>Save as a rule</button>
          </div>)}
          {preview.grant && (<div style={{ marginTop: preview.rule ? 12 : 0 }}>
            <div>Or as a one-off approval: <strong>{preview.grant.label}</strong></div>
            <button style={{ ...btn(), marginTop: 8 }} onClick={() => setStepUpFor(text)} disabled={busy}>Approve this in advance…</button>
          </div>)}
          {!preview.rule && !preview.grant && <div style={{ color: SUBTEXT }}>Aria could not read that yet. Try “Always ask me before reorders over $300”, “Never send campaigns on Sundays” or “Approve Bidfood POs under $200 this week”.</div>}
        </div>
      )}
      {msg && <div role="status" style={{ marginTop: 8, fontSize: 13, color: INK }}>{msg}</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
        {rules.length === 0 && <div style={{ fontSize: 13, color: SUBTEXT }}>No rules yet — Aria asks you about everything.</div>}
        {rules.map(r => (
          <div key={r.id} style={{ padding: 12, borderRadius: 10, background: '#fff', border: '1px solid ' + BORDER }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontFamily: FONT_MONO, fontSize: 11, padding: '2px 6px', borderRadius: 6, background: r.status === 'active' ? ACCENT : BORDER }}>
                {EFFECT_LABEL[r.effect] ?? r.effect}{r.status !== 'active' ? ' · ' + r.status : ''}
              </span>
              <span style={{ fontSize: 11, color: SUBTEXT }}>{r.fire_count > 0 ? 'Used ' + r.fire_count + '×' : 'Not used yet'}</span>
            </div>
            <div style={{ fontSize: 14, color: INK, marginTop: 6 }}>{r.sentence ?? (r.proposed_by === 'aria' ? 'Suggested by Aria' : 'Rule')}</div>
            <RuleOriginLine o={r.origin} color={SUBTEXT} />
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              {r.status === 'active'
                ? <button style={btn()} onClick={async () => { await post({ op: 'rule_status', id: r.id, status: 'paused' }); load() }}>Pause</button>
                : <button style={btn()} onClick={async () => { await post({ op: 'rule_status', id: r.id, status: 'active' }); load() }}>{r.status === 'proposed' ? 'Turn on' : 'Resume'}</button>}
              <button style={btn()} onClick={async () => { await post({ op: 'rule_status', id: r.id, status: 'retired' }); load() }}>Remove</button>
            </div>
          </div>
        ))}
      </div>

      <div style={{ fontWeight: 700, fontSize: 16, color: INK, marginTop: 20 }}>Approved in advance</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
        {grants.length === 0 && <div style={{ fontSize: 13, color: SUBTEXT }}>None. Everything waits for your tap.</div>}
        {grants.map(g => (
          <div key={g.id} style={{ padding: 12, borderRadius: 10, background: '#fff', border: '1px solid ' + BORDER }}>
            <div style={{ fontSize: 14, color: INK }}>{g.label}</div>
            <div style={{ fontSize: 12, color: SUBTEXT, marginTop: 4 }}>
              Used {g.used_count ?? 0}× ({formatDollars(g.used_cents ?? 0)}) · ends {new Date(g.expires_at).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}
            </div>
            <button style={{ ...btn(), marginTop: 8 }} onClick={async () => { await post({ op: 'revoke', id: g.id }); load() }}>End now</button>
          </div>
        ))}
      </div>

      {stepUpFor && <StepUpSheet reason="Approving in advance lets Aria approve inside this limit for you." onCancel={() => setStepUpFor(null)} onVerified={saveGrant} />}
    </section>
  )
}
