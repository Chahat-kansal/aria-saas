'use client'
/**
 * TEAM-2 — a question about hours, both ends.
 * `HoursQuestions`: on the staff member's Hours page, what their manager asked about a timesheet, with a box to answer.
 * `AskAboutHours`: on the owner's timesheet check, the button that asks. The question and the answer are kept on the
 * timesheet; the person is told in their app, never by text or email.
 */
import { useState } from 'react'
import { venueYmd } from '@/lib/ui/venue-time'
import { Btn, Card, Note, Own, send, T } from './ui'
import { useWords } from './words'

export interface HoursQuestion { sheet_id: string; clock_in: string; text: string; at: string }

export function HoursQuestions({ questions, tz, onAnswered }: { questions: HoursQuestion[]; tz: string | null; onAnswered: () => void }) {
  const { w, day } = useWords(), [text, setText] = useState<Record<string, string>>({}), [busy, setBusy] = useState(''), [err, setErr] = useState('')
  if (!questions.length) return null
  const answer = async (q: HoursQuestion) => {
    setBusy(q.sheet_id); setErr('')
    const r = await send('/api/staff/portal/timesheets', 'POST', { sheet_id: q.sheet_id, answer: text[q.sheet_id] ?? '' })
    setBusy('')
    if (r.ok) onAnswered(); else setErr(r.error)
  }
  return (
    <div style={{ marginBottom: 22 }}>
      {questions.map(q => (
        <Card key={q.sheet_id + q.at} accent="#d79a3f" style={{ marginBottom: 10 }}>
          <p style={{ margin: 0, fontSize: 14, color: T.muted }}>{w('Your manager asked about {day}', { day: day(venueYmd(q.clock_in, tz), { weekday: 'long', day: 'numeric', month: 'short' }) })}</p>
          <p style={{ margin: '4px 0 10px', fontSize: 16, lineHeight: 1.45, color: T.ink }}><Own>“{q.text}”</Own></p>
          <label style={{ display: 'block', fontSize: 14, fontWeight: 500, color: T.ink }}>
            <span style={{ display: 'block', marginBottom: 6 }}>{w('Your answer')}</span>
            <textarea rows={2} value={text[q.sheet_id] ?? ''} onChange={e => setText({ ...text, [q.sheet_id]: e.target.value.slice(0, 500) })} style={{ width: '100%', minHeight: 64, borderRadius: 12, border: '1px solid #cfd9d3', padding: '10px 13px', fontSize: 16, color: T.ink, background: '#fff', fontFamily: 'inherit', boxSizing: 'border-box', resize: 'vertical' }} />
          </label>
          <Btn style={{ width: '100%', marginTop: 10 }} disabled={!(text[q.sheet_id] ?? '').trim()} busy={busy === q.sheet_id} onClick={() => void answer(q)}>{w('Send my answer')}</Btn>
        </Card>
      ))}
      {err && <Note>{err}</Note>}
    </div>
  )
}

/** Owner's side, drawn on the dark dashboard: its colours come from the page it sits in. */
export function AskAboutHours({ sheetId, first, onAsked }: { sheetId: string; first: string; onAsked: () => void }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const line = 'var(--divider, rgba(232,237,231,.24))', ink = 'var(--text-primary, #E8EDE7)'
  const b = (main: boolean): React.CSSProperties => ({ minHeight: 44, padding: '0 14px', borderRadius: 10, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', background: main ? 'var(--team-accent, #2D5240)' : 'transparent', color: main ? 'var(--team-on-accent, #fff)' : ink, border: '1px solid ' + (main ? 'var(--team-accent, #2D5240)' : line), opacity: busy ? 0.6 : 1 })
  const ask = async () => {
    setBusy(true); setErr('')
    const r = await send('/api/staff/notices', 'POST', { ask: { sheet_id: sheetId, text } })
    setBusy(false)
    if (r.ok) { setOpen(false); setText(''); onAsked() } else setErr(r.error)
  }
  if (!open) return <button type="button" style={b(false)} onClick={() => setOpen(true)}>Ask {first}</button>
  return (
    <div style={{ flex: '1 1 100%', marginTop: 8 }}>
      <label style={{ display: 'block', fontSize: 14, color: ink }}>
        <span style={{ display: 'block', marginBottom: 6 }}>Your question for {first}. They see it in their app and answer there.</span>
        <input value={text} onChange={e => setText(e.target.value.slice(0, 300))} placeholder="For example: did you stay back to close?" style={{ width: '100%', minHeight: 46, borderRadius: 10, border: '1px solid ' + line, background: 'transparent', color: ink, padding: '8px 12px', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box' }} />
      </label>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button type="button" style={b(true)} disabled={busy || text.trim().length < 3} onClick={() => void ask()}>{busy ? 'Sending…' : 'Ask'}</button>
        <button type="button" style={b(false)} onClick={() => { setOpen(false); setErr('') }}>Cancel</button>
      </div>
      {err && <p role="alert" style={{ margin: '8px 0 0', fontSize: 14, color: 'var(--team-bad, #F6A5A0)' }}>{err}</p>}
    </div>
  )
}
