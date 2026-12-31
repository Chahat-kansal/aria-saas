'use client'
/** M16 — what Aria decides about people in this business, what it only helps with, and words the owner can start their privacy policy from. */
import { useState } from 'react'
import Link from 'next/link'
import { useRead } from '@/lib/query/use-read'
import { AUTO_DECISIONS, type AutoDecision, type InUse } from '@/lib/compliance/auto-decisions'

const C = { card: 'var(--bg-surface)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.1))', on: 'var(--team-ok, #7FB897)' }
const btn: React.CSSProperties = { minHeight: 46, padding: '0 18px', borderRadius: 10, border: '1px solid rgba(127,127,127,.35)', background: 'transparent', color: C.text, fontSize: 15, fontFamily: 'inherit', cursor: 'pointer' }
const LAW = 'https://www.oaic.gov.au/news/media-centre/new-resources-on-transparency-for-use-of-ai-and-automated-decision-making'

export default function DecisionsPage() {
  const { data: d, error, loading, reload } = useRead<InUse & { words: string }>('/api/compliance/auto-decisions', { what: 'what Aria decides' })
  const [copied, setCopied] = useState(false)
  const part = (p: AutoDecision['part']) => AUTO_DECISIONS.filter(x => x.part === p && !(x.key === 'build' && d?.on.publish))
  const n = d ? part('decides').filter(x => d.on[x.key]).length : 0
  return (
    <main style={{ maxWidth: 860, margin: '0 auto', padding: '28px 20px 80px', color: C.text, display: 'grid', gap: 28 }}>
      <header>
        <Link href="/dashboard/compliance" style={{ color: C.muted, fontSize: 15, display: 'inline-flex', minHeight: 44, alignItems: 'center' }}>Compliance</Link>
        <h1 style={{ margin: 0, fontSize: 'clamp(28px, 5vw, 40px)', lineHeight: 1.15, fontWeight: 600, letterSpacing: '-0.02em', textWrap: 'balance' }}>
          {!d ? 'What Aria decides about people' : n === 0 ? 'Aria decides nothing about people by itself' : `Aria makes ${n} kind${n === 1 ? '' : 's'} of decision about people by itself`}
        </h1>
        <p style={{ margin: '10px 0 0', fontSize: 16, lineHeight: 1.55, color: C.muted, maxWidth: '62ch' }}>{n === 0 && d ? 'Every one of these is switched off, so a person decides each time.' : 'Each one follows a rule you switched on. You can switch any of them off.'}</p>
      </header>
      {loading && <p role="status" style={{ color: C.muted, fontSize: 15 }}>Reading your switches…</p>}
      {error && !d && <div><p style={{ fontSize: 15 }}>{error}</p><button type="button" style={btn} onClick={() => void reload()}>Try again</button></div>}
      {d && <>
        <Group title="Decides by itself" rows={part('decides')} on={d.on} />
        <Group title="Helps, and a person decides" rows={part('helps')} on={d.on} />
        <section aria-label="Words for your privacy policy">
          <h2 style={{ margin: 0, fontSize: 21, fontWeight: 600 }}>Words for your privacy policy</h2>
          <p style={{ margin: '6px 0 14px', fontSize: 15.5, lineHeight: 1.55, color: C.muted, maxWidth: '64ch' }}>Since 10 December 2026, many privacy policies have to say when a computer program makes or helps make decisions that could seriously affect someone. <a href={LAW} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>Read about it on oaic.gov.au</a>. Aria can’t tell you if this covers your business, and this isn’t legal advice. Have your lawyer check the wording.</p>
          {d.words ? <>
            <pre data-testid="policy-words" style={{ margin: 0, padding: 20, background: C.card, border: '1px solid ' + C.line, borderRadius: 14, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', font: 'inherit', fontSize: 15.5, lineHeight: 1.6 }}>{d.words}</pre>
            <button type="button" style={{ ...btn, marginTop: 12 }} onClick={() => void navigator.clipboard.writeText(d.words).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2500) }).catch(() => undefined)}>{copied ? 'Copied' : 'Copy the words'}</button>
            <p style={{ margin: '12px 0 0', fontSize: 14.5, lineHeight: 1.5, color: C.muted }}>It covers what is on today. If you switch something on or off, come back and copy it again.</p>
          </> : <p style={{ fontSize: 15.5 }}>Nothing is switched on, so there is nothing to add for Aria.</p>}
        </section>
      </>}
    </main>
  )
}
function Group({ title, rows, on }: { title: string; rows: AutoDecision[]; on: InUse['on'] }) {
  return <section aria-label={title}>
    <h2 style={{ margin: '0 0 12px', fontSize: 21, fontWeight: 600 }}>{title}</h2>
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, background: C.card, border: '1px solid ' + C.line, borderRadius: 14 }}>
      {rows.map((r, i) => <li key={r.key} data-testid="decision" data-on={on[r.key]} style={{ padding: '16px 18px', borderTop: i ? '1px solid ' + C.line : 'none' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'baseline' }}>
          <b style={{ fontSize: 17, fontWeight: 600 }}>{r.title}</b>
          <span style={{ fontSize: 15, fontWeight: 600, color: on[r.key] ? C.on : C.muted, whiteSpace: 'nowrap' }}>{r.key === 'hiring' ? (on[r.key] ? 'In use' : 'Not in use') : on[r.key] ? 'On' : 'Off'}</span>
        </div>
        <p style={{ margin: '6px 0 0', fontSize: 15.5, lineHeight: 1.55 }}>{r.what} <span style={{ color: C.muted }}>{r.otherwise}</span></p>
        <p style={{ margin: '6px 0 0', fontSize: 14.5, lineHeight: 1.5, color: C.muted }}>About {r.about}. Uses {r.uses.join(', ')}.</p>
        <Link href={r.href} style={{ color: C.text, fontSize: 15, textDecoration: 'underline', textUnderlineOffset: 3, display: 'inline-flex', minHeight: 44, alignItems: 'center' }}>{r.part === 'decides' ? 'Change this' : 'Open it'}</Link>
      </li>)}
    </ul>
  </section>
}
