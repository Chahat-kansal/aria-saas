'use client'
/** M276 — "I can't come in today". It is made in one go, read and changed here, and only then sent, to one person. */
import { useCallback, useEffect, useState } from 'react'
import { BORDER, INK, SUBTEXT } from '@/app/owner/theme'
import { saveFetch } from '@/lib/api/save-fetch'
import { runRead } from '@/lib/query/client'
import { newId } from '@/lib/staff/offline-clock'

interface Person { id: string; name: string; position: string | null; app: boolean; may_text: string }
interface Made { body: string; people: Person[] }
const btn: React.CSSProperties = { minHeight: 48, padding: '0 18px', borderRadius: 999, border: '1px solid ' + BORDER, background: '#fff', color: INK, fontFamily: 'inherit', fontSize: 15, fontWeight: 600, cursor: 'pointer' }
const field: React.CSSProperties = { display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 6, minHeight: 48, padding: '10px 12px', borderRadius: 12, border: '1px solid #8a8a8a', background: '#fff', color: INK, fontFamily: 'inherit', fontSize: 16, lineHeight: 1.5 }

export default function SickDay({ businessId }: { businessId: string }) {
  const [d, setD] = useState<Made | null>(null), [bad, setBad] = useState<string | null>(null), [to, setTo] = useState(''), [body, setBody] = useState(''), [id] = useState(newId), [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null), [sent, setSent] = useState<string | null>(null)
  const load = useCallback(async () => {
    setBad(null)
    try { const j = await runRead<Made>('/api/owner/hand-over?business_id=' + businessId, { what: 'the hand-over', timeoutMs: 30_000 }); setD(j); setBody(j.body) } catch (e) { setBad((e as Error).message) }
  }, [businessId])
  useEffect(() => { void load() }, [load])
  const person = d?.people.find(p => p.id === to) ?? null, whole = person ? `${body.trim()}\n\n${person.may_text}` : ''
  const send = async () => {
    if (!person) return
    setBusy(true); setSaid(null)
    try {
      const r = await saveFetch('/api/owner/hand-over', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, id, to, body: body.trim(), may: person.may_text }) }), j = await r.json().catch(() => ({})) as { error?: string; buzzed?: boolean }
      if (r.ok) setSent(`Sent to ${person.name}. It is in their staff app, under Inbox.${j.buzzed ? '' : ' Their phone may not have buzzed, so let them know.'}`); else setSaid(j.error ?? 'It was not sent. Please try again.')
    } catch { setSaid('No connection. It was not sent.') }
    setBusy(false)
  }
  const share = async () => {
    setSaid(null)
    try { if (navigator.share) { await navigator.share({ text: whole }); return } await navigator.clipboard.writeText(whole); setSaid('Copied. Paste it into a message to them.') } catch (e) { if ((e as Error).name !== 'AbortError') setSaid('It could not be copied. Select the words above and copy them.') }
  }
  return (
    <main style={{ padding: '20px 20px 40px', maxWidth: 640, color: INK, fontSize: 16, lineHeight: 1.5 }}>
      <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, color: INK }}>Hand the shop over for today</h1>
      <p style={{ margin: '6px 0 0', color: SUBTEXT }}>Nothing is sent until you press Send. It does not say why you are away, and it has no pay or bank details in it.</p>
      {bad && <div role="alert"><p>{bad}</p><button type="button" style={btn} onClick={() => void load()}>Try again</button></div>}
      {!d && !bad && <p role="status" style={{ color: SUBTEXT }}>Putting it together…</p>}
      {d && sent && <p role="status" style={{ fontWeight: 600, marginTop: 18 }}>{sent}</p>}
      {d && !sent && <>
        <label style={{ display: 'block', marginTop: 18, fontWeight: 600 }}>Who looks after it?
          <select value={to} onChange={e => { setTo(e.target.value); setSaid(null) }} style={field}><option value="">Choose a person</option>{d.people.map(p => <option key={p.id} value={p.id}>{p.name}{p.position ? `, ${p.position}` : ''}{p.app ? '' : ' (no staff app)'}</option>)}</select>
        </label>
        {d.people.length === 0 && <p>There is nobody on your team in Aria yet.</p>}
        <label style={{ display: 'block', marginTop: 18, fontWeight: 600 }}>What they get. Change anything you like.
          <textarea value={body} onChange={e => setBody(e.target.value)} rows={Math.min(34, body.split('\n').length + 2)} style={{ ...field, fontWeight: 400, resize: 'vertical' }} />
        </label>
        {person && <div style={{ marginTop: 12, padding: '12px 14px', borderRadius: 12, border: '1px solid ' + BORDER, background: '#fff', whiteSpace: 'pre-wrap' }}>{person.may_text}</div>}
        {person && <p style={{ color: SUBTEXT, margin: '6px 0 0' }}>This part comes from what you allowed before, on the Permissions page. It cannot be changed here.</p>}
        {said && <p role="alert" style={{ fontWeight: 600 }}>{said}</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 16 }}>
          {(!person || person.app) && <button type="button" disabled={!person || busy || !body.trim()} onClick={() => void send()} style={{ ...btn, background: INK, color: '#fff', borderColor: INK, opacity: !person || busy ? 0.5 : 1 }}>{busy ? 'Sending…' : person ? `Send to ${person.name.split(' ')[0]}` : 'Send'}</button>}
          <button type="button" disabled={!person} onClick={() => void share()} style={{ ...btn, opacity: person ? 1 : 0.5 }}>Share or copy it</button>
        </div>
      </>}
    </main>
  )
}
