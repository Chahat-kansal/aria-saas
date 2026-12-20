/**
 * PARITY-FEAT-1 P3 — browser helpers for the file library. No server imports.
 */
export interface LibraryFileView {
  id: string
  original_name: string
  mime_type: string
  size_bytes: number
  purpose: string
  conversation_id: string | null
  goal_id: string | null
  created_at: string
}

export function formatBytes(n: number): string {
  const b = Number(n) || 0
  if (b < 1024) return b + ' B'
  if (b < 1024 * 1024) return (b / 1024).toFixed(0) + ' KB'
  return (b / (1024 * 1024)).toFixed(1) + ' MB'
}

export function fileIcon(mime: string, name = ''): string {
  if (mime.startsWith('image/')) return '🖼'
  if (mime === 'application/pdf' || /\.pdf$/i.test(name)) return '📄'
  if (/sheet|excel|csv/.test(mime) || /\.(csv|xlsx?)$/i.test(name)) return '📊'
  return '📎'
}

/** The 60-second signed URL for a library file (owner-checked server-side). */
export async function signedUrlFor(id: string, download = false): Promise<{ url: string; name: string; mime_type: string }> {
  const r = await fetch('/api/aria/files/' + encodeURIComponent(id) + (download ? '?download=1' : ''))
  const j = await r.json().catch(() => ({})) as { url?: string; name?: string; mime_type?: string; error?: string }
  if (!r.ok || !j.url) throw new Error(j.error ?? 'That file could not be opened.')
  return { url: j.url, name: j.name ?? 'file', mime_type: j.mime_type ?? 'application/octet-stream' }
}

/**
 * RE-ATTACH: turn a library file back into a File the Ask composer can send with the next question.
 * It travels the same multipart path as a freshly picked file (and the server dedupes it by its
 * fingerprint, so it is not stored twice).
 */
export async function libraryFileAsFile(id: string, fetchImpl: typeof fetch = fetch): Promise<File> {
  const s = await signedUrlFor(id)
  const r = await fetchImpl(s.url)
  if (!r.ok) throw new Error('That file could not be downloaded to attach.')
  const blob = await r.blob()
  return new File([blob], s.name, { type: s.mime_type || blob.type })
}
