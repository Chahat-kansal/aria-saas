import { createHash, randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * PARITY-FEAT-1 P3 (parity E1–E5, E7) — THE OWNER'S FILE LIBRARY.
 *
 * Table + bucket (live since 20 Dec 2026, 20261220010856_parity_04_tenant_files.sql):
 *   aria_tenant_files(business_id, uploaded_by, conversation_id, storage_bucket='aria-files',
 *     storage_path ~ '^<business_id>/', original_name 1..255, mime_type ≤127, size_bytes 1..50 MB,
 *     sha256 hex64, purpose, status uploading|ready|failed|deleted, purge_after, deleted_at, goal_id)
 *   CHECK path's first segment = business_id · CHECK (status='deleted') = (deleted_at is not null)
 *   bucket `aria-files` is PRIVATE and has no storage policy: the browser never reads it directly.
 *   Every read is a 60-second signed URL minted here after the ownership check.
 *
 * Owner-SELECT RLS only, so every write uses the admin client and every query carries business_id.
 * Anthropic file ids are never accepted from a client (the table's anthropic_file_id is server-only,
 * and this sprint does not set it).
 */
export const FILES_BUCKET = 'aria-files'
export const MAX_FILE_BYTES = 52_428_800
export const SIGNED_URL_SECONDS = 60
/** A save that has not finished by then is abandoned for this turn — the answer never waits on it. */
export const SAVE_TIMEOUT_MS = 8_000

export interface LibraryFile {
  id: string
  original_name: string
  mime_type: string
  size_bytes: number
  purpose: string
  conversation_id: string | null
  goal_id: string | null
  created_at: string
}
export const LIBRARY_COLUMNS = 'id, original_name, mime_type, size_bytes, purpose, conversation_id, goal_id, created_at'

/** A name safe as one path segment. The original name is kept on the row for display. */
export function safeFileName(name: string): string {
  const base = String(name || 'file').normalize('NFKD').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '-').replace(/^\.+/, '')
  return (base || 'file').slice(0, 120)
}

/** `<business_id>/<random>/<safe name>` — the first segment is what the CHECK demands. */
export function storagePathFor(businessId: string, name: string, rand: string = randomUUID()): string {
  return `${businessId}/${rand}/${safeFileName(name)}`
}

export function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex')
}

/** The display name the row stores: 1..255 characters, never empty. */
export function displayName(name: string): string {
  const n = String(name ?? '').trim() || 'file'
  return n.length > 255 ? n.slice(0, 255) : n
}

export interface SaveOptions {
  userId: string | null
  conversationId: string | null
  /** Set for a private chat's files: they go when the chat goes. Such files are not in the library list. */
  purgeAfter: string | null
}

/**
 * Save one chat attachment: dedupe by fingerprint within the business (a re-attached library file
 * is not stored twice), else upload the bytes to the private bucket and write the row. Returns the
 * row id, or null when nothing was saved — and says why in the log (RULE 7), never silently.
 */
export async function saveAttachment(
  businessId: string,
  file: { name: string; type: string; size?: number; arrayBuffer: () => Promise<ArrayBuffer> },
  opts: SaveOptions,
): Promise<string | null> {
  const buf = Buffer.from(await file.arrayBuffer())
  if (buf.byteLength === 0 || buf.byteLength > MAX_FILE_BYTES) {
    console.warn('[files] not saved: size', buf.byteLength)
    return null
  }
  const sha = sha256Hex(buf)

  // A private chat's file is always its own row (it must go when the chat goes); otherwise an
  // identical live library file is reused.
  if (!opts.purgeAfter) {
    const { data: dupe, error: dErr } = await supabaseAdmin
      .from('aria_tenant_files')
      .select('id')
      .eq('business_id', businessId)
      .eq('sha256', sha)
      .eq('status', 'ready')
      .is('deleted_at', null)
      .is('purge_after', null)
      .limit(1)
      .maybeSingle()
    if (dErr) console.error('[files] dedupe read failed; saving a new copy:', dErr.message)
    else if (dupe) return (dupe as { id: string }).id
  }

  const path = storagePathFor(businessId, file.name)
  const mime = (file.type || 'application/octet-stream').slice(0, 127)
  const { error: upErr } = await supabaseAdmin.storage.from(FILES_BUCKET).upload(path, buf, { contentType: mime, upsert: false })
  if (upErr) {
    console.error('[files] upload failed; not saved:', upErr.message)
    return null
  }
  const { data: row, error: insErr } = await supabaseAdmin
    .from('aria_tenant_files')
    .insert({
      business_id: businessId,
      uploaded_by: opts.userId,
      conversation_id: opts.conversationId,
      storage_bucket: FILES_BUCKET,
      storage_path: path,
      original_name: displayName(file.name),
      mime_type: mime,
      size_bytes: buf.byteLength,
      sha256: sha,
      purpose: 'chat_attachment',
      status: 'ready',
      purge_after: opts.purgeAfter,
    })
    .select('id')
    .maybeSingle()
  if (insErr || !row) {
    console.error('[files] row not written; removing the orphan upload:', insErr?.message ?? 'no row')
    const { error: rmErr } = await supabaseAdmin.storage.from(FILES_BUCKET).remove([path])
    if (rmErr) console.error('[files] orphan upload could not be removed:', path, rmErr.message)
    return null
  }
  return (row as { id: string }).id
}

/** Save a turn's attachments, each time-boxed; the answer never fails or waits long for them. */
export async function saveTurnAttachments(
  businessId: string,
  files: Array<{ name: string; type: string; size?: number; arrayBuffer: () => Promise<ArrayBuffer> }>,
  opts: SaveOptions,
): Promise<string[]> {
  const results = await Promise.all(files.map(f => Promise.race([
    saveAttachment(businessId, f, opts).catch(e => { console.error('[files] save threw:', (e as Error).message); return null }),
    new Promise<null>(res => setTimeout(() => { console.warn('[files] save timed out for this turn'); res(null) }, SAVE_TIMEOUT_MS)),
  ])))
  return results.filter((x): x is string => typeof x === 'string')
}

/** After a new chat's first answer: the files it carried belong to the thread it created. */
export async function linkFilesToThread(businessId: string, ids: string[], conversationId: string): Promise<void> {
  if (ids.length === 0) return
  const { error } = await supabaseAdmin
    .from('aria_tenant_files')
    .update({ conversation_id: conversationId })
    .eq('business_id', businessId)
    .in('id', ids)
    .is('conversation_id', null)
  if (error) console.error('[files] link to thread failed:', error.message)
}

/** One file, only if it is this business's and not removed. */
export async function ownedFile(businessId: string, id: string) {
  return supabaseAdmin
    .from('aria_tenant_files')
    .select('id, storage_path, original_name, mime_type, size_bytes, status, deleted_at, purge_after, goal_id, conversation_id')
    .eq('id', id)
    .eq('business_id', businessId)
    .is('deleted_at', null)
    .maybeSingle()
}

/** Pure: is this row servable? (ready, not removed, not past a private chat's purge date) */
export function servable(row: { status?: string; deleted_at?: string | null; purge_after?: string | null } | null, now = Date.now()): boolean {
  if (!row || row.status !== 'ready' || row.deleted_at) return false
  if (row.purge_after && Date.parse(row.purge_after) < now) return false
  return true
}
