'use client'
import { CANNOT_UNDO } from '@/lib/undo/can-undo'
import { useRef, useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { approvalRequest, type Approval, type Approvals } from '@/lib/aria/approvals-shared'
import { CHANGED_SINCE, changesBetween } from '@/lib/decisions/exact'
import { StepUpSheet } from '@/components/owner-app/StepUpSheet'

/** GAPS-1 (K11) — everything waiting, with Approve and Not now. Used by /dashboard/approvals and Ask's "Awaiting you". */
const money = (c: number) => (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const PAGE = 20

export default function ApprovalsList({ light = false, onAsk, onChanged }: { light?: boolean; onAsk?: (a: Approval) => void; onChanged?: () => void }) {
  // M23 — the server's list, read again after every answer, here and wherever else the same thing is shown (dashboard,
  // Aria Brain, the menu's counts). An answer that was not kept shows as still waiting; it never only looks gone.
  const { data = null, error, reload: load } = useRead<Approvals & { business_id: string }>('/api/aria/approvals', { quiet: true, what: 'what’s waiting on you' })
  const [busy, setBusy] = useState<string | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})
  /** Said about something that has since left the list, e.g. approved but not carried out. */
  const [about, setAbout] = useState<Record<string, string>>({})
  const [step, setStep] = useState<Approval | null>(null)
  const [shown, setShown] = useState(PAGE)
  const evens = useRef<Record<string, string>>({})

  const act = async (a: Approval, yes: boolean, stepup?: string) => {
    if (!data || busy) return
    if (yes && a.needs_stepup && !stepup) { setStep(a); return }
    setBusy(a.key); setNotes(n => ({ ...n, [a.key]: '' }))
    const say = (t: string) => { setNotes(n => ({ ...n, [a.key]: t })); setAbout(n => ({ ...n, [a.key]: a.title })) }
    try {
      // A yes answers the newest one only. "Not now" answers every repeat of it.
      const ids = yes ? a.ids.slice(0, 1) : a.ids
      for (const id of ids) {
        const q = approvalRequest(a, id, data.business_id, yes, stepup); if (yes && evens.current[a.key]) q.body.even = evens.current[a.key]
        const r = await saveFetch(q.url, { inline: true, alone: id !== ids[ids.length - 1], method: q.method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q.body) })
        const j = await r.json().catch(() => ({})) as { error?: string; already?: boolean; even?: string; changed?: boolean; decision?: { title: string | null; subtitle: string | null; amount_cents: number | null }; connector_result?: { status: string; message?: string } }
        if (!r.ok && r.status !== 409) {
          if (id !== ids[0]) await load() // some of the repeats were answered
          say(r.status === 422 && j.error ? j.error : r.status === 503 ? 'No connection. Nothing was saved.' : r.status === 428 ? 'This one needs you to confirm it’s you. Tap Approve again.' : r.status === 403 ? 'You don’t have permission to approve this one.' : 'That wasn’t saved. Try again.')
          return
        }
        if (r.status === 409 && j.already && j.even) { evens.current[a.key] = j.even; say(j.error ?? ''); return } // M11P2
        if (r.status === 409 && j.changed) {
          // S5-2 — old beside new, then the list as it is now. It is still waiting.
          const d = j.decision, now = { title: d?.title, detail: d?.subtitle, amount: d?.amount_cents == null ? null : money(d.amount_cents) }
          const diff = changesBetween({ title: a.title, detail: a.detail, amount: a.amount_cents === null ? null : money(a.amount_cents) }, now)
          say(CHANGED_SINCE + (diff.length ? '\n' + diff.map(c => `You saw: ${c.was}\nNow: ${c.now}`).join('\n') : '')); await load(); return
        }
        if (r.status === 409 && yes) { say('This one was already answered or has expired.'); await load(); return }
        if (j.connector_result && j.connector_result.status !== 'done') { say(j.connector_result.message ?? 'Approved, but it couldn’t be carried out.'); return }
      }
      await load()
      // One yes answers one decision. Its line used to be taken off the screen anyway and be back at the next visit: "approve did
      // nothing and stayed pending". The line stays, and says what is left. (An idea's repeats close with it on the server.)
      const left = a.ids.length - 1
      if (yes && a.queue === 'decision' && left > 0) say(`Approved. Aria had raised the same thing ${left} more ${left === 1 ? 'time, and that one is' : 'times, and those are'} still waiting.`)
      onChanged?.()
    } catch { say('That wasn’t saved. Try again.') } finally { setBusy(null) }
  }

  // Inside Ask the colours come from its stylesheet (ask-aria-transition.css), so its dark version applies here too.
  const ink = light ? 'var(--ink)' : 'var(--text-primary, #E8EDE7)', soft = light ? 'var(--ink2)' : 'var(--text-secondary, #A8B5A8)'
  const line = light ? 'var(--ax-line)' : 'var(--divider, rgba(232,237,231,.16))'
  const b: React.CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 12, fontSize: 14, fontWeight: 600, border: '1px solid ' + line, background: 'transparent', color: ink, cursor: 'pointer' }

  if (error && !data) return <div role="alert" style={{ color: ink, fontSize: 14 }}>{error} <button style={{ ...b, marginLeft: 8 }} onClick={() => void load()}>Try again</button></div>
  if (!data) return <p style={{ color: soft, fontSize: 14 }}>Reading what’s waiting…</p>
  const gone = Object.entries(notes).filter(([key, t]) => t && !data.items.some(x => x.key === key))
  return (
    <div style={{ color: ink }}>
      {error && <p role="status" style={{ margin: '0 0 10px', fontSize: 13.5, color: soft }}>{error} This is what was waiting when it was last read.</p>}
      {gone.map(([key, t]) => <p key={key} role="status" style={{ margin: '0 0 10px', fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: light ? 'var(--ax-bad)' : '#F4A59B' }}><b>{about[key]}</b>: {t}</p>)}
      <p style={{ margin: '0 0 12px', fontSize: 14, lineHeight: 1.5, color: soft }}>
        {data.total === 0 ? 'Nothing is waiting on you.' : <>
          <b style={{ color: ink }}>{data.total} waiting</b>
          {data.total > data.without_amount && <> · {money(data.amount_cents)} across {data.total - data.without_amount}{data.without_amount > 0 ? '; the other ' + data.without_amount + ' give no amount' : ''}</>}.
        </>}
        {data.older > 0 && <> {data.older} from more than two weeks ago are in <a href="/owner?to=decisions" style={{ color: 'inherit' }}>Decisions</a>.</>}
      </p>
      {/* M54 — the same total, split by kind. What gives no amount is named, never counted as $0. */}
      {(data.groups?.length ?? 0) > 1 && (
        <dl aria-label="Waiting, by kind" style={{ margin: '0 0 18px', fontSize: 14, lineHeight: 1.5 }}>
          {data.groups.map(g => (
            <div key={g.sort} style={{ padding: '8px 0', borderTop: '1px solid ' + line }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <dt>{g.sort} <span style={{ color: soft }}>({g.count})</span></dt>
                <dd style={{ margin: 0, whiteSpace: 'nowrap', fontWeight: g.unpriced.length < g.count ? 600 : 400, color: g.unpriced.length < g.count ? ink : soft, fontVariantNumeric: 'tabular-nums' }}>{g.unpriced.length < g.count ? money(g.amount_cents) : 'No amount given'}</dd>
              </div>
              {g.unpriced.length > 0 && g.unpriced.length < g.count && <dd style={{ margin: 0, fontSize: 13, color: soft, overflowWrap: 'anywhere' }}>Not in that amount, because none is given: {g.unpriced.slice(0, 3).join('; ')}{g.unpriced.length > 3 ? ` and ${g.unpriced.length - 3} more` : ''}.</dd>}
            </div>
          ))}
        </dl>
      )}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {data.items.slice(0, shown).map(a => (
          <li key={a.key} style={{ padding: '14px 0', borderTop: '1px solid ' + line }}>
            <div style={{ display: 'flex', gap: 12, justifyContent: 'space-between', alignItems: 'baseline' }}>
              <span style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.35, overflowWrap: 'anywhere', minWidth: 0 }}>{a.title}</span>
              {a.amount_cents !== null && <span style={{ fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{money(a.amount_cents)}</span>}
            </div>
            {a.detail && <p style={{ margin: '4px 0 0', fontSize: 14, lineHeight: 1.5, color: soft, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{a.detail}</p>}
            <p style={{ margin: '4px 0 10px', fontSize: 13, lineHeight: 1.5, color: soft }}>
              {a.on_yes}{a.cannot_undo && <b style={{ color: ink }}> {CANNOT_UNDO}</b>}{a.ids.length > 1 ? ' Raised ' + a.ids.length + ' times.' : ''}{a.needs_stepup ? ' You’ll confirm it’s you first.' : ''}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button style={{ ...b, background: light ? 'var(--ax-go)' : '#2D5240', borderColor: light ? 'var(--ax-go)' : '#2D5240', color: light ? 'var(--ax-go-ink)' : '#fff' }} disabled={busy !== null} onClick={() => void act(a, true)}>{busy === a.key ? 'Saving…' : 'Approve'}</button>
              <button style={b} disabled={busy !== null} onClick={() => void act(a, false)}>Not now</button>
              {a.sort === 'Card payment disputes' && <a href={'/owner?to=dispute&id=' + a.ids[0]} style={{ ...b, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Get the evidence</a>}
              {onAsk && <button style={b} onClick={() => onAsk(a)}>Ask about it</button>}
            </div>
            {notes[a.key] && <p role="status" style={{ margin: '8px 0 0', fontSize: 13.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: /^Approved\. /.test(notes[a.key]) ? ink : light ? 'var(--ax-bad)' : '#F4A59B' }}>{notes[a.key]}</p>}
          </li>
        ))}
      </ul>
      {data.items.length > shown && <button style={{ ...b, marginTop: 12 }} onClick={() => setShown(n => n + PAGE)}>Show {Math.min(PAGE, data.items.length - shown)} more of {data.items.length}</button>}
      {step && <StepUpSheet onCancel={() => setStep(null)} onVerified={t => { const a = step; setStep(null); void act(a, true, t) }} />}
    </div>
  )
}
