'use client'
/** M180c — draft a social post. It goes to the manager's list and nowhere else. */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import CatchInput from '@/components/catch/CatchInput'
import { smallPhoto } from '@/components/staff-app/small-jpeg'
import { Btn, Card, dayOf, Failed, FIELD, fs, Group, Label, Note, PageTop, send, Skeleton, T, Title, useLoad } from '@/components/staff-app/ui'
import type { MyDraft } from '@/lib/social/staff-draft'

const API = '/api/staff/portal/posts', STATE: Record<MyDraft['state'], string> = { waiting: 'Waiting for your manager', approved: 'Approved', posted: 'Posted', not_used: 'Not used' }
const pick = (on: boolean): React.CSSProperties => ({ minHeight: 48, flex: 1, borderRadius: 12, fontSize: fs(15), fontFamily: 'inherit', cursor: 'pointer', background: on ? T.deep : '#fff', color: on ? '#fff' : T.ink, border: '1px solid ' + (on ? T.deep : T.rim) })

export default function PostsPage() {
  const { state, data, reload } = useLoad<{ drafts: MyDraft[]; items: Array<{ id: string; name: string }> }>(API)
  const [sent, setSent] = useState(0), [platform, setPlatform] = useState('instagram'), [caption, setCaption] = useState(''), [item, setItem] = useState(''), [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [said, setSaid] = useState('')
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url) }, [photo])
  const choose = async (file: File | undefined) => { if (!file) return; setErr(''); const blob = await smallPhoto(file, 1440, 0.82); if (blob) setPhoto({ blob, url: URL.createObjectURL(blob) }); else setErr('That photo could not be opened. Try another one.') }
  const suggest = async () => {
    setBusy('words'); setErr(''); setSaid('')
    const r = await send('/api/social/caption', 'POST', { product_id: item, as: 'staff' }); setBusy('')
    if (r.ok) setCaption(String(r.data.caption ?? '')); else setErr(r.error)
  }
  const give = async () => {
    if (!photo) return
    setBusy('send'); setErr(''); setSaid('')
    const f = new FormData(); f.set('platform', platform); f.set('caption', caption); f.set('file', photo.blob, 'post.jpg')
    const r = await send(API, 'POST', f)
    if (r.ok) { setSent(n => n + 1); setPhoto(null); setCaption(''); setItem(''); setSaid('Sent to your manager. Nothing is posted until they approve it.'); await reload() } else setErr(r.error)
    setBusy('')
  }
  return (
    <div>
      <Link href="/staff/portal/messages" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, marginTop: -10, color: T.deep, fontSize: fs(15), fontWeight: 600, textDecoration: 'none' }}>‹ Inbox</Link>
      <PageTop title="Draft a post" sub="Your manager reads it first. They can change it, post it or leave it." />
      {said && <div style={{ marginBottom: 12 }}><Note tone="good">{said}</Note></div>}
      <Card>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo && <img src={photo.url} alt="Your photo" style={{ width: '100%', maxHeight: 320, objectFit: 'cover', borderRadius: 12, display: 'block', marginBottom: 12 }} />}
        <CatchInput key={sent} accept="image/*" label="Photo" padText={photo ? 'Change the photo' : 'Add a photo'} onChange={e => void choose(e.target.files?.[0])} />
        <p style={{ margin: '8px 0 0', fontSize: fs(14), color: T.muted, lineHeight: 1.45 }}>If people are in it, ask them first.</p>
        {!!data?.items.length && <><Label text="What is it about? (optional)"><select value={item} onChange={e => setItem(e.target.value)} style={FIELD}><option value="">Choose an item</option>{data.items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Label>
          {item && <Btn kind="soft" style={{ width: '100%', marginTop: 10 }} busy={busy === 'words'} onClick={() => void suggest()}>{caption.trim() ? 'Suggest other words' : 'Suggest some words'}</Btn>}</>}
        <Label text="The words"><textarea rows={5} maxLength={2000} value={caption} onChange={e => setCaption(e.target.value)} style={{ ...FIELD, resize: 'vertical' }} /></Label>
        <Group text="Where is it for?"><div style={{ display: 'flex', gap: 8 }}>{(['instagram', 'facebook'] as const).map(p => <button type="button" key={p} aria-pressed={platform === p} onClick={() => setPlatform(p)} style={pick(platform === p)}>{p === 'instagram' ? 'Instagram' : 'Facebook'}</button>)}</div></Group>
        <Btn style={{ width: '100%', marginTop: 16 }} disabled={!photo || !caption.trim()} busy={busy === 'send'} onClick={() => void give()}>Send to my manager</Btn>
        {err && <Note>{err}</Note>}
      </Card>
      {state === 'failed' && !data && <div style={{ marginTop: 12 }}><Failed what="Your drafts" onTry={() => void reload()} /></div>}
      {state === 'loading' && !data && <Skeleton blocks={[72]} />}
      {!!data?.drafts.length && <><Title>What you drafted</Title><Card>{data.drafts.map((d, i) => <div key={d.id} data-my-draft={d.state} style={{ display: 'flex', gap: 12, paddingTop: i ? 12 : 0, marginTop: i ? 12 : 0, borderTop: i ? '1px solid ' + T.line : 'none' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {d.image_url && <img src={d.image_url} alt="" onError={e => { e.currentTarget.style.display = 'none' }} style={{ width: 56, height: 56, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />}
        <p style={{ flex: 1, minWidth: 0, margin: 0, fontSize: fs(15), color: T.ink, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{d.caption.length > 120 ? d.caption.slice(0, 117) + '…' : d.caption}<span style={{ display: 'block', fontSize: fs(14), color: T.muted }}>{STATE[d.state]} · {d.platform}, {dayOf(d.at)}</span></p>
      </div>)}</Card></>}
    </div>
  )
}
