'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { fileIcon, formatBytes, libraryFileAsFile, type LibraryFileView } from '@/lib/aria/files/client'

/**
 * PARITY-FEAT-1 P3 (E3) — re-attach a library file to the question being written. The file is
 * fetched through its 60-second private link and handed to the composer as an ordinary File, so it
 * travels exactly like a freshly picked one (five-file cap, the same "not attached" notes).
 */
export default function FileLibraryPicker({ onPick, goalId }: { onPick: (f: File) => void; goalId?: string | null }) {
  const [files, setFiles] = useState<LibraryFileView[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/aria/files' + (goalId ? '?goal_id=' + encodeURIComponent(goalId) : ''))
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? 'Your files could not be read.'); return j })
      .then(j => setFiles((j.files ?? []) as LibraryFileView[]))
      .catch(e => setErr((e as Error).message))
  }, [goalId])

  const pick = async (f: LibraryFileView) => {
    setBusy(f.id); setErr(null)
    try { onPick(await libraryFileAsFile(f.id)) } catch (e) { setErr((e as Error).message) } finally { setBusy(null) }
  }

  return (
    <div className="ax-lib">
      {err && <div className="ax-lib-err" role="alert">{err}</div>}
      {!files && !err && <div className="ax-lib-empty">Loading…</div>}
      {files && files.length === 0 && <div className="ax-lib-empty">No files yet — anything you attach with 📎 is kept here.</div>}
      {files && files.map(f => (
        <button key={f.id} type="button" className="ax-lib-row" disabled={busy !== null} onClick={() => void pick(f)}>
          <span aria-hidden>{fileIcon(f.mime_type, f.original_name)}</span>
          <span className="ax-lib-name">{f.original_name}</span>
          <span className="ax-lib-meta">{busy === f.id ? 'Attaching…' : formatBytes(f.size_bytes)}</span>
        </button>
      ))}
      <Link href="/dashboard/aria/files" className="ax-lib-all">Manage your files →</Link>
    </div>
  )
}
