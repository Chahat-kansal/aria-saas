'use client'
/** TEAM-2 — Ask about me. Answers come from this person's own records; nothing typed here is kept. */
import { useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import type { Answer } from '@/lib/staff/ask-me'
import type { HowTo } from '@/lib/staff/how-to'
import { Btn, Card, FIELD, fs, Label, PageTop, send, T } from '@/components/staff-app/ui'

type Reply = Answer & Partial<HowTo>
const TRY = ['What do I do at close?', 'When do I work next?', 'What have I earned this week?', 'What am I paid on Sunday?', 'How much leave do I have?', 'Who am I on with?', 'When is pay day?']
/** One tap: the question goes to the managers in the app and onto the owner's Handbook page. */
function AskManager({ q }: { q: string }) {
  const [state, setState] = useState<'' | 'busy' | 'sent'>(''), [err, setErr] = useState('')
  const go = async () => { setState('busy'); setErr(''); const r = await send('/api/staff/portal/ask', 'POST', { question: q, ask_manager: true }); if (r.ok) setState('sent'); else { setState(''); setErr(r.error) } }
  return <div style={{ marginTop: 10 }} aria-live="polite">{state === 'sent' ? <p style={{ margin: 0, fontSize: fs(15), color: T.ink }}>Sent, with your name. They can answer you in Team chat.</p> : <Btn busy={state === 'busy'} onClick={() => void go()}>Ask a manager</Btn>}{err && <p style={{ margin: '6px 0 0', fontSize: fs(14.5), color: T.red }}>{err}</p>}</div>
}
export default function AskPage() {
  const [q, setQ] = useState(''), [log, setLog] = useState<Array<{ q: string; a: Reply }>>([]), [busy, setBusy] = useState(false), box = useRef<HTMLInputElement>(null)
  const ask = async (question: string) => {
    if (busy || question.trim().length < 2) return
    setBusy(true); setQ('')
    const r = await send('/api/staff/portal/ask', 'POST', { question: question.trim() }, 40_000)
    setLog(l => [{ q: question.trim(), a: r.ok ? r.data as unknown as Reply : { text: r.error, link: null } }, ...l].slice(0, 12)); setBusy(false); box.current?.focus()
  }
  return (
    <div>
      <PageTop title="Ask about me" sub="Your shifts, hours, pay and leave, and how things are done here. Nobody at work sees what you ask unless you send it to a manager." />
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); void ask(q) }} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 10 }}>
        <div style={{ flex: '1 1 12rem', marginTop: -14 }}><Label text="Your question"><input ref={box} value={q} onChange={e => setQ(e.target.value.slice(0, 200))} placeholder="What am I paid on Sunday?" autoComplete="off" style={FIELD} /></Label></div>
        <Btn type="submit" disabled={busy || q.trim().length < 2}>Ask</Btn>
      </form>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '14px 0' }}>{TRY.map(t => <Btn key={t} kind="soft" disabled={busy} style={{ minHeight: 44, fontSize: fs(14.5), fontWeight: 500 }} onClick={() => void ask(t)}>{t}</Btn>)}</div>
      <div aria-live="polite">
        {busy && <p style={{ fontSize: fs(15), color: T.muted }}>Looking…</p>}
        {log.map((x, i) => <Card key={log.length - i} style={{ marginBottom: 10 }}><div style={{ fontSize: fs(14), color: T.muted }}>{x.q}</div><p style={{ margin: '4px 0 0', fontSize: fs(16), lineHeight: 1.5, color: T.ink }}>{x.a.text}</p>{!!x.a.steps?.length && <ul data-testid="how-to-lines" style={{ margin: '8px 0 0', paddingInlineStart: 20, listStyle: 'disc', fontSize: fs(16), lineHeight: 1.55, color: T.ink, overflowWrap: 'anywhere' }}>{x.a.steps.map((l, n) => <li key={n}>{l}</li>)}</ul>}{x.a.from && <p style={{ margin: '8px 0 0', fontSize: fs(14), color: T.muted }}>{x.a.from.kind}: {x.a.from.title}</p>}{x.a.link && <Link href={x.a.link.href} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: fs(14.5), fontWeight: 600, color: T.deep }}>{x.a.link.label} ›</Link>}{x.a.ask && <AskManager q={x.q} />}</Card>)}
      </div>
    </div>
  )
}
