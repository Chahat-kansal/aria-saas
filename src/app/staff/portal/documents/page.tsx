'use client'
import { useCallback, useEffect, useState } from 'react'
import CatchInput from '@/components/catch/CatchInput'
import { Btn, Card, dayWords, FIELD, Label, Note, PageTop, send, Sheet, T } from '@/components/staff-app/ui'

interface Doc { id: string; name: string; type_label: string; expiry: string | null; state: 'expired' | 'soon' | 'ok' | 'none'; words: string; has_file: boolean; checked: boolean; source: 'brought' | 'aria' }

// TEAM-1 — a person's own certificates. Expiry shows here, on their home page, and to the owner.
export default function StaffDocumentsPage() {
  const [docs, setDocs] = useState<Doc[]>([]), [types, setTypes] = useState<Record<string, string>>({}), [state, setState] = useState<'loading' | 'ok' | 'failed'>('loading'), [open, setOpen] = useState(false)
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/staff/portal/documents')
      if (!r.ok) throw new Error()
      const j = await r.json() as { documents: Doc[]; types: Record<string, string> }
      setDocs(j.documents); setTypes(j.types); setState('ok')
    } catch { setState('failed') }
  }, [])
  useEffect(() => { void load() }, [load])
  const close = useCallback(() => setOpen(false), [])
  return (
    <div>
      <PageTop title="Certificates" sub="You and your manager see these, and both get a reminder here before one runs out." />
      {state === 'failed' && <Note>These could not be loaded. Check your signal and open the page again.</Note>}
      {state === 'loading' && <div aria-busy="true" className="animate-pulse" style={{ height: 120, borderRadius: 18, background: 'rgba(45,82,64,.08)' }} />}
      {state === 'ok' && !docs.length && <Card><p style={{ margin: 0, fontSize: 15.5, color: T.ink }}>None added yet.</p><p style={{ margin: '4px 0 0', fontSize: 14.5, color: T.muted }}>Start with the ones you need for your job, like RSA or food safety.</p></Card>}
      <div style={{ display: 'grid', gap: 12 }}>
        {docs.map(d => (
          <Card key={d.id} accent={d.state === 'expired' ? T.red : d.state === 'soon' ? '#d79a3f' : T.sage}>
            <b style={{ fontSize: 16, color: T.ink }}>{d.name}</b>
            <p style={{ margin: '3px 0 0', fontSize: 14.5, color: d.state === 'expired' ? T.red : d.state === 'soon' ? T.amber : T.muted }}>{d.words}{d.expiry ? `, ${dayWords(d.expiry, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</p>
            <p style={{ margin: '3px 0 0', fontSize: 14, color: T.muted }}>{d.source === 'aria' ? 'Earned in Aria training' : d.checked ? 'Checked by your manager' : 'Not checked by your manager yet'}{d.has_file && <>. <a href={`/api/staff/documents/file?id=${d.id}`} target="_blank" rel="noreferrer" style={{ color: T.deep, padding: '12px 4px' }}>Open</a></>}</p>
          </Card>
        ))}
      </div>
      {state === 'ok' && <Btn style={{ width: '100%', marginTop: 16 }} onClick={() => setOpen(true)}>Add a certificate</Btn>}
      {open && <AddSheet types={types} onClose={close} onDone={() => { setOpen(false); void load() }} />}
    </div>
  )
}

function AddSheet({ types, onClose, onDone }: { types: Record<string, string>; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState('rsa'), [name, setName] = useState(''), [expiry, setExpiry] = useState(''), [file, setFile] = useState<File | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const save = async () => {
    const f = new FormData()
    f.set('document_type', type); if (name.trim()) f.set('document_name', name.trim()); if (expiry) f.set('expiry_date', expiry); if (file) f.set('file', file)
    setBusy(true); setErr('')
    const r = await send('/api/staff/portal/documents', 'POST', f)
    setBusy(false)
    if (r.ok) onDone(); else setErr(r.error)
  }
  return (
    <Sheet title="Add a certificate" onClose={onClose}>
      <Label text="What is it?"><select value={type} onChange={e => setType(e.target.value)} style={FIELD}>{Object.entries(types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Label>
      {type === 'other' && <Label text="Name"><input value={name} onChange={e => setName(e.target.value)} maxLength={120} style={FIELD} /></Label>}
      <Label text="Expiry date (leave empty if it has none)"><input type="date" value={expiry} onChange={e => setExpiry(e.target.value)} style={FIELD} /></Label>
      <Label text="Photo or PDF (optional, up to 4 MB)"><CatchInput label="Certificate" padText="Add a photo or PDF" accept="image/jpeg,image/png,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} /></Label>
      <p style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.45 }}>Only you and your manager can open the file.</p>
      <Btn style={{ width: '100%', marginTop: 6 }} disabled={type === 'other' && !name.trim()} busy={busy} onClick={() => void save()}>Save</Btn>
      {err && <Note>{err}</Note>}
    </Sheet>
  )
}
