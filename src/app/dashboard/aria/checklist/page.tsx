'use client'
import Link from 'next/link'
import { useRef, useState } from 'react'
import { CatchInput } from '@/components/catch'
import { saveFetch } from '@/lib/api/save-fetch'
import { readChecklist } from '@/lib/aria/skills/checklist-read'
import { WHEN_WORDS, type ListWhen } from '@/lib/staff/job-lists'

/** S2-2 — the list on the wall becomes steps: paste it or photograph it, check it, then give it to Aria, to staff, or to both. */
const ink = 'var(--text-primary, #E8EDE7)', soft = 'var(--text-secondary, #A8B5A8)', line = '1px solid var(--divider, rgba(232,237,231,.2))'
const btn: React.CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 12, fontSize: 15, fontWeight: 600, border: line, background: 'transparent', color: ink, cursor: 'pointer' }, go: React.CSSProperties = { ...btn, background: '#2D5240', borderColor: '#2D5240', color: '#fff' }
const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: 16, lineHeight: 1.45, padding: '10px 12px', borderRadius: 10, border: line, background: 'transparent', color: 'inherit' }

export default function Page() {
  const [raw, setRaw] = useState(''), [name, setName] = useState(''), [steps, setSteps] = useState<string | null>(null), [when, setWhen] = useState<ListWhen | ''>(''), [busy, setBusy] = useState<string | null>(null), [note, setNote] = useState<{ bad: boolean; says: string } | null>(null), photo = useRef<HTMLInputElement>(null)
  const show = (l: { name: string | null; steps: string[] }) => { if (!l.steps.length) { setNote({ bad: true, says: 'No steps were found. Put each one on its own line.' }); return } setNote(null); setName(l.name ?? ''); setSteps(l.steps.join('\n')) }
  const send = async (what: string, f: () => Promise<Response>, done: (j: Record<string, unknown>) => void) => {
    setBusy(what); setNote(null)
    const r = await f().catch(() => null), j = await r?.json().catch(() => null) as Record<string, unknown> | null
    if (r?.ok && j) done(j); else setNote({ bad: true, says: typeof j?.error === 'string' ? j.error : 'No connection. Nothing was saved.' })
    setBusy(null)
  }
  const read = (file: File | undefined) => { if (!file) return; const f = new FormData(); f.set('file', file); void send('photo', () => saveFetch('/api/aria/checklist', { method: 'POST', inline: true, body: f }), j => show(j as never)) }
  const save = (to: 'aria' | 'staff') => void send(to, () => saveFetch('/api/aria/checklist', { method: 'PUT', inline: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, steps: (steps ?? '').split('\n'), to, when: when || null }) }), j => setNote({ bad: false, says: to === 'aria' ? `Saved. Type /${String(j.slash)} in Ask Aria and she follows these steps.` : 'Saved. It shows on their next shift in the staff app.' }))
  const list = (steps ?? '').split('\n').filter(s => s.trim()).length
  return (
    <main className="p-6 m-pad" style={{ maxWidth: 680, color: ink }}>
      <h1 style={{ margin: '0 0 4px', fontSize: 24, fontWeight: 500 }}>Use a checklist you already have</h1>
      <p style={{ margin: '0 0 20px', fontSize: 15, lineHeight: 1.5, color: soft }}>Paste it or take a photo. You check the steps before anything is saved. <Link href="/dashboard/aria/toolkit" style={{ color: 'inherit' }}>Aria’s toolkit</Link></p>
      {steps === null ? <>
        <label htmlFor="cl-raw" style={{ display: 'block', fontSize: 15, fontWeight: 600, marginBottom: 6 }}>The list</label>
        <textarea id="cl-raw" rows={8} value={raw} maxLength={8000} onChange={e => setRaw(e.target.value)} placeholder={'Closing list\n- Count the till\n- Wipe the machine\n- Lock the back door'} style={field} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          <button style={{ ...go, opacity: raw.trim() ? 1 : .5 }} disabled={!raw.trim() || !!busy} onClick={() => show(readChecklist(raw))}>Turn it into steps</button>
          <button style={btn} disabled={!!busy} onClick={() => photo.current?.click()}>{busy === 'photo' ? 'Reading the photo…' : 'Use a photo'}</button>
          <CatchInput ref={photo} label="Photo of a checklist" busy={busy === 'photo'} accept="image/jpeg,image/png,image/webp" aria-label="Photo of a checklist" hidden onChange={e => { read(e.target.files?.[0]); e.target.value = '' }} />
        </div>
        <p style={{ margin: '10px 0 0', fontSize: 14, lineHeight: 1.5, color: soft }}>Reading a photo uses a little of today’s AI limit. Pasting is free.</p>
      </> : <>
        <label htmlFor="cl-name" style={{ display: 'block', fontSize: 15, fontWeight: 600, marginBottom: 6 }}>Name</label>
        <input id="cl-name" value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="Closing list" style={field} />
        <label htmlFor="cl-steps" style={{ display: 'block', fontSize: 15, fontWeight: 600, margin: '16px 0 6px' }}>{list} {list === 1 ? 'step' : 'steps'}, one on each line</label>
        <textarea id="cl-steps" rows={Math.min(16, Math.max(6, list + 1))} value={steps} onChange={e => setSteps(e.target.value)} style={field} />
        <section aria-label="For Aria" style={{ marginTop: 24, paddingTop: 16, borderTop: line }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>For Aria</h2>
          <p style={{ margin: '4px 0 12px', fontSize: 15, lineHeight: 1.5, color: soft }}>She goes through the steps when you ask. Anything that sends, spends or changes stock still comes to you first.</p>
          <button style={go} disabled={!!busy || !name.trim() || !list} onClick={() => save('aria')}>{busy === 'aria' ? 'Saving…' : 'Save for Aria'}</button>
        </section>
        <section aria-label="For staff" style={{ marginTop: 24, paddingTop: 16, borderTop: line }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>For staff</h2>
          <p style={{ margin: '4px 0 12px', fontSize: 15, lineHeight: 1.5, color: soft }}>They tick it off in the staff app.</p>
          <label htmlFor="cl-when" style={{ display: 'block', fontSize: 15, marginBottom: 6 }}>Whose list is it?</label>
          <select id="cl-when" value={when} onChange={e => setWhen(e.target.value as ListWhen)} style={{ ...field, minHeight: 44 }}><option value="" style={{ color: '#111' }}>Choose</option>{(Object.keys(WHEN_WORDS) as ListWhen[]).map(w => <option key={w} value={w} style={{ color: '#111' }}>{WHEN_WORDS[w]}</option>)}</select>
          <button style={{ ...btn, marginTop: 12, opacity: when ? 1 : .5 }} disabled={!!busy || !name.trim() || !list || !when} onClick={() => save('staff')}>{busy === 'staff' ? 'Saving…' : 'Give it to staff'}</button>
        </section>
        <button style={{ ...btn, marginTop: 24 }} disabled={!!busy} onClick={() => { setSteps(null); setNote(null) }}>Start again</button>
      </>}
      {note && <p role={note.bad ? 'alert' : 'status'} style={{ margin: '16px 0 0', fontSize: 15, lineHeight: 1.5 }}>{note.says}</p>}
    </main>
  )
}
