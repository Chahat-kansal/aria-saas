'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { formatBytes, fileIcon, signedUrlFor, type LibraryFileView } from '@/lib/aria/files/client'

/**
 * PARITY-FEAT-1 P3 (E1–E5) — "Your files": everything attached in Ask Aria, in one place.
 * Open or download (60-second private links), ask Aria about a file in a new chat, or remove it from
 * the library (asks first; removal hides it — nothing is erased). Files from private chats are not
 * listed: they go when the chat goes.
 */
export default function AriaFilesPage() {
  const [files, setFiles] = useState<LibraryFileView[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [q, setQ] = useState('')

  const load = () => {
    setErr(null)
    fetch('/api/aria/files')
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? 'Your files could not be read.'); return j })
      .then(j => setFiles((j.files ?? []) as LibraryFileView[]))
      .catch(e => { setErr((e as Error).message); setFiles(null) })
  }
  useEffect(load, [])

  const open = async (f: LibraryFileView, download: boolean) => {
    setBusy(f.id); setNote(null)
    try {
      const s = await signedUrlFor(f.id, download)
      window.open(s.url, '_blank', 'noopener')
    } catch (e) { setNote((e as Error).message) } finally { setBusy(null) }
  }
  const remove = async (f: LibraryFileView) => {
    if (!confirm(`Remove “${f.original_name}” from your files? Aria won’t offer it again. Chats that used it keep their answers.`)) return
    setBusy(f.id); setNote(null)
    try {
      const r = await fetch('/api/aria/files/' + encodeURIComponent(f.id) + '?confirm=1', { method: 'DELETE' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'The file was not removed.')
      setFiles(prev => (prev ?? []).filter(x => x.id !== f.id))
      setNote('Removed from your files.')
    } catch (e) { setNote((e as Error).message) } finally { setBusy(null) }
  }

  const shown = (files ?? []).filter(f => !q.trim() || f.original_name.toLowerCase().includes(q.trim().toLowerCase()))
  const btn: React.CSSProperties = { fontSize: 12, padding: '7px 12px', borderRadius: 8, border: '1px solid var(--divider, rgba(232,237,231,0.12))', color: 'var(--text-secondary, #A8B5A8)', background: 'transparent', cursor: 'pointer', whiteSpace: 'nowrap' }

  return (
    <div className="p-6 m-pad max-w-4xl space-y-5" style={{ color: 'var(--text-primary, #E8EDE7)' }}>
      <header>
        <h1 className="text-2xl font-medium">Your files</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
          Everything you&apos;ve attached in Ask Aria — invoices, rosters, photos, spreadsheets. Kept privately for your business.
          Attach one to a new chat any time. Files from private chats aren&apos;t kept here.
        </p>
        <div className="flex gap-3 mt-2 m-wrap text-xs">
          <Link href="/dashboard/ask-aria" style={{ color: '#7FB897' }}>← Ask Aria</Link>
          <Link href="/dashboard/aria/memory" style={{ color: '#7FB897' }}>What Aria remembers</Link>
        </div>
      </header>

      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search your files" aria-label="Search your files"
        className="w-full text-sm rounded-lg px-3 py-2 bg-transparent"
        style={{ border: '1px solid var(--divider, rgba(232,237,231,0.12))', color: 'var(--text-primary, #E8EDE7)', outline: 'none' }} />

      {note && <p role="status" className="text-xs" style={{ color: 'var(--text-secondary)' }}>{note}</p>}
      {err && (
        <div role="alert" className="rounded-xl p-4 text-sm flex gap-3 items-center m-wrap" style={{ background: 'rgba(248,113,113,0.06)', border: '1px solid rgba(248,113,113,0.3)' }}>
          <span style={{ flex: 1, minWidth: 180 }}>{err}</span>
          <button onClick={load} style={{ ...btn, background: '#2D5240', color: '#9AD0B2' }}>Retry</button>
        </div>
      )}
      {!files && !err && <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</p>}
      {files && shown.length === 0 && (
        <div className="rounded-xl p-8 text-center text-sm" style={{ background: 'var(--bg-elevated, #1A2620)', color: 'var(--text-secondary, #A8B5A8)' }}>
          {files.length === 0 ? 'No files yet. Attach one with 📎 in Ask Aria and it will be kept here.' : 'No files match that search.'}
        </div>
      )}

      <ul className="space-y-2" style={{ listStyle: 'none', padding: 0 }}>
        {shown.map(f => (
          <li key={f.id} className="rounded-xl p-3" style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
            <div className="flex items-center gap-3 m-wrap">
              <span aria-hidden style={{ fontSize: 20 }}>{fileIcon(f.mime_type, f.original_name)}</span>
              <div style={{ flex: 1, minWidth: 160 }}>
                <div className="text-sm" style={{ overflowWrap: 'anywhere' }}>{f.original_name}</div>
                <div className="text-xs" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
                  {formatBytes(f.size_bytes)} · {new Date(f.created_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}
                  {f.conversation_id && <> · <Link href={'/dashboard/ask-aria?c=' + encodeURIComponent(f.conversation_id)} style={{ color: '#7FB897' }}>from a chat</Link></>}
                </div>
              </div>
              <div className="flex gap-2 m-wrap">
                <Link href={'/dashboard/ask-aria?attach=' + encodeURIComponent(f.id)} style={{ ...btn, color: '#7FB897', textDecoration: 'none' }}>Ask about it</Link>
                <button style={btn} disabled={busy === f.id} onClick={() => void open(f, false)}>Open</button>
                <button style={btn} disabled={busy === f.id} onClick={() => void open(f, true)}>Download</button>
                <button style={btn} disabled={busy === f.id} onClick={() => void remove(f)}>Remove</button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
