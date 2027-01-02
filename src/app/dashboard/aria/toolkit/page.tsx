'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'

/**
 * PARITY-10 P4 (I3, I5, P2) — ARIA'S TOOLKIT. One page for what Aria can do and what she may do:
 *   · Jobs — the built-in job skills, what each needs a staff member's role to have, and its cost
 *   · Tools — every tool Aria can use in a chat: Read freely / Ask me / Never. A tool that sends, spends or
 *     changes a price can never be "Read freely" — the toggle is not offered.
 *   · Who can use what — the POS roles' defaults for the permissions the tools and jobs need
 *   · Connections — a link to the connectors page (that sprint owns it)
 * Phone first: one column, 44 px controls, no table that needs a wide screen.
 */
type Mode = 'read' | 'ask' | 'never'
interface Tool { name: string; label: string; risk: string; role_flag: string | null; mode: Mode; source: 'default' | 'owner'; default_mode: Mode; allowed: Mode[] }
interface SkillRow { id: string; slash: string; name: string; icon: string; role_flag: string; cost_tier: 'free' | 'cheap' | 'standard' }
interface Data { saving_enabled: boolean; tools: Tool[]; skills: SkillRow[]; roles: Record<string, Record<string, boolean>> }

const MODE_LABEL: Record<Mode, string> = { read: 'Use freely', ask: 'Ask me', never: 'Never' }
const RISK_GROUP: Array<{ key: string; title: string; risks: string[] }> = [
  { key: 'read', title: 'Reads your records', risks: ['read', 'personal'] },
  { key: 'make', title: 'Makes things for you', risks: ['make', 'external'] },
  { key: 'act', title: 'Changes or sends — always needs your OK', risks: ['write', 'send', 'money'] },
]
const COST: Record<SkillRow['cost_tier'], string> = { free: 'Free to run', cheap: 'Costs a little', standard: 'Uses AI for the file' }
const flagLabel = (f: string | null) => (f ? f.replace(/^can_/, '').replace(/_/g, ' ') : 'anyone')

const card: React.CSSProperties = { background: 'var(--bg-surface, rgba(255,255,255,0.03))', border: '1px solid var(--divider, rgba(232,237,231,0.12))', borderRadius: 14, padding: 14, marginBottom: 14 }
const h2: React.CSSProperties = { fontSize: 15, fontWeight: 700, margin: '0 0 4px', color: 'var(--text-primary, #E8EDE7)' }
const muted: React.CSSProperties = { fontSize: 13, color: 'var(--text-secondary, #A8B5A8)', lineHeight: 1.5, margin: 0 }

