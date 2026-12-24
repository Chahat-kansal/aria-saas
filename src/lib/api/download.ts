/**
 * M23 — a file the owner asked for (a CSV, a PDF). Not kept and not shared, unlike a read, and never sent twice. The
 * answer is the file, or the sentence to show.
 */
export async function downloadFile(url: string): Promise<{ blob: Blob } | { error: string }> {
  try {
    const r = await fetch(url)
    if (r.ok) return { blob: await r.blob() }
    const said = ((await r.json().catch(() => ({}))) as { error?: unknown }).error
    return { error: typeof said === 'string' && said ? said : r.status === 401 ? 'You have been signed out. Sign in and try again.' : 'That did not download. Try again.' }
  } catch { return { error: 'The connection dropped. Check your internet and try again.' } }
}
