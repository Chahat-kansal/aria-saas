'use client'
/** M16 — what Aria decides about people in this business, what it only helps with, and words the owner can start their privacy policy from. */
import { useState } from 'react'
import Link from 'next/link'
import { useRead } from '@/lib/query/use-read'
import { DECIDES, standing, WHO_WORDS, type Decides, type Now, type SwitchKey, type Who } from '@/lib/aria/decides'

const C = { card: 'var(--bg-surface)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.1))', on: 'var(--team-ok, #7FB897)', warn: 'var(--team-warn, #D9A441)' }
const SHOW = [['all', 'Everything'], ['aria', 'Aria decides'], ['you', 'You decide']] as const
const btn: React.CSSProperties = { minHeight: 46, padding: '0 18px', borderRadius: 10, border: '1px solid rgba(127,127,127,.35)', backgroundColor: 'transparent', color: C.text, fontSize: 15, fontFamily: 'inherit', cursor: 'pointer' }
const LAW = 'https://www.oaic.gov.au/news/media-centre/new-resources-on-transparency-for-use-of-ai-and-automated-decision-making'

export default function DecisionsPage() {
  const { data: d, error, loading, reload } = useRead<{ now: Record<SwitchKey, Now>; words: string | null }>('/api/compliance/auto-decisions', { what: 'what Aria decides' })
  const [copied, setCopied] = useState(false)
  const [show, setShow] = useState<(typeof SHOW)[number][0]>('all')
  // A switch that could not be read is "could not check", never "off".
  const at = (r: Decides) => standing(r, r.switch ? d?.now[r.switch] ?? 'unknown' : undefined)
  const n = d ? DECIDES.filter(r => at(r).decides === 'aria').length : 0, unread = d ? DECIDES.some(r => r.switch && d.now[r.switch] === 'unknown') : false
  return (
    <main style={{ maxWidth: 860, margin: '0 auto', padding: '28px 20px 80px', color: C.text, display: 'grid', gap: 28 }}>
      <header>
        <Link href="/dashboard/compliance" style={{ color: C.muted, fontSize: 15, display: 'inline-flex', minHeight: 44, alignItems: 'center' }}>Compliance</Link>
        <h1 style={{ margin: 0, fontSize: 'clamp(28px, 5vw, 40px)', lineHeight: 1.15, fontWeight: 600, letterSpacing: '-0.02em', textWrap: 'balance' }}>
          {!d ? 'What Aria decides about people' : `Aria makes ${n} kind${n === 1 ? '' : 's'} of decision about people by itself`}
        </h1>
        <p style={{ margin: '10px 0 0', fontSize: 16, lineHeight: 1.55, color: C.muted, maxWidth: '62ch' }}>Every decision about a person that Aria makes or helps with, as it is set for your business now. Some come with Aria. The others run only because you switched them on.</p>
      </header>
      {loading && <p role="status" style={{ color: C.muted, fontSize: 15 }}>Reading your switches…</p>}
      {error && !d && <div><p style={{ fontSize: 15 }}>{error}</p><button type="button" style={btn} onClick={() => void reload()}>Try again</button></div>}
      {d && <>
        {unread && <p role="alert" style={{ margin: 0, fontSize: 15, color: C.warn }}>Some of your switches could not be read, so their rows say “Could not check”. <button type="button" style={btn} onClick={() => void reload()}>Try again</button></p>}
        <div role="group" aria-label="Show" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{SHOW.map(([k, l]) => <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)} style={{ ...btn, backgroundColor: show === k ? 'var(--team-accent, #2D5240)' : 'transparent', color: show === k ? 'var(--team-on-accent, #fff)' : C.text }}>{l}</button>)}</div>
        {(Object.keys(WHO_WORDS) as Who[]).map(who => { const rows = DECIDES.filter(r => r.who === who && (show === 'all' || at(r).decides === show)); return rows.length > 0 && <Group key={who} title={WHO_WORDS[who]} rows={rows} at={at} /> })}
        <section aria-label="Words for your privacy policy">
          <h2 style={{ margin: 0, fontSize: 21, fontWeight: 600 }}>Words for your privacy policy</h2>
          <p style={{ margin: '6px 0 14px', fontSize: 15.5, lineHeight: 1.55, color: C.muted, maxWidth: '64ch' }}>Since 10 December 2026, many privacy policies have to say when a computer program makes or helps make decisions that could seriously affect someone. <a href={LAW} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>Read about it on oaic.gov.au</a>. Aria can’t tell you if this covers your business, and this isn’t legal advice. Have your lawyer check the wording.</p>
          {d.words === null ? <p style={{ fontSize: 15.5 }}>Some of your switches could not be read, so the words might leave something out. Try again in a moment.</p> : d.words ? <>
            <pre data-testid="policy-words" style={{ margin: 0, padding: 20, background: C.card, border: '1px solid ' + C.line, borderRadius: 14, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', font: 'inherit', fontSize: 15.5, lineHeight: 1.6 }}>{d.words}</pre>
            <button type="button" style={{ ...btn, marginTop: 12 }} onClick={() => void navigator.clipboard.writeText(d.words ?? '').then(() => { setCopied(true); setTimeout(() => setCopied(false), 2500) }).catch(() => undefined)}>{copied ? 'Copied' : 'Copy the words'}</button>
            <p style={{ margin: '12px 0 0', fontSize: 14.5, lineHeight: 1.5, color: C.muted }}>It covers what is on today. If you switch something on or off, come back and copy it again.</p>
          </> : <p style={{ fontSize: 15.5 }}>None of the decisions these words cover is switched on.</p>}
          <p style={{ margin: '12px 0 0', fontSize: 14.5, lineHeight: 1.5, color: C.muted }}>The words cover {DECIDES.filter(r => r.policy).length} of the {DECIDES.length} decisions above: rosters, swaps, timesheets, early pay, shift rules, job applications and loyalty flags. Ask your lawyer about the rest, such as offers, points and no-shows.</p>
        </section>
      </>}
    </main>
  )
}
function Group({ title, rows, at }: { title: string; rows: Decides[]; at: (r: Decides) => ReturnType<typeof standing> }) {
  return <section aria-label={title}>
    <h2 style={{ margin: '0 0 12px', fontSize: 21, fontWeight: 600 }}>{title}</h2>
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, background: C.card, border: '1px solid ' + C.line, borderRadius: 14 }}>
      {rows.map((r, i) => { const s = at(r); return <li key={r.id} data-testid="decision" data-id={r.id} data-decides={s.decides} style={{ padding: '16px 18px', borderTop: i ? '1px solid ' + C.line : 'none' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '4px 16px', alignItems: 'baseline' }}>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>{r.what}</h3>
          <span style={{ fontSize: 15, fontWeight: 600, color: s.decides === 'aria' ? C.on : s.decides === 'unknown' ? C.warn : C.muted }}>{s.label}</span>
        </div>
        <p style={{ margin: '6px 0 0', fontSize: 15.5, lineHeight: 1.55 }}><b>Aria:</b> {r.aria}</p>
        <p style={{ margin: '4px 0 0', fontSize: 15.5, lineHeight: 1.55 }}><b>You:</b> {r.you}</p>
        <p style={{ margin: '6px 0 0', fontSize: 14.5, lineHeight: 1.5, color: C.muted }}>Uses {r.uses.join(', ')}.</p>
        {r.page && <Link href={r.page.href} style={{ color: C.text, fontSize: 15, textDecoration: 'underline', textUnderlineOffset: 3, display: 'inline-flex', minHeight: 44, alignItems: 'center' }}>Open {r.page.label}</Link>}
      </li> })}
    </ul>
  </section>
}
