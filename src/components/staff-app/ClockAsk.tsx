'use client'
/** TEAM-2 — at the clock: the venue's yes or no questions, and a rule with a way through. Shared by the phone and the wall tablet. */
import { useState } from 'react'
import type { Answers, ClockQuestion } from '@/lib/staff/clock-rules'
import { Btn, FIELD, Group, Label, T } from './ui'
import { useWords } from './words'

export function AskQuestions({ list, label, busy, onDone, big }: { list: ClockQuestion[]; label: string; busy?: boolean; onDone: (a: Answers) => void; big?: boolean }) {
  const { w } = useWords(), [a, setA] = useState<Answers>({}), h = big ? 64 : 48
  return (
    <>
      {list.map(q => (
        <Group key={q.id} text={q.text}>
          <div style={{ display: 'flex', gap: 10 }}>{(['yes', 'no'] as const).map(v => <button type="button" key={v} aria-pressed={a[q.id] === v} onClick={() => setA(x => ({ ...x, [q.id]: v }))} style={{ flex: 1, minHeight: h, borderRadius: 13, fontSize: big ? 20 : 16, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', background: a[q.id] === v ? T.deep : '#fff', color: a[q.id] === v ? '#fff' : T.ink, border: '1px solid ' + (a[q.id] === v ? T.deep : T.rim) }}>{w(v === 'yes' ? 'Yes' : 'No')}</button>)}</div>
        </Group>
      ))}
      <Btn style={{ width: '100%', marginTop: 18, minHeight: big ? 72 : 48, fontSize: big ? 20 : 15 }} busy={busy} disabled={list.some(q => !a[q.id])} onClick={() => onDone(a)}>{label}</Btn>
      <p style={{ fontSize: 14, color: T.muted, lineHeight: 1.45, margin: '10px 0 0' }}>{w('Your manager sees your answers. If you are unwell or hurt, tell them in person.')}</p>
    </>
  )
}

export function StopNote({ says, go, busy, onGo, onWait, big }: { says: string; go: string; busy?: boolean; onGo: (why: string) => void; onWait: () => void; big?: boolean }) {
  const { w, known } = useWords(), [why, setWhy] = useState(''), tall = { width: '100%', marginTop: 10, ...(big ? { minHeight: 64, fontSize: 18 } : {}) }
  return (
    <div role="alert" style={{ marginTop: 12, padding: 14, borderRadius: 14, background: T.amberTint, color: T.ink }}>
      <p style={{ margin: 0, fontSize: big ? 18 : 15.5, lineHeight: 1.5 }}>{known(says)}</p>
      <Btn kind="plain" style={tall} disabled={busy} onClick={onWait}>{w('OK, I will wait')}</Btn>
      <Label text={w('Working now? Say why, and it is recorded as worked.')}><input value={why} onChange={e => setWhy(e.target.value.slice(0, 200))} style={{ ...FIELD, ...(big ? { minHeight: 60, fontSize: 18 } : {}) }} /></Label>
      <Btn style={tall} busy={busy} disabled={why.trim().length < 3} onClick={() => onGo(why.trim())}>{known(go)}</Btn>
    </div>
  )
}