export default function ToolkitPage() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/aria/permissions')
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error ?? 'Could not load the toolkit')
      setData(d as Data); setError(null)
    } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => { void load() }, [load])

  async function choose(t: Tool, mode: Mode) {
    if (mode === t.mode || busy) return
    setBusy(t.name); setNote(null)
    try {
      const r = await fetch('/api/aria/permissions', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool: t.name, mode }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error ?? 'Could not save')
      setData(prev => prev && { ...prev, tools: prev.tools.map(x => (x.name === t.name ? { ...x, mode, source: 'owner' } : x)) })
    } catch (e) { setNote((e as Error).message) }
    setBusy(null)
  }

  return (
    <div style={{ maxWidth: 720, margin: '0 auto', padding: '16px 14px 80px' }}>
      <Link href="/dashboard/ask-aria" style={{ ...muted, display: 'inline-flex', minHeight: 44, alignItems: 'center' }}>← Ask Aria</Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '4px 0 6px', color: 'var(--text-primary, #E8EDE7)' }}>Aria&apos;s toolkit</h1>
      <p style={{ ...muted, marginBottom: 16 }}>The jobs Aria can do, the tools she uses, and what she may do without asking. Anything that sends, spends or changes a price always comes to you first.</p>

      {error && <div role="alert" style={{ ...card, color: '#F04438' }}>{error} <button onClick={() => void load()} style={{ minHeight: 44, marginLeft: 8 }}>Try again</button></div>}
      {!data && !error && <p style={muted}>Loading…</p>}

      {data && (
        <>
          {!data.saving_enabled && (
            <div role="status" style={{ ...card, borderColor: 'rgba(247,144,9,0.45)' }}>
              <p style={{ ...muted, color: 'var(--text-primary, #E8EDE7)' }}>Changing these isn&apos;t switched on yet — Aria is using the safe settings shown below.</p>
            </div>
          )}
          {note && <div role="status" style={{ ...card, color: '#F79009' }}>{note}</div>}

          <section style={card} aria-labelledby="jobs-h">
            <h2 id="jobs-h" style={h2}>Jobs Aria does</h2>
            <p style={{ ...muted, marginBottom: 10 }}>Type <b>/</b> in Ask Aria to run one, or say “save this as a skill” after doing a job together to teach Aria your own. Have a list on the wall already? <Link href="/dashboard/aria/checklist" style={{ color: '#7FB897' }}>Use your checklist</Link>. <Link href="/dashboard/ask-aria" style={{ color: '#7FB897' }}>Open Ask Aria</Link></p>
            {data.skills.map(s => (
              <div key={s.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--divider, rgba(232,237,231,0.08))' }}>
                <span aria-hidden style={{ fontSize: 20, width: 28, textAlign: 'center' }}>{s.icon}</span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary, #E8EDE7)' }}>{s.name} <span style={{ color: '#7FB897', fontWeight: 500 }}>/{s.slash}</span></div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary, #A8B5A8)' }}>{COST[s.cost_tier]} · staff need: {flagLabel(s.role_flag)}</div>
                </div>
              </div>
            ))}
          </section>

          {RISK_GROUP.map(g => (
            <section key={g.key} style={card} aria-label={g.title}>
              <h2 style={h2}>{g.title}</h2>
              {data.tools.filter(t => g.risks.includes(t.risk)).map(t => (
                <div key={t.name} style={{ padding: '10px 0', borderTop: '1px solid var(--divider, rgba(232,237,231,0.08))' }}>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #E8EDE7)', marginBottom: 6 }}>
                    {t.label}
                    {t.source === 'owner' && t.mode !== t.default_mode && <span style={{ fontSize: 11, color: '#7FB897', marginLeft: 6 }}>changed by you</span>}
                    {t.role_flag && <span style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary, #A8B5A8)' }}>Staff need: {flagLabel(t.role_flag)}</span>}
                  </div>
                  <div role="radiogroup" aria-label={t.label} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(['read', 'ask', 'never'] as Mode[]).filter(m => t.allowed.includes(m)).map(m => (
                      <button key={m} role="radio" aria-checked={t.mode === m} disabled={busy === t.name || !data.saving_enabled}
                        onClick={() => void choose(t, m)}
                        style={{ minHeight: 44, minWidth: 92, padding: '0 12px', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: data.saving_enabled ? 'pointer' : 'default',
                          border: t.mode === m ? '1px solid #7FB897' : '1px solid var(--divider, rgba(232,237,231,0.14))',
                          background: t.mode === m ? '#2D5240' : 'transparent', color: t.mode === m ? '#E8EDE7' : 'var(--text-secondary, #A8B5A8)' }}>
                        {MODE_LABEL[m]}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          ))}

          <section style={card} aria-labelledby="roles-h">
            <h2 id="roles-h" style={h2}>Who can use what</h2>
            <p style={{ ...muted, marginBottom: 8 }}>When a staff member asks Aria, she only uses a tool or job their role allows. These are the standard roles; custom roles you set up under Staff are honoured too.</p>
            {Object.entries(data.roles).filter(([r]) => r !== 'owner').map(([role, flags]) => (
              <details key={role} style={{ borderTop: '1px solid var(--divider, rgba(232,237,231,0.08))' }}>
                <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer', fontSize: 14, color: 'var(--text-primary, #E8EDE7)', textTransform: 'capitalize' }}>{role}</summary>
                <ul style={{ ...muted, margin: '0 0 10px', paddingLeft: 18 }}>
                  {Object.entries(flags).map(([f, ok]) => <li key={f}>{ok ? '✓' : '✗'} {flagLabel(f)}</li>)}
                </ul>
              </details>
            ))}
            <Link href="/dashboard/staff/pos-users" style={{ color: '#7FB897', display: 'inline-flex', minHeight: 44, alignItems: 'center', fontSize: 13 }}>Change staff roles →</Link>
          </section>

          <section style={card} aria-labelledby="conn-h">
            <h2 id="conn-h" style={h2}>Connections</h2>
            <p style={muted}>Apps Aria can read from (Xero, Square, Google and more) are managed on their own page.</p>
            <Link href="/dashboard/settings/connections" style={{ color: '#7FB897', display: 'inline-flex', minHeight: 44, alignItems: 'center', fontSize: 13 }}>Open connections →</Link>
          </section>
        </>
      )}
    </div>
  )
}
